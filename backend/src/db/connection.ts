import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BUILTIN_THEMES,
  DEFAULT_KEYBINDINGS,
  GeneralSettingsSchema,
  type GeneralSettings,
  type ThemeDefinition,
  ThemeVariablesSchema,
  type UpdateGeneralSettings,
} from "@blomboard/shared";
import { runMigrations } from "./migrations.js";

export interface BlomboardDB {
  readonly sqlite: DatabaseSync;
  readonly dbPath: string;
  isOnboarded(): boolean;
  setOnboarded(value: boolean): void;
  getGeneralSettings(): GeneralSettings;
  updateGeneralSettings(patch: UpdateGeneralSettings): GeneralSettings;
  listThemes(): ThemeDefinition[];
  replaceFromFile(sourceDbPath: string): void;
  close(): void;
}

const GENERAL_SETTINGS_KEY = "general";
const BUILTIN_THEME_ORDER = new Map(BUILTIN_THEMES.map((theme, index) => [theme.id, index]));

const RESTORE_TABLES = [
  "meta",
  "admin_user",
  "sessions",
  "settings",
  "themes",
  "categories",
  "bookmarks",
  "bookmark_categories",
  "search_engines",
  "widgets_registry",
  "widget_instances",
  "widget_kv",
  "notes",
  "custom_presets",
  "http_cache",
] as const;

