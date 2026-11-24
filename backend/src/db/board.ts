import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  LAYOUT_PRESETS,
  type CustomPresetSummary,
  type LayoutPreset,
  type WidgetInstance,
  type WidgetManifest,
  WidgetManifestSchema,
  type WidgetRegistryEntry,
  type WidgetSource,
} from "@blomboard/shared";
import { decryptSecret, encryptSecret } from "./crypto.js";

export const SECRET_MASK_SENTINEL = "__SECRET_SET__";
const ENC_PREFIX = "enc:";

interface WidgetRegistryRow {
  id: string;
  source: WidgetSource;
  manifest_json: string;
  version: string;
  enabled: number;
  source_url: string | null;
  installed_at: number;
}

interface WidgetInstanceRow {
  id: string;
  widget_id: string;
  title_override: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  mobile_order: number;
  frameless: number;
  admin_only: number;
  config_json: string;
}

function safeParseObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback to empty object
  }
  return {};
}

function mapRegistryRow(row: WidgetRegistryRow): WidgetRegistryEntry {
  return {
    id: row.id,
    source: row.source,
    manifest: WidgetManifestSchema.parse(JSON.parse(row.manifest_json)),
    version: row.version,
    enabled: row.enabled === 1,
    sourceUrl: row.source_url,
    installedAt: row.installed_at,
  };
}

export function encryptConfigSecrets(
  manifest: WidgetManifest | undefined,
  incomingConfig: Record<string, unknown>,
  existingRawConfig: Record<string, unknown>,
  secretKey: Buffer,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existingRawConfig, ...incomingConfig };
  if (!manifest) return merged;

  for (const [key, field] of Object.entries(manifest.configSchema)) {
    if (field.type !== "secret") continue;
    const incomingVal = incomingConfig[key];
    if (incomingVal === undefined || incomingVal === SECRET_MASK_SENTINEL) {
      // Preserve existing encrypted value
      if (key in existingRawConfig) {
        merged[key] = existingRawConfig[key];
      } else {
        delete merged[key];
      }
      continue;
    }
    if (incomingVal === null || incomingVal === "") {
      delete merged[key];
      continue;
    }
    if (typeof incomingVal === "string") {
      if (incomingVal.startsWith(ENC_PREFIX)) {
        merged[key] = incomingVal;
      } else {
        merged[key] = `${ENC_PREFIX}${encryptSecret(incomingVal, secretKey)}`;
      }
    }
  }

  return merged;
}

export function maskConfigSecrets(
  manifest: WidgetManifest | undefined,
  rawConfig: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...rawConfig };
  for (const [key, val] of Object.entries(out)) {
    const isSecretField = manifest?.configSchema[key]?.type === "secret";
    const isEncryptedVal = typeof val === "string" && val.startsWith(ENC_PREFIX);
    if (isSecretField || isEncryptedVal) {
      out[key] = typeof val === "string" && val.length > 0 ? SECRET_MASK_SENTINEL : "";
    }
  }
  return out;
}

export function decryptWidgetSecrets(
  manifest: WidgetManifest | undefined,
  rawConfig: Record<string, unknown>,
  secretKey: Buffer,
): Record<string, string> {
  const decrypted: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawConfig)) {
    const isSecretField = manifest?.configSchema[key]?.type === "secret";
    if (!isSecretField && !(typeof val === "string" && val.startsWith(ENC_PREFIX))) continue;
    if (typeof val !== "string" || val.length === 0) continue;
    if (val.startsWith(ENC_PREFIX)) {
      try {
        decrypted[key] = decryptSecret(val.slice(ENC_PREFIX.length), secretKey);
      } catch {
        // Ignore undecryptable payload
      }
    } else if (val !== SECRET_MASK_SENTINEL) {
      decrypted[key] = val;
    }
  }
  return decrypted;
}

