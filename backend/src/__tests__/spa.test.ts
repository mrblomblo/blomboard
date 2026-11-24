import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createApp } from "../app.js";
import { type AppConfig, REPO_ROOT } from "../config.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";

describe("SPA static serving", () => {
  let db: BlomboardDB;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  afterEach(() => {
    db.close();
  });

  it("serves built frontend index.html and favicon when frontend/dist exists", async () => {
    const distDir = path.join(REPO_ROOT, "frontend", "dist");
    if (!existsSync(distDir)) {
      return;
    }

    const config: AppConfig = {
      host: "127.0.0.1",
      port: 7850,
      dataDir: "/tmp/blomboard-test",
      dbPath: ":memory:",
      uploadsDir: "/tmp/blomboard-test/uploads",
      widgetsDir: "/tmp/blomboard-test/widgets",
      frontendDistDir: distDir,
      secretKeyEnv: undefined,
      cookieSecure: false,
      demoMode: true,
      corsOrigins: ["http://localhost:5173"],
    };

    const app = createApp({ db, config, secretKey: crypto.randomBytes(32) });

    const rootRes = await app.request("/");
    assert.equal(rootRes.status, 200);
    const html = await rootRes.text();
    assert.ok(html.includes('<div id="root"></div>'));

    const favRes = await app.request("/favicon.ico");
    assert.equal(favRes.status, 200);
    const favType = favRes.headers.get("content-type") ?? "";
    assert.ok(!favType.includes("text/html"), `Expected static asset, got content-type: ${favType}`);

    const svgRes = await app.request("/favicon.svg");
    assert.equal(svgRes.status, 200);
    const svgType = svgRes.headers.get("content-type") ?? "";
    assert.ok(svgType.includes("image/svg+xml"), `Expected SVG favicon, got content-type: ${svgType}`);
  });
});