function initSqliteHandle(dbPath: string): DatabaseSync {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const handle = new DatabaseSync(dbPath, { timeout: 5000 });
  handle.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
  `);
  runMigrations(handle);
  return handle;
}

export function openDatabase(dbPath: string): BlomboardDB {
  let currentSqlite = initSqliteHandle(dbPath);

  function isOnboarded(): boolean {
    const row = currentSqlite
      .prepare("SELECT value FROM meta WHERE key = 'onboarded'")
      .get() as { value: string } | undefined;
    return row?.value === "1";
  }

  function setOnboarded(value: boolean): void {
    currentSqlite
      .prepare(
        "INSERT INTO meta (key, value) VALUES ('onboarded', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(value ? "1" : "0");
  }

  function getGeneralSettings(): GeneralSettings {
    const row = currentSqlite
      .prepare("SELECT value_json FROM settings WHERE key = ?")
      .get(GENERAL_SETTINGS_KEY) as { value_json: string } | undefined;
    if (!row) {
      return GeneralSettingsSchema.parse({});
    }
    try {
      const parsed = JSON.parse(row.value_json) as Record<string, unknown>;
      // Smoothly migrate legacy colorMode/darkThemeId/lightThemeId rows to activeThemeId
      if (typeof parsed.activeThemeId !== "string" || !parsed.activeThemeId) {
        if (parsed.colorMode === "light" && typeof parsed.lightThemeId === "string") {
          parsed.activeThemeId = parsed.lightThemeId;
        } else if (typeof parsed.darkThemeId === "string") {
          parsed.activeThemeId = parsed.darkThemeId;
        }
      }
      // Smoothly migrate untouched legacy Alt+ default keybindings to Ctrl defaults
      if (parsed.keybindings && typeof parsed.keybindings === "object") {
        const kb = parsed.keybindings as Record<string, unknown>;
        if (
          kb.toggleEditMode === "Alt+E" &&
          kb.openSettings === "Alt+S" &&
          kb.openWidgetPicker === "Alt+A" &&
          kb.toggleAuth === "Alt+L" &&
          kb.toggleFavoritesOnly === "Alt+F"
        ) {
          parsed.keybindings = {
            ...DEFAULT_KEYBINDINGS,
            ...(typeof kb.focusOmnibox === "string" ? { focusOmnibox: kb.focusOmnibox } : {}),
          };
        }
      }
      return GeneralSettingsSchema.parse(parsed);
    } catch {
      return GeneralSettingsSchema.parse({});
    }
  }

  function updateGeneralSettings(patch: UpdateGeneralSettings): GeneralSettings {
    const current = getGeneralSettings();
    const next = GeneralSettingsSchema.parse({
      ...current,
      ...patch,
      wallpaper: patch.wallpaper
        ? { ...current.wallpaper, ...patch.wallpaper }
        : current.wallpaper,
      keybindings: patch.keybindings
        ? { ...current.keybindings, ...patch.keybindings }
        : current.keybindings,
    });
    currentSqlite
      .prepare(`
        INSERT INTO settings (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
      `)
      .run(GENERAL_SETTINGS_KEY, JSON.stringify(next), Date.now());
    return next;
  }

  function listThemes(): ThemeDefinition[] {
    const rows = currentSqlite
      .prepare("SELECT id, name, mode, is_builtin, variables_json FROM themes")
      .all() as Array<{
      id: string;
      name: string;
      mode: "light" | "dark";
      is_builtin: number;
      variables_json: string;
    }>;

    return rows
      .map((row) => ({
        id: row.id,
        name: row.name,
        mode: row.mode,
        isBuiltin: row.is_builtin === 1,
        variables: ThemeVariablesSchema.parse(JSON.parse(row.variables_json)),
      }))
      .sort((a, b) => {
        if (a.isBuiltin !== b.isBuiltin) return a.isBuiltin ? -1 : 1;
        if (a.isBuiltin && b.isBuiltin) {
          const idxA = BUILTIN_THEME_ORDER.get(a.id) ?? 999;
          const idxB = BUILTIN_THEME_ORDER.get(b.id) ?? 999;
          if (idxA !== idxB) return idxA - idxB;
        }
        return a.name.localeCompare(b.name);
      });
  }

  function closeHandle(handle: DatabaseSync): void {
    try {
      if (dbPath !== ":memory:") {
        handle.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      }
    } catch {
      // Best-effort checkpoint during close
    }
    handle.close();
  }

  function replaceFromFile(sourceDbPath: string): void {
    if (dbPath === ":memory:") {
      // Restore directly into the in-memory SQLite handle via ATTACH DATABASE
      const escaped = sourceDbPath.replaceAll("'", "''");
      currentSqlite.exec("PRAGMA foreign_keys = OFF;");
      currentSqlite.exec(`ATTACH DATABASE '${escaped}' AS restore_src;`);
      try {
        const srcTables = new Set(
          (
            currentSqlite
              .prepare("SELECT name FROM restore_src.sqlite_master WHERE type = 'table'")
              .all() as Array<{ name: string }>
          ).map((r) => r.name),
        );

        currentSqlite.exec("BEGIN;");
        try {
          for (const table of [...RESTORE_TABLES].reverse()) {
            currentSqlite.exec(`DELETE FROM main.${table};`);
          }
          for (const table of RESTORE_TABLES) {
            if (!srcTables.has(table)) continue;
            const mainCols = new Set(
              (
                currentSqlite.prepare(`PRAGMA main.table_info(${table})`).all() as Array<{
                  name: string;
                }>
              ).map((c) => c.name),
            );
            const srcCols = (
              currentSqlite.prepare(`PRAGMA restore_src.table_info(${table})`).all() as Array<{
                name: string;
              }>
            )
              .map((c) => c.name)
              .filter((c) => mainCols.has(c));
            if (srcCols.length === 0) continue;
            const colList = srcCols.join(", ");
            currentSqlite.exec(
              `INSERT INTO main.${table} (${colList}) SELECT ${colList} FROM restore_src.${table};`,
            );
          }
          currentSqlite.exec("COMMIT;");
        } catch (err) {
          currentSqlite.exec("ROLLBACK;");
          throw err;
        }
      } finally {
        try {
          currentSqlite.exec("DETACH DATABASE restore_src;");
        } catch {
          // ignore
        }
        currentSqlite.exec("PRAGMA foreign_keys = ON;");
      }
      runMigrations(currentSqlite);
      return;
    }

    // File-backed SQLite: close, remove WAL/SHM, replace file atomically, and reopen
    closeHandle(currentSqlite);
    for (const suffix of ["-wal", "-shm"]) {
      const sidecar = `${dbPath}${suffix}`;
      if (existsSync(sidecar)) {
        rmSync(sidecar, { force: true });
      }
    }
    copyFileSync(sourceDbPath, dbPath);
    currentSqlite = initSqliteHandle(dbPath);
  }

  function close(): void {
    closeHandle(currentSqlite);
  }

  return {
    get sqlite() {
      return currentSqlite;
    },
    dbPath,
    isOnboarded,
    setOnboarded,
    getGeneralSettings,
    updateGeneralSettings,
    listThemes,
    replaceFromFile,
    close,
  };
}