function mapInstanceRow(
  row: WidgetInstanceRow,
  manifestMap: Map<string, WidgetManifest>,
  maskSecrets: boolean,
): WidgetInstance {
  const rawConfig = safeParseObject(row.config_json);
  const manifest = manifestMap.get(row.widget_id);
  return {
    id: row.id,
    widgetId: row.widget_id,
    titleOverride: row.title_override,
    x: row.x,
    y: row.y,
    w: row.w,
    h: row.h,
    mobileOrder: row.mobile_order,
    frameless: row.frameless === 1,
    adminOnly: row.admin_only === 1,
    config: maskSecrets ? maskConfigSecrets(manifest, rawConfig) : rawConfig,
  };
}

export function listWidgetRegistry(
  db: DatabaseSync,
  includeDisabled: boolean,
): WidgetRegistryEntry[] {
  const rows = (
    includeDisabled
      ? db
          .prepare(
            "SELECT id, source, manifest_json, version, enabled, source_url, installed_at FROM widgets_registry ORDER BY source ASC, id ASC",
          )
          .all()
      : db
          .prepare(
            "SELECT id, source, manifest_json, version, enabled, source_url, installed_at FROM widgets_registry WHERE enabled = 1 ORDER BY source ASC, id ASC",
          )
          .all()
  ) as unknown as WidgetRegistryRow[];

  return rows.map(mapRegistryRow);
}

export function getWidgetRegistryEntry(
  db: DatabaseSync,
  widgetId: string,
): WidgetRegistryEntry | null {
  const row = db
    .prepare(
      "SELECT id, source, manifest_json, version, enabled, source_url, installed_at FROM widgets_registry WHERE id = ?",
    )
    .get(widgetId) as WidgetRegistryRow | undefined;
  return row ? mapRegistryRow(row) : null;
}

function buildManifestMap(db: DatabaseSync): Map<string, WidgetManifest> {
  const map = new Map<string, WidgetManifest>();
  for (const entry of listWidgetRegistry(db, true)) {
    map.set(entry.id, entry.manifest);
  }
  return map;
}

export function listWidgetInstances(
  db: DatabaseSync,
  includeAdminOnly: boolean,
): WidgetInstance[] {
  const manifestMap = buildManifestMap(db);
  const rows = (
    includeAdminOnly
      ? db
          .prepare(
            "SELECT id, widget_id, title_override, x, y, w, h, mobile_order, frameless, admin_only, config_json FROM widget_instances ORDER BY y ASC, x ASC, id ASC",
          )
          .all()
      : db
          .prepare(
            "SELECT id, widget_id, title_override, x, y, w, h, mobile_order, frameless, admin_only, config_json FROM widget_instances WHERE admin_only = 0 ORDER BY y ASC, x ASC, id ASC",
          )
          .all()
  ) as unknown as WidgetInstanceRow[];

  return rows.map((row) => mapInstanceRow(row, manifestMap, true));
}

export function getWidgetInstance(
  db: DatabaseSync,
  instanceId: string,
  options: { maskSecrets?: boolean } = {},
): WidgetInstance | null {
  const row = db
    .prepare(
      "SELECT id, widget_id, title_override, x, y, w, h, mobile_order, frameless, admin_only, config_json FROM widget_instances WHERE id = ?",
    )
    .get(instanceId) as WidgetInstanceRow | undefined;
  if (!row) return null;
  const manifestMap = buildManifestMap(db);
  return mapInstanceRow(row, manifestMap, options.maskSecrets !== false);
}

export function isBoardInitialized(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT value FROM meta WHERE key = 'board_initialized'")
    .get() as { value: string } | undefined;
  return row?.value === "1";
}

export function markBoardInitialized(db: DatabaseSync): void {
  db.prepare(
    "INSERT INTO meta (key, value) VALUES ('board_initialized', '1') ON CONFLICT(key) DO UPDATE SET value = '1'",
  ).run();
}

