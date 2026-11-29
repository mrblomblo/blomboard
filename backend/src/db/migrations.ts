import type { DatabaseSync } from "node:sqlite";
import { BUILTIN_THEMES, BUILTIN_WIDGET_MANIFESTS } from "@blomboard/shared";
import { discoverBuiltinPackageWidgets } from "../services/builtinPackages.js";

interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS admin_user (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          username TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        ) STRICT;

        CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_hidden INTEGER NOT NULL DEFAULT 0
        ) STRICT;

        CREATE TABLE IF NOT EXISTS bookmarks (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          url TEXT NOT NULL,
          icon_path TEXT,
          is_favorite INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS bookmark_categories (
          bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
          category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
          PRIMARY KEY (bookmark_id, category_id)
        ) STRICT;

        CREATE TABLE IF NOT EXISTS search_engines (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          url_template TEXT NOT NULL,
          bang TEXT UNIQUE,
          is_default INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0
        ) STRICT;

        CREATE TABLE IF NOT EXISTS connections (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          base_url TEXT NOT NULL,
          encrypted_secrets TEXT,
          extra_config_json TEXT NOT NULL DEFAULT '{}',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS widgets_registry (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL,
          manifest_json TEXT NOT NULL,
          version TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          source_url TEXT,
          installed_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS widget_instances (
          id TEXT PRIMARY KEY,
          widget_id TEXT NOT NULL REFERENCES widgets_registry(id) ON DELETE CASCADE,
          connection_id TEXT REFERENCES connections(id) ON DELETE SET NULL,
          title_override TEXT,
          x INTEGER NOT NULL,
          y INTEGER NOT NULL,
          w INTEGER NOT NULL,
          h INTEGER NOT NULL,
          mobile_order INTEGER NOT NULL DEFAULT 0,
          frameless INTEGER NOT NULL DEFAULT 0,
          admin_only INTEGER NOT NULL DEFAULT 0,
          config_json TEXT NOT NULL DEFAULT '{}'
        ) STRICT;

        CREATE TABLE IF NOT EXISTS widget_kv (
          instance_id TEXT NOT NULL REFERENCES widget_instances(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          value_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (instance_id, key)
        ) STRICT;

        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY,
          instance_id TEXT NOT NULL REFERENCES widget_instances(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '',
          todos_json TEXT NOT NULL DEFAULT '[]',
          updated_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS themes (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          mode TEXT NOT NULL,
          is_builtin INTEGER NOT NULL DEFAULT 0,
          variables_json TEXT NOT NULL
        ) STRICT;

        CREATE TABLE IF NOT EXISTS http_cache (
          cache_key TEXT PRIMARY KEY,
          status_code INTEGER NOT NULL,
          content_type TEXT NOT NULL,
          body BLOB NOT NULL,
          fetched_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        ) STRICT;

        CREATE INDEX IF NOT EXISTS idx_http_cache_expires_at ON http_cache(expires_at);
      `);
    },
  },
  {
    version: 2,
    name: "subgrid_real_coords_and_drop_connections",
    up(db) {
      db.exec(`
        CREATE TEMP TABLE _mig_widget_kv AS SELECT * FROM widget_kv;
        CREATE TEMP TABLE _mig_notes AS SELECT * FROM notes;

        CREATE TABLE widget_instances_v2 (
          id TEXT PRIMARY KEY,
          widget_id TEXT NOT NULL REFERENCES widgets_registry(id) ON DELETE CASCADE,
          title_override TEXT,
          x REAL NOT NULL,
          y REAL NOT NULL,
          w REAL NOT NULL,
          h REAL NOT NULL,
          mobile_order INTEGER NOT NULL DEFAULT 0,
          frameless INTEGER NOT NULL DEFAULT 0,
          admin_only INTEGER NOT NULL DEFAULT 0,
          config_json TEXT NOT NULL DEFAULT '{}'
        ) STRICT;

        INSERT INTO widget_instances_v2 (
          id, widget_id, title_override, x, y, w, h,
          mobile_order, frameless, admin_only, config_json
        )
        SELECT
          id, widget_id, title_override, CAST(x AS REAL), CAST(y AS REAL),
          CAST(w AS REAL), CAST(h AS REAL), mobile_order, frameless, admin_only, config_json
        FROM widget_instances;

        DROP TABLE notes;
        DROP TABLE widget_kv;
        DROP TABLE widget_instances;
        DROP TABLE IF EXISTS connections;

        ALTER TABLE widget_instances_v2 RENAME TO widget_instances;

        CREATE TABLE widget_kv (
          instance_id TEXT NOT NULL REFERENCES widget_instances(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          value_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (instance_id, key)
        ) STRICT;

        CREATE TABLE notes (
          id TEXT PRIMARY KEY,
          instance_id TEXT NOT NULL REFERENCES widget_instances(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '',
          todos_json TEXT NOT NULL DEFAULT '[]',
          updated_at INTEGER NOT NULL
        ) STRICT;

        INSERT INTO widget_kv SELECT * FROM _mig_widget_kv;
        INSERT INTO notes SELECT * FROM _mig_notes;

        DROP TABLE _mig_widget_kv;
        DROP TABLE _mig_notes;
      `);
    },
  },
  {
    version: 3,
    name: "notes_sketches_svg",
    up(db) {
      db.exec(`
        ALTER TABLE notes ADD COLUMN sketches_json TEXT NOT NULL DEFAULT '[]';
      `);
    },
  },
  {
    version: 4,
    name: "custom_layout_presets",
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS custom_presets (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          grid_columns INTEGER NOT NULL DEFAULT 12,
          subgrid_positioning INTEGER NOT NULL DEFAULT 0,
          widget_count INTEGER NOT NULL DEFAULT 0,
          snapshot_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    ) STRICT;
  `);

  const appliedStmt = db.prepare("SELECT version FROM schema_migrations");
  const applied = new Set(
    (appliedStmt.all() as Array<{ version: number }>).map((row) => row.version),
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;

    db.exec("BEGIN");
    try {
      migration.up(db);
      db.prepare(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
      ).run(migration.version, migration.name, Date.now());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  seedBuiltinThemes(db);
  seedBuiltinWidgets(db);
  seedDefaultSearchEngines(db);
}

function seedBuiltinThemes(db: DatabaseSync): void {
  const validIds = new Set(BUILTIN_THEMES.map((t) => t.id));
  const existingBuiltins = db
    .prepare("SELECT id FROM themes WHERE is_builtin = 1")
    .all() as Array<{ id: string }>;
  for (const row of existingBuiltins) {
    if (!validIds.has(row.id)) {
      db.prepare("DELETE FROM themes WHERE id = ? AND is_builtin = 1").run(row.id);
    }
  }

  const upsert = db.prepare(`
    INSERT INTO themes (id, name, mode, is_builtin, variables_json)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      mode = excluded.mode,
      variables_json = excluded.variables_json
    WHERE themes.is_builtin = 1
  `);

  for (const theme of BUILTIN_THEMES) {
    upsert.run(theme.id, theme.name, theme.mode, JSON.stringify(theme.variables));
  }
}

function seedBuiltinWidgets(db: DatabaseSync): void {
  const packagedBuiltins = discoverBuiltinPackageWidgets().map((pkg) => pkg.manifest);
  const allBuiltins = [...BUILTIN_WIDGET_MANIFESTS, ...packagedBuiltins];
  const validIds = new Set(allBuiltins.map((w) => w.id));
  const existingBuiltins = db
    .prepare("SELECT id FROM widgets_registry WHERE source = 'builtin'")
    .all() as Array<{ id: string }>;

  for (const row of existingBuiltins) {
    if (!validIds.has(row.id)) {
      db.prepare("DELETE FROM widgets_registry WHERE id = ? AND source = 'builtin'").run(row.id);
    }
  }

  const now = Date.now();
  const upsert = db.prepare(`
    INSERT INTO widgets_registry (id, source, manifest_json, version, enabled, source_url, installed_at)
    VALUES (?, 'builtin', ?, ?, 1, NULL, ?)
    ON CONFLICT(id) DO UPDATE SET
      manifest_json = excluded.manifest_json,
      version = excluded.version
    WHERE widgets_registry.source = 'builtin'
  `);

  for (const manifest of allBuiltins) {
    upsert.run(manifest.id, JSON.stringify(manifest), manifest.version, now);
  }
}

const DEFAULT_SEARCH_ENGINES = [
  { id: "ddg", name: "DuckDuckGo", urlTemplate: "https://duckduckgo.com/?q=%s", bang: "ddg", isDefault: 1 },
  { id: "google", name: "Google", urlTemplate: "https://www.google.com/search?q=%s", bang: "g", isDefault: 0 },
  { id: "github", name: "GitHub", urlTemplate: "https://github.com/search?q=%s", bang: "gh", isDefault: 0 },
  { id: "youtube", name: "YouTube", urlTemplate: "https://www.youtube.com/results?search_query=%s", bang: "yt", isDefault: 0 },
  { id: "wikipedia", name: "Wikipedia", urlTemplate: "https://en.wikipedia.org/w/index.php?search=%s", bang: "w", isDefault: 0 },
  { id: "mdn", name: "MDN Web Docs", urlTemplate: "https://developer.mozilla.org/en-US/search?q=%s", bang: "mdn", isDefault: 0 },
  { id: "reddit", name: "Reddit", urlTemplate: "https://www.reddit.com/search/?q=%s", bang: "r", isDefault: 0 },
];

function seedDefaultSearchEngines(db: DatabaseSync): void {
  const seeded = db
    .prepare("SELECT value FROM meta WHERE key = 'search_engines_seeded'")
    .get() as { value: string } | undefined;
  if (seeded?.value === "1") return;

  const existing = db.prepare("SELECT COUNT(*) as cnt FROM search_engines").get() as { cnt: number };
  if (existing.cnt === 0) {
    const insert = db.prepare(`
      INSERT INTO search_engines (id, name, url_template, bang, is_default, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    DEFAULT_SEARCH_ENGINES.forEach((engine, index) => {
      insert.run(engine.id, engine.name, engine.urlTemplate, engine.bang, engine.isDefault, index);
    });
  }

  db.prepare(
    "INSERT INTO meta (key, value) VALUES ('search_engines_seeded', '1') ON CONFLICT(key) DO UPDATE SET value = '1'",
  ).run();
}
