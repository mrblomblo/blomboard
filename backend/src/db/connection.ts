import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BUILTIN_THEMES,
  GeneralSettingsSchema,
  type GeneralSettings,
  type ThemeDefinition,
  ThemeVariablesSchema,
} from "@blomboard/shared";
import { runMigrations } from "./migrations.js";

export interface BlomboardDB {
  sqlite: DatabaseSync;
  isOnboarded(): boolean;
  setOnboarded(value: boolean): void;
  getGeneralSettings(): GeneralSettings;
  updateGeneralSettings(patch: Partial<GeneralSettings>): GeneralSettings;
  listThemes(): ThemeDefinition[];
  close(): void;
}

const GENERAL_SETTINGS_KEY = "general";
const BUILTIN_THEME_ORDER = new Map(BUILTIN_THEMES.map((theme, index) => [theme.id, index]));

export function openDatabase(dbPath: string): BlomboardDB {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(dbPath, { timeout: 5000 });
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
  `);

  runMigrations(sqlite);

  function isOnboarded(): boolean {
    const row = sqlite
      .prepare("SELECT value FROM meta WHERE key = 'onboarded'")
      .get() as { value: string } | undefined;
    return row?.value === "1";
  }

  function setOnboarded(value: boolean): void {
    sqlite
      .prepare(
        "INSERT INTO meta (key, value) VALUES ('onboarded', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(value ? "1" : "0");
  }

  function getGeneralSettings(): GeneralSettings {
    const row = sqlite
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
      return GeneralSettingsSchema.parse(parsed);
    } catch {
      return GeneralSettingsSchema.parse({});
    }
  }

  function updateGeneralSettings(patch: Partial<GeneralSettings>): GeneralSettings {
    const current = getGeneralSettings();
    const next = GeneralSettingsSchema.parse({ ...current, ...patch });
    sqlite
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
    const rows = sqlite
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

  function close(): void {
    try {
      if (dbPath !== ":memory:") {
        sqlite.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      }
    } catch {
      // Best-effort checkpoint during shutdown
    }
    sqlite.close();
  }

  return {
    sqlite,
    isOnboarded,
    setOnboarded,
    getGeneralSettings,
    updateGeneralSettings,
    listThemes,
    close,
  };
}
