import assert from "node:assert/strict";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  BUILTIN_WIDGET_MANIFESTS,
  findNextAvailablePosition,
  resolveCollisions,
  WidgetManifestSchema,
} from "@blomboard/shared";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { decryptWidgetSecrets, getWidgetInstance, getWidgetRegistryEntry, SECRET_MASK_SENTINEL } from "../db/board.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
}

function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    host: "127.0.0.1",
    port: 7850,
    dataDir: "/tmp/blomboard-test",
    dbPath: ":memory:",
    uploadsDir: "/tmp/blomboard-test/uploads",
    widgetsDir: "/tmp/blomboard-test/widgets",
    frontendDistDir: "/tmp/blomboard-nonexistent-dist",
    secretKeyEnv: undefined,
    cookieSecure: false,
    demoMode: false,
    corsOrigins: ["http://localhost:5173"],
    ...overrides,
  };
}

describe("grid collision solver and manifest validation", () => {
  it("validates all built-in widget manifests cleanly", () => {
    assert.ok(BUILTIN_WIDGET_MANIFESTS.length >= 13);
    for (const manifest of BUILTIN_WIDGET_MANIFESTS) {
      const parsed = WidgetManifestSchema.safeParse(manifest);
      assert.equal(parsed.success, true, `Manifest ${manifest.id} failed validation`);
    }
  });

  it("rejects malformed widget IDs", () => {
    const res = WidgetManifestSchema.safeParse({
      id: "INVALID ID!",
      name: "Bad",
      version: "1.0.0",
      defaultSize: { w: 4, h: 2 },
    });
    assert.equal(res.success, false);
  });

  it("pushes colliding widgets downward deterministically (including 0.5 subgrid step)", () => {
    const items = [
      { id: "a", x: 0, y: 0, w: 4, h: 2 },
      { id: "b", x: 0, y: 2, w: 4, h: 2 },
      { id: "c", x: 0.5, y: 0.5, w: 4, h: 2 },
    ];
    const resolved = resolveCollisions(items, "c", 12, 0.5);
    const byId = new Map(resolved.map((r) => [r.id, r]));
    assert.equal(byId.get("c")?.x, 0.5);
    assert.equal(byId.get("c")?.y, 0.5);
    assert.equal(byId.get("a")?.y, 2.5);
    assert.equal(byId.get("b")?.y, 4.5);
  });

  it("finds next available non-overlapping slot", () => {
    const existing = [
      { id: "a", x: 0, y: 0, w: 6, h: 2 },
      { id: "b", x: 6, y: 0, w: 4, h: 2 },
    ];
    const slotSmall = findNextAvailablePosition(existing, 2, 2, 12);
    assert.deepEqual(slotSmall, { x: 10, y: 0, w: 2, h: 2 });

    const slotWide = findNextAvailablePosition(existing, 4, 2, 12);
    assert.deepEqual(slotWide, { x: 0, y: 2, w: 4, h: 2 });
  });
});