export function applyLayoutPreset(
  db: DatabaseSync,
  preset: LayoutPreset,
): WidgetInstance[] {
  const placements = LAYOUT_PRESETS[preset] ?? [];

  db.exec("SAVEPOINT apply_preset");
  try {
    db.prepare("DELETE FROM widget_instances").run();

    const insert = db.prepare(`
      INSERT INTO widget_instances (
        id, widget_id, title_override, x, y, w, h,
        mobile_order, frameless, admin_only, config_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of placements) {
      const id = crypto.randomUUID();
      insert.run(
        id,
        item.widgetId,
        item.titleOverride,
        item.x,
        item.y,
        item.w,
        item.h,
        item.mobileOrder,
        item.frameless ? 1 : 0,
        item.adminOnly ? 1 : 0,
        JSON.stringify(item.config),
      );
    }

    markBoardInitialized(db);
    db.exec("RELEASE SAVEPOINT apply_preset");
  } catch (error) {
    db.exec("ROLLBACK TO SAVEPOINT apply_preset");
    db.exec("RELEASE SAVEPOINT apply_preset");
    throw error;
  }

  return listWidgetInstances(db, true);
}

interface CustomPresetRow {
  id: string;
  name: string;
  description: string;
  grid_columns: number;
  subgrid_positioning: number;
  widget_count: number;
  snapshot_json: string;
  created_at: number;
  updated_at: number;
}

interface PresetWidgetSnapshot {
  widgetId: string;
  titleOverride: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  mobileOrder: number;
  frameless: boolean;
  adminOnly: boolean;
  config: Record<string, unknown>;
}

function mapCustomPresetRow(row: CustomPresetRow): CustomPresetSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    widgetCount: row.widget_count,
    gridColumns: row.grid_columns,
    subgridPositioning: row.subgrid_positioning === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Captures the current board widget layout and raw encrypted widget configs (excluding user notes/todos/sketches/KV).
 */
function captureCurrentBoardSnapshot(db: DatabaseSync): PresetWidgetSnapshot[] {
  const rows = db
    .prepare(
      "SELECT id, widget_id, title_override, x, y, w, h, mobile_order, frameless, admin_only, config_json FROM widget_instances ORDER BY mobile_order ASC, y ASC, x ASC, id ASC",
    )
    .all() as unknown as WidgetInstanceRow[];

  return rows.map((row) => ({
    widgetId: row.widget_id,
    titleOverride: row.title_override,
    x: row.x,
    y: row.y,
    w: row.w,
    h: row.h,
    mobileOrder: row.mobile_order,
    frameless: row.frameless === 1,
    adminOnly: row.admin_only === 1,
    // Keep raw config_json (secret fields stay AES-256-GCM encrypted as enc:... and are never decrypted or exposed)
    config: safeParseObject(row.config_json),
  }));
}

export function listCustomPresets(db: DatabaseSync): CustomPresetSummary[] {
  const rows = db
    .prepare(
      "SELECT id, name, description, grid_columns, subgrid_positioning, widget_count, snapshot_json, created_at, updated_at FROM custom_presets ORDER BY updated_at DESC, name ASC",
    )
    .all() as unknown as CustomPresetRow[];
  return rows.map(mapCustomPresetRow);
}

export function createCustomPresetFromBoard(
  db: DatabaseSync,
  input: {
    name: string;
    description: string;
    gridColumns: number;
    subgridPositioning: boolean;
  },
): CustomPresetSummary {
  const id = crypto.randomUUID();
  const now = Date.now();
  const snapshot = captureCurrentBoardSnapshot(db);

  db.prepare(`
    INSERT INTO custom_presets (
      id, name, description, grid_columns, subgrid_positioning,
      widget_count, snapshot_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name,
    input.description,
    input.gridColumns,
    input.subgridPositioning ? 1 : 0,
    snapshot.length,
    JSON.stringify(snapshot),
    now,
    now,
  );

  const row = db
    .prepare(
      "SELECT id, name, description, grid_columns, subgrid_positioning, widget_count, snapshot_json, created_at, updated_at FROM custom_presets WHERE id = ?",
    )
    .get(id) as unknown as CustomPresetRow;

  return mapCustomPresetRow(row);
}

export function updateCustomPreset(
  db: DatabaseSync,
  id: string,
  patch: {
    name?: string;
    description?: string;
    overwriteWithCurrent?: boolean;
    gridColumns: number;
    subgridPositioning: boolean;
  },
): CustomPresetSummary | null {
  const existing = db
    .prepare(
      "SELECT id, name, description, grid_columns, subgrid_positioning, widget_count, snapshot_json, created_at, updated_at FROM custom_presets WHERE id = ?",
    )
    .get(id) as unknown as CustomPresetRow | undefined;
  if (!existing) return null;

  const now = Date.now();
  const nextName = patch.name ?? existing.name;
  const nextDesc = patch.description ?? existing.description;

  if (patch.overwriteWithCurrent) {
    const snapshot = captureCurrentBoardSnapshot(db);
    db.prepare(`
      UPDATE custom_presets
      SET name = ?, description = ?, grid_columns = ?, subgrid_positioning = ?,
          widget_count = ?, snapshot_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextName,
      nextDesc,
      patch.gridColumns,
      patch.subgridPositioning ? 1 : 0,
      snapshot.length,
      JSON.stringify(snapshot),
      now,
      id,
    );
  } else {
    db.prepare(`
      UPDATE custom_presets
      SET name = ?, description = ?, updated_at = ?
      WHERE id = ?
    `).run(nextName, nextDesc, now, id);
  }

  const updated = db
    .prepare(
      "SELECT id, name, description, grid_columns, subgrid_positioning, widget_count, snapshot_json, created_at, updated_at FROM custom_presets WHERE id = ?",
    )
    .get(id) as unknown as CustomPresetRow;

  return mapCustomPresetRow(updated);
}

export function deleteCustomPreset(db: DatabaseSync, id: string): boolean {
  const res = db.prepare("DELETE FROM custom_presets WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

export function applyCustomPreset(
  db: DatabaseSync,
  id: string,
): {
  preset: CustomPresetSummary;
  instances: WidgetInstance[];
  gridColumns: number;
  subgridPositioning: boolean;
} | null {
  const row = db
    .prepare(
      "SELECT id, name, description, grid_columns, subgrid_positioning, widget_count, snapshot_json, created_at, updated_at FROM custom_presets WHERE id = ?",
    )
    .get(id) as unknown as CustomPresetRow | undefined;
  if (!row) return null;

  let placements: PresetWidgetSnapshot[] = [];
  try {
    const parsed = JSON.parse(row.snapshot_json);
    if (Array.isArray(parsed)) {
      placements = parsed as PresetWidgetSnapshot[];
    }
  } catch {
    placements = [];
  }

  const installedWidgets = new Set(listWidgetRegistry(db, true).map((entry) => entry.id));

  db.exec("SAVEPOINT apply_custom_preset");
  try {
    db.prepare("DELETE FROM widget_instances").run();

    const insert = db.prepare(`
      INSERT INTO widget_instances (
        id, widget_id, title_override, x, y, w, h,
        mobile_order, frameless, admin_only, config_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of placements) {
      if (!installedWidgets.has(item.widgetId)) continue;
      insert.run(
        crypto.randomUUID(),
        item.widgetId,
        item.titleOverride ?? null,
        item.x,
        item.y,
        item.w,
        item.h,
        item.mobileOrder ?? 0,
        item.frameless ? 1 : 0,
        item.adminOnly ? 1 : 0,
        JSON.stringify(item.config && typeof item.config === "object" ? item.config : {}),
      );
    }

    markBoardInitialized(db);
    db.exec("RELEASE SAVEPOINT apply_custom_preset");
  } catch (error) {
    db.exec("ROLLBACK TO SAVEPOINT apply_custom_preset");
    db.exec("RELEASE SAVEPOINT apply_custom_preset");
    throw error;
  }

  return {
    preset: mapCustomPresetRow(row),
    instances: listWidgetInstances(db, true),
    gridColumns: row.grid_columns,
    subgridPositioning: row.subgrid_positioning === 1,
  };
}
