import assert from "node:assert/strict";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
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

describe("auth, onboarding, and security modes", () => {
  let db: BlomboardDB;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  afterEach(() => {
    db.close();
  });

  it("completes onboarding, creates session, and blocks repeat onboarding", async () => {
    const app = createApp({
      db,
      config: makeTestConfig(),
      secretKey: crypto.randomBytes(32),
    });

    const initialStatus = await app.request("/api/auth/status");
    assert.equal(initialStatus.status, 200);
    assert.deepEqual(await initialStatus.json(), {
      onboarded: false,
      authenticated: false,
      username: null,
      secureMode: false,
      demoMode: false,
      siteTitle: "Blomboard",
      layoutPreset: "minimal",
    });

    const onboardRes = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "blomblo",
        password: "super-secret-password",
        secureMode: false,
        layoutPreset: "blom-suite",
        siteTitle: "Blom HQ",
      }),
    });
    assert.equal(onboardRes.status, 201);
    const cookie = extractCookieHeader(onboardRes);
    const onboardBody = await onboardRes.json();
    assert.equal(onboardBody.onboarded, true);
    assert.equal(onboardBody.authenticated, true);
    assert.equal(onboardBody.username, "blomblo");
    assert.equal(onboardBody.layoutPreset, "blom-suite");

    const secondOnboard = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        username: "other",
        password: "another-password",
      }),
    });
    assert.equal(secondOnboard.status, 409);

    const statusWithCookie = await app.request("/api/auth/status", {
      headers: { Cookie: cookie },
    });
    const statusBody = await statusWithCookie.json();
    assert.equal(statusBody.authenticated, true);
    assert.equal(statusBody.username, "blomblo");
  });

  it("enforces Admin Mode for mutations and Secure Mode for viewing", async () => {
    const app = createApp({
      db,
      config: makeTestConfig(),
      secretKey: crypto.randomBytes(32),
    });

    const onboardRes = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "admin",
        password: "password123",
        secureMode: false,
        layoutPreset: "minimal",
      }),
    });
    const cookie = extractCookieHeader(onboardRes);

    // Public read succeeds when Secure Mode is off
    const publicRead = await app.request("/api/settings");
    assert.equal(publicRead.status, 200);

    // Unauthenticated mutation is rejected
    const unauthPatch = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secureMode: true }),
    });
    assert.equal(unauthPatch.status, 401);

    // Authenticated admin enables Secure Mode
    const authPatch = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ secureMode: true }),
    });
    assert.equal(authPatch.status, 200);

    // Public read is now blocked by Secure Mode
    const blockedRead = await app.request("/api/settings");
    assert.equal(blockedRead.status, 401);

    // Health and auth status remain accessible
    const healthRes = await app.request("/api/health");
    assert.equal(healthRes.status, 200);
    const statusRes = await app.request("/api/auth/status");
    assert.equal(statusRes.status, 200);
    assert.equal((await statusRes.json()).secureMode, true);

    // Authenticated read succeeds
    const allowedRead = await app.request("/api/settings", {
      headers: { Cookie: cookie },
    });
    assert.equal(allowedRead.status, 200);

    // Logout clears session
    const logoutRes = await app.request("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await app.request("/api/settings", {
      headers: { Cookie: cookie },
    });
    assert.equal(afterLogout.status, 401);

    // Re-login works with valid credentials and fails with wrong password
    const badLogin = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "password123" }),
    });
    assert.equal(goodLogin.status, 200);
    const newCookie = extractCookieHeader(goodLogin);
    const authedAgain = await app.request("/api/settings", {
      headers: { Cookie: newCookie },
    });
    assert.equal(authedAgain.status, 200);
  });

  it("blocks mutations in Demo Mode", async () => {
    const app = createApp({
      db,
      config: makeTestConfig({ demoMode: true }),
      secretKey: crypto.randomBytes(32),
    });

    const onboardRes = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "demo", password: "password123" }),
    });
    assert.equal(onboardRes.status, 403);

    const patchRes = await app.request("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteTitle: "Hacked" }),
    });
    assert.equal(patchRes.status, 403);
  });
});
