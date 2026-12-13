import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppConfig } from "../config.js";
import type { BlomboardDB } from "../db/connection.js";
import { createZipBuffer, readZipEntries, sanitizeArchiveEntryPath, type ZipEntryInput } from "./zip.js";

const SQLITE_MAGIC = "SQLite format 3\0";
const MAX_SUPPORTED_SCHEMA_VERSION = 4;

const REQUIRED_BACKUP_TABLES = [
  "schema_migrations",
  "meta",
  "settings",
  "admin_user",
  "widgets_registry",
  "widget_instances",
] as const;

const SAFE_UPLOAD_FILE_RE = /^[a-zA-Z0-9._-]+$/;
const ALLOWED_WIDGET_EXTS = new Set([
  ".json",
  ".js",
  ".mjs",
  ".css",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".txt",
  ".md",
]);

function collectDirectoryRecursive(
  rootDir: string,
  archivePrefix: string,
): ZipEntryInput[] {
  if (!existsSync(rootDir)) return [];
  const results: ZipEntryInput[] = [];

  function walk(dir: string, relBase: string): void {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(".")) continue;
      const full = path.join(dir, name);
      const rel = relBase ? `${relBase}/${name}` : name;
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full, rel);
      } else if (st.isFile()) {
        results.push({
          name: `${archivePrefix}/${rel}`,
          content: readFileSync(full),
        });
      }
    }
  }

  walk(rootDir, "");
  return results;
}

export interface BackupResult {
  filename: string;
  buffer: Buffer;
  schemaVersion: number;
  uploadsCount: number;
  widgetFileCount: number;
}

/**
 * Creates a WAL-safe full backup archive using SQLite VACUUM INTO plus uploads/ and widgets/.
 */
