import assert from "node:assert/strict";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";
import { seedDemoData } from "../db/demoSeed.js";
import type { AppDependencies } from "../types.js";

function makeDemoConfig(): AppConfig {
  return {
    host: "127.0.0.1",
    port: 7850,
    dataDir: "/tmp/blomboard-demo-test",
    dbPath: ":memory:",
    uploadsDir: "/tmp/blomboard-demo-test/uploads",
    widgetsDir: "/tmp/blomboard-demo-test/widgets",
    frontendDistDir: "/tmp/blomboard-nonexistent-dist",
    secretKeyEnv: undefined,
    cookieSecure: false,
    demoMode: true,
    corsOrigins: ["http://localhost:5173"],
  };
}

describe("Phase 7: Demo Mode seeding and read-only enforcement", () => {
  let db: BlomboardDB;
  let secretKey: Buffer;

  beforeEach(() => {
    db = openDatabase(":memory:");
    secretKey = crypto.randomBytes(32);
    seedDemoData(db);
  });

  afterEach(() => {
    db.close();
  });

  it("seeds a full interactive showcase board and serves public read endpoints cleanly", async () => {
    const deps: AppDependencies = { db, config: makeDemoConfig(), secretKey };
    const app = createApp(deps);

    const authRes = await app.request("/api/auth/status");
    assert.equal(authRes.status, 200);
    const auth = (await authRes.json()) as {
      onboarded: boolean;
      authenticated: boolean;
      demoMode: boolean;
      siteTitle: string;
    };
    assert.equal(auth.onboarded, true);
    assert.equal(auth.authenticated, false);
    assert.equal(auth.demoMode, true);
    assert.equal(auth.siteTitle, "Blomboard (Demo)");

    const boardRes = await app.request("/api/board");
    assert.equal(boardRes.status, 200);
    const board = (await boardRes.json()) as {
      instances: Array<{ id: string; widgetId: string }>;
    };
    assert.ok(board.instances.length >= 6);
    assert.ok(board.instances.some((i) => i.widgetId === "core.clock"));
    assert.ok(board.instances.some((i) => i.widgetId === "core.omnibox"));
    assert.ok(board.instances.some((i) => i.widgetId === "core.bookmarks"));
    assert.ok(board.instances.some((i) => i.widgetId === "util.pomodoro"));

    const bmRes = await app.request("/api/bookmarks");
    assert.equal(bmRes.status, 200);
    const bm = (await bmRes.json()) as {
      categories: unknown[];
      bookmarks: unknown[];
    };
    assert.equal(bm.categories.length, 3);
    assert.ok(bm.bookmarks.length >= 6);

    const noteRes = await app.request("/api/notes/demo-inst-notes");
    assert.equal(noteRes.status, 200);
    const noteBody = (await noteRes.json()) as {
      note: { content: string; todos: unknown[] };
    };
    assert.match(noteBody.note.content, /Welcome to Blomboard/);
    assert.equal(noteBody.note.todos.length, 4);
  });

  it("blocks all mutations, logins, uploads, theme edits, and restores with 403 in Demo Mode", async () => {
    const deps: AppDependencies = { db, config: makeDemoConfig(), secretKey };
    const app = createApp(deps);

    const blockedRequests: Array<[string, RequestInit]> = [
      [
        "/api/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "admin", password: "password123" }),
        },
      ],
      [
        "/api/auth/onboarding",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "admin", password: "password123" }),
        },
      ],
      [
        "/api/settings",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ siteTitle: "Hacked" }),
        },
      ],
      [
        "/api/board/instances",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ widgetId: "core.clock" }),
        },
      ],
      [
        "/api/bookmarks",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Test", url: "https://example.com" }),
        },
      ],
      [
        "/api/themes",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Evil", mode: "dark", variables: {} }),
        },
      ],
      ["/api/system/backup", { method: "GET" }],
      ["/api/system/restore", { method: "POST" }],
      ["/api/widgets/upload-audio", { method: "POST" }],
    ];

    for (const [url, init] of blockedRequests) {
      const res = await app.request(url, init);
      assert.equal(res.status, 403, `Expected 403 in Demo Mode for ${init.method ?? "GET"} ${url}`);
    }
  });
});