describe("board, widget instances, KV, subgrid, and settings persistence API", () => {
  let db: BlomboardDB;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  afterEach(() => {
    db.close();
  });

  async function onboard(app: ReturnType<typeof createApp>, layoutPreset = "minimal") {
    const res = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "admin",
        password: "password123",
        secureMode: false,
        layoutPreset,
      }),
    });
    assert.equal(res.status, 201);
    return extractCookieHeader(res);
  }

  it("preserves all existing settings across partial PATCH updates", async () => {
    const app = createApp({
      db,
      config: makeTestConfig(),
      secretKey: crypto.randomBytes(32),
    });
    const cookie = await onboard(app, "minimal");

    // 1. Change theme + verify canonical built-in theme order (Dracula & Catppuccin Latte swapped)
    const r1 = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ activeThemeId: "ctp-mocha" }),
    });
    assert.equal(r1.status, 200);
    const d1 = await r1.json();
    assert.deepEqual(
      d1.themes.slice(0, 4).map((t: { id: string }) => t.id),
      ["autumn", "dracula", "ctp-mocha", "ctp-latte"],
    );

    // 2. Change borderRadius only -> activeThemeId must NOT reset
    const r2 = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ borderRadius: 12 }),
    });
    assert.equal(r2.status, 200);
    const s2 = (await r2.json()).settings;
    assert.equal(s2.activeThemeId, "ctp-mocha");
    assert.equal(s2.borderRadius, 12);

    // 3. Toggle secureMode & subgridPositioning & gridColumns -> all prior fields preserved
    const r3 = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ secureMode: true, gridColumns: 16, subgridPositioning: true }),
    });
    assert.equal(r3.status, 200);
    const s3 = (await r3.json()).settings;
    assert.equal(s3.activeThemeId, "ctp-mocha");
    assert.equal(s3.borderRadius, 12);
    assert.equal(s3.secureMode, true);
    assert.equal(s3.gridColumns, 16);
    assert.equal(s3.subgridPositioning, true);
  });

  it("seeds preset on onboarding and enforces admin_only widget visibility", async () => {
    const app = createApp({
      db,
      config: makeTestConfig(),
      secretKey: crypto.randomBytes(32),
    });

    const cookie = await onboard(app, "minimal");

    const boardAdmin = await app.request("/api/board", {
      headers: { Cookie: cookie },
    });
    assert.equal(boardAdmin.status, 200);
    const adminData = await boardAdmin.json();
    assert.equal(adminData.instances.length, 3);
    assert.ok(adminData.registry.length >= 13);
    assert.equal(adminData.instances[0].frameless, true);

    const createRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        widgetId: "util.notes",
        adminOnly: true,
        titleOverride: "Private Scratchpad",
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.instance.adminOnly, true);

    const adminList = await (await app.request("/api/board", { headers: { Cookie: cookie } })).json();
    const publicList = await (await app.request("/api/board")).json();
    assert.equal(adminList.instances.length, 4);
    assert.equal(publicList.instances.length, 3);

    const kvDenied = await app.request(`/api/widgets/instances/${created.instance.id}/kv/draft`);
    assert.equal(kvDenied.status, 404);

    const kvPut = await app.request(`/api/widgets/instances/${created.instance.id}/kv/draft`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ value: { text: "hello world" } }),
    });
    assert.equal(kvPut.status, 200);

    const kvGet = await app.request(`/api/widgets/instances/${created.instance.id}/kv/draft`, {
      headers: { Cookie: cookie },
    });
    assert.equal(kvGet.status, 200);
    assert.deepEqual(await kvGet.json(), { key: "draft", value: { text: "hello world" } });
  });

  it("supports configurable grid columns, 0.5 subgrid positioning, duplication, and presets", async () => {
    const app = createApp({
      db,
      config: makeTestConfig(),
      secretKey: crypto.randomBytes(32),
    });
    const cookie = await onboard(app, "minimal");

    // Enable 16-column grid + subgrid positioning
    const cfgRes = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ gridColumns: 16, subgridPositioning: true }),
    });
    assert.equal(cfgRes.status, 200);

    const initial = await (await app.request("/api/board", { headers: { Cookie: cookie } })).json();
    const first = initial.instances[0];

    const dupRes = await app.request(`/api/board/instances/${first.id}/duplicate`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(dupRes.status, 201);
    const dup = (await dupRes.json()).instance;
    assert.notEqual(dup.id, first.id);

    // Place at 0.5 half-cell coordinates beyond 12 columns
    const layoutRes = await app.request("/api/board/layout", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        items: [{ id: dup.id, x: 12.5, y: 1.5, w: 3.5, h: 2.5, mobileOrder: 4 }],
      }),
    });
    assert.equal(layoutRes.status, 200);
    const updatedLayout = await layoutRes.json();
    const moved = updatedLayout.instances.find((i: { id: string }) => i.id === dup.id);
    assert.equal(moved.x, 12.5);
    assert.equal(moved.y, 1.5);
    assert.equal(moved.w, 3.5);
    assert.equal(moved.h, 2.5);

    const suiteRes = await app.request("/api/board/preset", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ preset: "blom-suite" }),
    });
    assert.equal(suiteRes.status, 200);
    assert.equal((await suiteRes.json()).instances.length, 7);

    const blankRes = await app.request("/api/board/preset", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ preset: "blank" }),
    });
    assert.equal(blankRes.status, 200);
    assert.equal((await blankRes.json()).instances.length, 0);
  });

  it("saves and restores custom layout presets with encrypted secrets while excluding user notes content", async () => {
    const secretKey = crypto.randomBytes(32);
    const app = createApp({
      db,
      config: makeTestConfig(),
      secretKey,
    });
    const cookie = await onboard(app, "blank");

    // Configure custom grid + subgrid
    await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ gridColumns: 16, subgridPositioning: true }),
    });

    // Add a Blombooru widget with a secret API key
    const booruRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        widgetId: "blom.booru.feed",
        x: 0.5,
        y: 1,
        w: 6,
        h: 4,
        mobileOrder: 2,
        frameless: true,
        adminOnly: true,
        titleOverride: "My Feed",
        config: {
          baseUrl: "http://localhost:8000",
          apiKey: "blom_preset_secret_key",
          tags: "landscape",
        },
      }),
    });
    assert.equal(booruRes.status, 201);

    // Add a Notes widget with pinned "todos" tab + user content
    const notesRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        widgetId: "util.notes",
        x: 7,
        y: 1,
        w: 5,
        h: 4,
        mobileOrder: 0,
        config: { mode: "todos" },
      }),
    });
    assert.equal(notesRes.status, 201);
    const notesInst = (await notesRes.json()).instance;

    const putNote = await app.request(`/api/notes/${notesInst.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        content: "Private user note that should NOT be in presets",
        todos: [{ id: "t1", text: "Secret task", done: false }],
        sketches: [],
      }),
    });
    assert.equal(putNote.status, 200);

    // Save current layout as a custom preset
    const saveRes = await app.request("/api/board/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "Workday" }),
    });
    assert.equal(saveRes.status, 201);
    const saveText = await saveRes.text();
    assert.equal(saveText.includes("blom_preset_secret_key"), false);
    assert.equal(saveText.includes("Private user note"), false);
    const savedPreset = JSON.parse(saveText).preset;
    assert.equal(savedPreset.name, "Workday");
    assert.equal(savedPreset.widgetCount, 2);
    assert.equal(savedPreset.gridColumns, 16);
    assert.equal(savedPreset.subgridPositioning, true);

    // Wipe board & reset grid settings
    await app.request("/api/board/preset", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ preset: "blank" }),
    });
    await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ gridColumns: 12, subgridPositioning: false }),
    });

    // Apply the saved custom preset
    const applyRes = await app.request(`/api/board/presets/${savedPreset.id}/apply`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(applyRes.status, 200);
    const applyRaw = await applyRes.text();
    assert.equal(applyRaw.includes("blom_preset_secret_key"), false);
    const applied = JSON.parse(applyRaw);
    assert.equal(applied.settings.gridColumns, 16);
    assert.equal(applied.settings.subgridPositioning, true);
    assert.equal(applied.instances.length, 2);

    const restoredBooru = applied.instances.find((i: { widgetId: string }) => i.widgetId === "blom.booru.feed");
    assert.ok(restoredBooru);
    assert.equal(restoredBooru.x, 0.5);
    assert.equal(restoredBooru.y, 1);
    assert.equal(restoredBooru.w, 6);
    assert.equal(restoredBooru.h, 4);
    assert.equal(restoredBooru.mobileOrder, 2);
    assert.equal(restoredBooru.frameless, true);
    assert.equal(restoredBooru.adminOnly, true);
    assert.equal(restoredBooru.titleOverride, "My Feed");
    assert.equal(restoredBooru.config.apiKey, SECRET_MASK_SENTINEL);
    assert.equal(restoredBooru.config.tags, "landscape");

    // Verify encrypted secret decrypts properly server-side
    const rawRestored = getWidgetInstance(db.sqlite, restoredBooru.id, { maskSecrets: false })!;
    const manifest = getWidgetRegistryEntry(db.sqlite, "blom.booru.feed")!.manifest;
    const decrypted = decryptWidgetSecrets(manifest, rawRestored.config, secretKey);
    assert.equal(decrypted.apiKey, "blom_preset_secret_key");

    // Verify pinned tab persisted on Notes widget, while user notes/todos were NOT persisted
    const restoredNotes = applied.instances.find((i: { widgetId: string }) => i.widgetId === "util.notes");
    assert.ok(restoredNotes);
    assert.equal(restoredNotes.config.mode, "todos");
    assert.equal(restoredNotes.mobileOrder, 0);

    const noteData = await (
      await app.request(`/api/notes/${restoredNotes.id}`, { headers: { Cookie: cookie } })
    ).json();
    assert.equal(noteData.note.content, "");
    assert.deepEqual(noteData.note.todos, []);
    assert.deepEqual(noteData.note.sketches, []);

    // Delete preset
    const delRes = await app.request(`/api/board/presets/${savedPreset.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).presets.length, 0);
  });
});