export function createBackupZip(
  db: BlomboardDB,
  config: AppConfig,
  appVersion: string,
): BackupResult {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "blomboard-backup-"));
  const snapshotPath = path.join(tmpDir, "blomboard.db");

  try {
    const escapedPath = snapshotPath.replaceAll("'", "''");
    db.sqlite.exec(`VACUUM INTO '${escapedPath}';`);

    // Strip ephemeral http_cache from the backup snapshot so cached thumbnails do not bloat backups
    const snapshotDb = new DatabaseSync(snapshotPath);
    try {
      snapshotDb.exec("DELETE FROM http_cache; VACUUM;");
    } catch {
      // Ignore if http_cache does not exist
    } finally {
      snapshotDb.close();
    }

    const dbBytes = readFileSync(snapshotPath);
    const schemaRow = db.sqlite
      .prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
      .get() as { version: number };
    const schemaVersion = Number(schemaRow?.version ?? 0);

    const uploadEntries = collectDirectoryRecursive(config.uploadsDir, "uploads");
    const widgetEntries = collectDirectoryRecursive(config.widgetsDir, "widgets");

    const meta = {
      formatVersion: 1,
      appVersion,
      schemaVersion,
      createdAt: new Date().toISOString(),
      uploadsCount: uploadEntries.length,
      widgetFileCount: widgetEntries.length,
    };

    const entries: ZipEntryInput[] = [
      { name: "backup.json", content: `${JSON.stringify(meta, null, 2)}\n` },
      { name: "blomboard.db", content: dbBytes },
      ...uploadEntries,
      ...widgetEntries,
    ];

    const dateTag = new Date().toISOString().slice(0, 10);
    return {
      filename: `blomboard-backup-${dateTag}.zip`,
      buffer: createZipBuffer(entries),
      schemaVersion,
      uploadsCount: uploadEntries.length,
      widgetFileCount: widgetEntries.length,
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export interface RestoreSummary {
  schemaVersion: number;
  uploadsRestored: number;
  widgetFilesRestored: number;
}

/**
 * Validates a backup .zip archive (integrity, SQLite magic header, schema version, required tables)
 * and atomically restores uploads/, widgets/, and the live SQLite database.
 */
export function restoreBackupZip(
  db: BlomboardDB,
  config: AppConfig,
  zipBuffer: Buffer,
): RestoreSummary {
  const entries = readZipEntries(zipBuffer, {
    maxArchiveBytes: 512 * 1024 * 1024,
    maxEntries: 10000,
    maxEntryBytes: 512 * 1024 * 1024,
    maxTotalBytes: 1024 * 1024 * 1024,
  });

  const dbEntry = entries.find((e) => e.name === "blomboard.db");
  if (!dbEntry) {
    throw new Error("Backup archive is missing 'blomboard.db'.");
  }

  if (
    dbEntry.content.length < 100 ||
    dbEntry.content.subarray(0, 16).toString("latin1") !== SQLITE_MAGIC
  ) {
    throw new Error("Backup 'blomboard.db' is not a valid SQLite 3 database.");
  }

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "blomboard-restore-"));
  const stagingDbPath = path.join(tmpDir, "blomboard.db");

  try {
    writeFileSync(stagingDbPath, dbEntry.content);

    // Inspect staging database before touching live state
    const probe = new DatabaseSync(stagingDbPath, { readOnly: true });
    let schemaVersion = 0;
    try {
      const checkRow = probe.prepare("PRAGMA quick_check;").get() as
        | Record<string, string>
        | undefined;
      const checkVal = checkRow ? Object.values(checkRow)[0] : "";
      if (checkVal !== "ok") {
        throw new Error("Backup database failed SQLite integrity check.");
      }

      const tables = new Set(
        (
          probe
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
            .all() as Array<{ name: string }>
        ).map((r) => r.name),
      );
      for (const req of REQUIRED_BACKUP_TABLES) {
        if (!tables.has(req)) {
          throw new Error(`Backup database is missing required table '${req}'.`);
        }
      }

      const verRow = probe
        .prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
        .get() as { version: number };
      schemaVersion = Number(verRow?.version ?? 0);
      if (schemaVersion > MAX_SUPPORTED_SCHEMA_VERSION) {
        throw new Error(
          `Backup schema version (${schemaVersion}) is newer than this Blomboard version (${MAX_SUPPORTED_SCHEMA_VERSION}).`,
        );
      }
    } finally {
      probe.close();
    }

    // Reclaim any bloated ephemeral http_cache from older backups before swapping into live DB
    const compactStaging = new DatabaseSync(stagingDbPath);
    try {
      const countRow = compactStaging
        .prepare("SELECT COUNT(*) AS cnt FROM http_cache")
        .get() as { cnt: number } | undefined;
      if ((countRow?.cnt ?? 0) > 0) {
        compactStaging.exec("DELETE FROM http_cache; VACUUM;");
      }
    } catch {
      // Ignore if http_cache is absent in backup
    } finally {
      compactStaging.close();
    }

    // Collect validated uploads & custom widget files from archive
    const uploadFiles: Array<{ rel: string; content: Buffer }> = [];
    const widgetFiles: Array<{ rel: string; content: Buffer }> = [];

    for (const entry of entries) {
      if (entry.name.startsWith("uploads/")) {
        const rel = sanitizeArchiveEntryPath(entry.name.slice("uploads/".length));
        if (!rel || rel.includes("/") || !SAFE_UPLOAD_FILE_RE.test(rel)) continue;
        uploadFiles.push({ rel, content: entry.content });
      } else if (entry.name.startsWith("widgets/")) {
        const rel = sanitizeArchiveEntryPath(entry.name.slice("widgets/".length));
        if (!rel) continue;
        const ext = path.extname(rel).toLowerCase();
        if (!ALLOWED_WIDGET_EXTS.has(ext)) continue;
        widgetFiles.push({ rel, content: entry.content });
      }
    }

    // Replace uploads/ directory contents
    mkdirSync(config.uploadsDir, { recursive: true });
    for (const existing of readdirSync(config.uploadsDir)) {
      rmSync(path.join(config.uploadsDir, existing), { recursive: true, force: true });
    }
    for (const file of uploadFiles) {
      writeFileSync(path.join(config.uploadsDir, file.rel), file.content);
    }

    // Replace widgets/ directory contents
    mkdirSync(config.widgetsDir, { recursive: true });
    for (const existing of readdirSync(config.widgetsDir)) {
      rmSync(path.join(config.widgetsDir, existing), { recursive: true, force: true });
    }
    const resolvedWidgetsRoot = path.resolve(config.widgetsDir);
    for (const file of widgetFiles) {
      const dest = path.resolve(resolvedWidgetsRoot, file.rel);
      if (!dest.startsWith(`${resolvedWidgetsRoot}${path.sep}`)) continue;
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, file.content);
    }

    // Atomically swap the live SQLite database and re-run migrations/builtin seeds
    db.replaceFromFile(stagingDbPath);

    return {
      schemaVersion,
      uploadsRestored: uploadFiles.length,
      widgetFilesRestored: widgetFiles.length,
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}
