import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BUILTIN_THEMES } from "@blomboard/shared";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";
import { createZipBuffer, readZipEntries } from "../services/zip.js";
import type { AppDependencies } from "../types.js";

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
}

function makeTestConfig(tmpDir: string, dbPath = ":memory:"): AppConfig {
  return {
    host: "127.0.0.1",
    port: 7850,
    dataDir: tmpDir,
    dbPath,
    uploadsDir: path.join(tmpDir, "uploads"),
    widgetsDir: path.join(tmpDir, "widgets"),
    frontendDistDir: path.join(tmpDir, "nonexistent-dist"),
    secretKeyEnv: undefined,
    cookieSecure: false,
    demoMode: false,
    corsOrigins: ["http://localhost:5173"],
  };
}

// Valid minimal 1x1 PNG bytes
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

describe("Phase 6: Custom themes, wallpapers, custom CSS, keybindings, and WAL backup/restore", () => {
  let db: BlomboardDB;
  let secretKey: Buffer;
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "blomboard-phase6-"));
    secretKey = crypto.randomBytes(32);
    db = openDatabase(path.join(tmpDir, "blomboard.db"));
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  async function onboard(app: ReturnType<typeof createApp>): Promise<string> {
    const res = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "password123" }),
    });
    assert.equal(res.status, 201);
    return extractCookieHeader(res);
  }

  it("manages custom theme CRUD, JSON import, built-in protection, and active theme fallback on delete", async () => {
    const deps: AppDependencies = {
      db,
      config: makeTestConfig(tmpDir, db.dbPath),
      secretKey,
    };
    const app = createApp(deps);
    const cookie = await onboard(app);

    const baseVars = BUILTIN_THEMES[0]!.variables;

    // Create custom theme
    const createRes = await app.request("/api/themes", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Ocean Slate",
        mode: "dark",
        variables: { ...baseVars, primaryColor: "#38bdf8" },
      }),
    });
    assert.equal(createRes.status, 201);
    const { theme } = (await createRes.json()) as { theme: { id: string; name: string } };
    assert.equal(theme.name, "Ocean Slate");

    // Edit custom theme
    const patchRes = await app.request(`/api/themes/${theme.id}`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Ocean Slate v2" }),
    });
    assert.equal(patchRes.status, 200);

    // Activate custom theme
    await app.request("/api/settings", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ activeThemeId: theme.id }),
    });

    // Block editing or deleting built-in themes
    const editBuiltin = await app.request("/api/themes/autumn", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Hacked" }),
    });
    assert.equal(editBuiltin.status, 400);

    const delBuiltin = await app.request("/api/themes/autumn", {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(delBuiltin.status, 400);

    // Import theme JSON
    const importRes = await app.request("/api/themes/import", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Imported Sand",
        mode: "light",
        variables: { ...baseVars, background: "#f5f0e6" },
      }),
    });
    assert.equal(importRes.status, 201);

    // Delete active custom theme -> activeThemeId falls back to 'autumn'
    const delRes = await app.request(`/api/themes/${theme.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()) as { settings: { activeThemeId: string } };
    assert.equal(delBody.settings.activeThemeId, "autumn");
  });

  it("validates wallpaper uploads, cleans up orphaned wallpapers, and persists partial customCss & keybindings", async () => {
    const deps: AppDependencies = {
      db,
      config: makeTestConfig(tmpDir, db.dbPath),
      secretKey,
    };
    const app = createApp(deps);
    const cookie = await onboard(app);

    // Reject spoofed HTML as wallpaper
    const badFd = new FormData();
    badFd.append(
      "file",
      new File([new TextEncoder().encode("<html>nope</html>")], "wall.png", { type: "image/png" }),
    );
    const badRes = await app.request("/api/system/wallpaper", {
      method: "POST",
      headers: { Cookie: cookie },
      body: badFd,
    });
    assert.equal(badRes.status, 400);

    // Upload valid PNG wallpaper
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(VALID_PNG)], "bg.png", { type: "image/png" }));
    const upRes = await app.request("/api/system/wallpaper", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd,
    });
    assert.equal(upRes.status, 201);
    const uploaded = (await upRes.json()) as { wallpaperPath: string; filename: string };
    assert.match(uploaded.wallpaperPath, /^\/api\/uploads\/wallpaper-[a-f0-9]{16}\.png$/);

    const diskPath = path.join(deps.config.uploadsDir, uploaded.filename);
    assert.ok(existsSync(diskPath));

    // Apply wallpaper, customCss, and partial keybinding update
    const patchRes = await app.request("/api/settings", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        wallpaper: { type: "upload", value: uploaded.wallpaperPath, blurPx: 6, dimOpacity: 0.4 },
        customCss: ".bb-widget-shell { letter-spacing: 0.01em; }",
        keybindings: { openSettings: "Ctrl+Shift+P" },
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as {
      settings: {
        wallpaper: { type: string; blurPx: number };
        customCss: string;
        keybindings: { openSettings: string; focusOmnibox: string };
      };
    };
    assert.equal(patched.settings.wallpaper.blurPx, 6);
    assert.equal(patched.settings.keybindings.openSettings, "Ctrl+Shift+P");
    assert.equal(patched.settings.keybindings.focusOmnibox, "/");

    // Clear wallpaper -> uploaded wallpaper file must be auto-deleted as orphan
    await app.request("/api/settings", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ wallpaper: { type: "none", value: "" } }),
    });
    assert.equal(existsSync(diskPath), false);
  });

  it("performs a live WAL-safe .zip backup (VACUUM INTO) and atomic restore of SQLite, uploads, and custom widgets", async () => {
    const deps: AppDependencies = {
      db,
      config: makeTestConfig(tmpDir, db.dbPath),
      secretKey,
    };
    const app = createApp(deps);
    const cookie = await onboard(app);

    // Seed custom theme, wallpaper upload, custom widget, and settings
    const baseVars = BUILTIN_THEMES[0]!.variables;
    const themeRes = await app.request("/api/themes", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Backup Theme",
        mode: "dark",
        variables: { ...baseVars, primaryColor: "#22c55e" },
      }),
    });
    const { theme } = (await themeRes.json()) as { theme: { id: string } };

    const wpFd = new FormData();
    wpFd.append("file", new File([new Uint8Array(VALID_PNG)], "bg.png", { type: "image/png" }));
    const wpRes = await app.request("/api/system/wallpaper", {
      method: "POST",
      headers: { Cookie: cookie },
      body: wpFd,
    });
    const wp = (await wpRes.json()) as { wallpaperPath: string; filename: string };

    await app.request("/api/settings", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        siteTitle: "My Backed Up Board",
        activeThemeId: theme.id,
        wallpaper: { type: "upload", value: wp.wallpaperPath, blurPx: 4, dimOpacity: 0.3 },
        customCss: "/* backup css */",
      }),
    });

    const widgetRes = await app.request("/api/widgets/editor", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        manifestJson: JSON.stringify({
          id: "custom.backup-widget",
          name: "Backup Widget",
          version: "1.0.0",
          renderer: "module",
          entry: "index.js",
          defaultSize: { w: 4, h: 2 },
        }),
        entryCode: "export function mount(el) { el.textContent = 'restored'; }",
        styleCss: ".x { color: red; }",
      }),
    });
    assert.equal(widgetRes.status, 200);

    // Seed a large ephemeral http_cache BLOB to verify backup snapshots strip http_cache
    const bigBlob = Buffer.alloc(512 * 1024, 0x42);
    db.sqlite
      .prepare(
        "INSERT INTO http_cache (cache_key, status_code, content_type, body, fetched_at, expires_at) VALUES (?, 200, 'image/jpeg', ?, ?, ?)",
      )
      .run("proxy:test:blob", bigBlob, Date.now(), Date.now() + 60_000);

    // Download full backup .zip
    const backupRes = await app.request("/api/system/backup", {
      headers: { Cookie: cookie },
    });
    assert.equal(backupRes.status, 200);
    assert.equal(backupRes.headers.get("content-type"), "application/zip");
    const backupBytes = Buffer.from(await backupRes.arrayBuffer());

    const zipEntries = readZipEntries(backupBytes);
    const names = new Set(zipEntries.map((e) => e.name));
    assert.ok(names.has("backup.json"));
    assert.ok(names.has("blomboard.db"));
    assert.ok(names.has(`uploads/${wp.filename}`));
    assert.ok(names.has("widgets/custom.backup-widget/index.js"));
    const backedUpDb = zipEntries.find((e) => e.name === "blomboard.db")!;
    assert.ok(
      backedUpDb.content.length < bigBlob.length,
      "Backup blomboard.db should exclude ephemeral http_cache BLOBs",
    );

    // Corrupt current state: change title, delete custom theme & custom widget, clear wallpaper
    await app.request("/api/settings", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        siteTitle: "Wiped Board",
        activeThemeId: "autumn",
        wallpaper: { type: "none", value: "" },
        customCss: "",
      }),
    });
    await app.request(`/api/themes/${theme.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    await app.request("/api/widgets/custom.backup-widget", {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(existsSync(path.join(deps.config.uploadsDir, wp.filename)), false);
    assert.equal(
      existsSync(path.join(deps.config.widgetsDir, "custom.backup-widget", "index.js")),
      false,
    );

    // Reject invalid backup archive without touching live state
    const badBackupZip = createZipBuffer([{ name: "blomboard.db", content: "not-a-sqlite-db" }]);
    const badRestoreFd = new FormData();
    badRestoreFd.append("file", new File([new Uint8Array(badBackupZip)], "corrupt.zip"));
    const badRestoreRes = await app.request("/api/system/restore", {
      method: "POST",
      headers: { Cookie: cookie },
      body: badRestoreFd,
    });
    assert.equal(badRestoreRes.status, 400);

    // Restore valid backup atomically
    const restoreFd = new FormData();
    restoreFd.append("file", new File([new Uint8Array(backupBytes)], "backup.zip"));
    const restoreRes = await app.request("/api/system/restore", {
      method: "POST",
      headers: { Cookie: cookie },
      body: restoreFd,
    });
    assert.equal(restoreRes.status, 200);
    const restored = (await restoreRes.json()) as {
      restored: boolean;
      settings: { siteTitle: string; activeThemeId: string; customCss: string };
      themes: Array<{ id: string }>;
    };
    assert.equal(restored.restored, true);
    assert.equal(restored.settings.siteTitle, "My Backed Up Board");
    assert.equal(restored.settings.activeThemeId, theme.id);
    assert.equal(restored.settings.customCss, "/* backup css */");
    assert.ok(restored.themes.some((t) => t.id === theme.id));

    // Verify restored files exist on disk AND custom widget asset route serves restored code
    assert.ok(existsSync(path.join(deps.config.uploadsDir, wp.filename)));
    assert.ok(existsSync(path.join(deps.config.widgetsDir, "custom.backup-widget", "index.js")));

    const widgetAssetRes = await app.request(
      "/api/widgets/assets/custom.backup-widget/index.js",
      { headers: { Cookie: cookie } },
    );
    assert.equal(widgetAssetRes.status, 200);
    assert.match(await widgetAssetRes.text(), /restored/);
  });
});
