import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { extractJsonPath, formatExtractedValue } from "@blomboard/shared";
import { Hono } from "hono";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { SECRET_MASK_SENTINEL } from "../db/board.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";
import { attachAuthContext } from "../middleware/auth.js";
import { createAuthRouter } from "../routes/auth.js";
import { createBoardRouter } from "../routes/board.js";
import { createProxyRouter } from "../routes/proxy.js";
import { createWidgetsRouter } from "../routes/widgets.js";
import { createZipBuffer, readZipEntries } from "../services/zip.js";
import type { AppDependencies, AppEnv } from "../types.js";

const REPO_ROOT = path.resolve(process.cwd(), "..");
const EXAMPLES_DIR = path.join(REPO_ROOT, "examples", "widgets");

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
}

function makeTestConfig(tmpDir: string): AppConfig {
  return {
    host: "127.0.0.1",
    port: 7850,
    dataDir: tmpDir,
    dbPath: ":memory:",
    uploadsDir: path.join(tmpDir, "uploads"),
    widgetsDir: path.join(tmpDir, "widgets"),
    frontendDistDir: path.join(tmpDir, "nonexistent-dist"),
    secretKeyEnv: undefined,
    cookieSecure: false,
    demoMode: false,
    corsOrigins: ["http://localhost:5173"],
  };
}

function collectExampleFiles(
  dir: string,
  prefix = "",
  overrideId?: string,
): Array<{ name: string; content: Buffer }> {
  const out: Array<{ name: string; content: Buffer }> = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectExampleFiles(full, rel, overrideId));
    } else if (st.isFile()) {
      if (overrideId && name === "widget.json") {
        const parsed = JSON.parse(readFileSync(full, "utf8")) as Record<string, unknown>;
        parsed.id = overrideId;
        parsed.category = "custom";
        out.push({ name: rel, content: Buffer.from(JSON.stringify(parsed, null, 2), "utf8") });
      } else {
        out.push({ name: rel, content: readFileSync(full) });
      }
    }
  }
  return out;
}

describe("Custom widget stack torture tests (real example widgets)", () => {
  let db: BlomboardDB;
  let secretKey: Buffer;
  let tmpDir: string;

  beforeEach(() => {
    db = openDatabase(":memory:");
    secretKey = crypto.randomBytes(32);
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "blomboard-torture-"));
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  async function onboard(app: Hono<AppEnv>): Promise<string> {
    const res = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "password123" }),
    });
    assert.equal(res.status, 201);
    return extractCookieHeader(res);
  }

  it("automatically seeds all example widgets as builtins on new installs, serves their assets, and supports full multi-file forking", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(tmpDir), secretKey };
    const app = createApp(deps);
    const cookie = await onboard(app);

    const listRes = await app.request("/api/widgets", { headers: { Cookie: cookie } });
    assert.equal(listRes.status, 200);
    const { widgets } = (await listRes.json()) as {
      widgets: Array<{ id: string; source: string; manifest: { renderer: string } }>;
    };
    const byId = new Map(widgets.map((w) => [w.id, w]));

    for (const id of [
      "util.pomodoro",
      "util.github-radar",
      "util.hn-pulse",
      "util.webhook-runner",
    ]) {
      assert.equal(byId.get(id)?.source, "builtin", `Expected ${id} to be seeded as builtin`);
    }
    assert.equal(byId.get("util.hn-pulse")?.manifest.renderer, "declarative");

    // Packaged built-in assets must be served directly with no-cache & SVG CSP
    const jsRes = await app.request("/api/widgets/assets/util.pomodoro/lib/timerEngine.js", {
      headers: { Cookie: cookie },
    });
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get("cache-control"), "no-cache");

    const svgRes = await app.request("/api/widgets/assets/util.pomodoro/assets/timer-badge.svg", {
      headers: { Cookie: cookie },
    });
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers.get("content-security-policy") ?? "", /default-src 'none'/);

    // Forking a packaged built-in copies its real entry, styles, AND nested helper/asset files
    const forkRes = await app.request("/api/widgets/util.pomodoro/fork", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ newId: "custom.my-pomodoro", newName: "My Pomodoro" }),
    });
    assert.equal(forkRes.status, 201);

    const forkedHelper = await app.request(
      "/api/widgets/assets/custom.my-pomodoro/lib/timerEngine.js",
      { headers: { Cookie: cookie } },
    );
    assert.equal(forkedHelper.status, 200);

    const forkedFilesRes = await app.request("/api/widgets/custom.my-pomodoro/files", {
      headers: { Cookie: cookie },
    });
    const forkedFiles = (await forkedFilesRes.json()) as { entryCode: string; styleCss: string };
    assert.match(forkedFiles.entryCode, /resolveDurations/);
    assert.match(forkedFiles.styleCss, /pomo-ring-progress/);
  });

  it("tortures multi-file .zip install, disallowed file filtering, asset CSP/no-cache, editor preservation, fork, KV isolation, and 256KB KV guard (pomodoro-focus)", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(tmpDir), secretKey };
    const app = createApp(deps);
    const cookie = await onboard(app);

    // Pack pomodoro-focus inside a single wrapper folder + sneak in a disallowed .exe file
    const rawFiles = collectExampleFiles(
      path.join(EXAMPLES_DIR, "pomodoro-focus"),
      "pomodoro-focus-v1",
      "custom.pomodoro-focus",
    );
    rawFiles.push({
      name: "pomodoro-focus-v1/ignore-me.exe",
      content: Buffer.from("MZ-not-allowed", "utf8"),
    });
    const zipBuf = createZipBuffer(rawFiles);

    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(zipBuf)], "pomodoro-focus.zip"));
    const installRes = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd,
    });
    assert.equal(installRes.status, 201);

    // Relative ES module helper must be served with JS MIME + no-cache for hot-reload
    const helperRes = await app.request(
      "/api/widgets/assets/custom.pomodoro-focus/lib/timerEngine.js",
      { headers: { Cookie: cookie } },
    );
    assert.equal(helperRes.status, 200);
    assert.match(helperRes.headers.get("content-type") ?? "", /javascript/);
    assert.equal(helperRes.headers.get("cache-control"), "no-cache");

    // Local SVG asset must be served with strict CSP
    const svgRes = await app.request(
      "/api/widgets/assets/custom.pomodoro-focus/assets/timer-badge.svg",
      { headers: { Cookie: cookie } },
    );
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers.get("content-type"), "image/svg+xml");
    assert.match(svgRes.headers.get("content-security-policy") ?? "", /default-src 'none'/);

    // Disallowed .exe file must NEVER have been written or served
    const exeRes = await app.request(
      "/api/widgets/assets/custom.pomodoro-focus/ignore-me.exe",
      { headers: { Cookie: cookie } },
    );
    assert.equal(exeRes.status, 404);

    // Edit index.js in Code Editor and verify sibling lib/timerEngine.js and assets/timer-badge.svg SURVIVE!
    const filesRes = await app.request("/api/widgets/custom.pomodoro-focus/files", {
      headers: { Cookie: cookie },
    });
    assert.equal(filesRes.status, 200);
    const files = (await filesRes.json()) as {
      manifestJson: string;
      entryCode: string;
      styleCss: string;
    };

    const editorSaveRes = await app.request("/api/widgets/editor", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        manifestJson: files.manifestJson,
        entryCode: `${files.entryCode}\n// edited-in-browser\n`,
        styleCss: files.styleCss,
      }),
    });
    assert.equal(editorSaveRes.status, 200);

    const helperAfterEdit = await app.request(
      "/api/widgets/assets/custom.pomodoro-focus/lib/timerEngine.js",
      { headers: { Cookie: cookie } },
    );
    assert.equal(helperAfterEdit.status, 200);

    const svgAfterEdit = await app.request(
      "/api/widgets/assets/custom.pomodoro-focus/assets/timer-badge.svg",
      { headers: { Cookie: cookie } },
    );
    assert.equal(svgAfterEdit.status, 200);

    // Fork into custom.pomodoro-fork and verify sibling files were copied too!
    const forkRes = await app.request("/api/widgets/custom.pomodoro-focus/fork", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ newId: "custom.pomodoro-fork", newName: "Pomodoro Fork" }),
    });
    assert.equal(forkRes.status, 201);

    const forkedHelper = await app.request(
      "/api/widgets/assets/custom.pomodoro-fork/lib/timerEngine.js",
      { headers: { Cookie: cookie } },
    );
    assert.equal(forkedHelper.status, 200);

    // Export forked multi-file widget as .zip and verify all nested files are included
    const exportRes = await app.request("/api/widgets/custom.pomodoro-fork/export", {
      headers: { Cookie: cookie },
    });
    assert.equal(exportRes.status, 200);
    const exportedNames = new Set(
      readZipEntries(Buffer.from(await exportRes.arrayBuffer())).map((e) => e.name),
    );
    assert.ok(exportedNames.has("widget.json"));
    assert.ok(exportedNames.has("index.js"));
    assert.ok(exportedNames.has("style.css"));
    assert.ok(exportedNames.has("lib/timerEngine.js"));
    assert.ok(exportedNames.has("assets/timer-badge.svg"));

    // Two simultaneous instances must have isolated KV stores, viewer read works, viewer write gets 401, >256KB gets 413
    const instARes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ widgetId: "custom.pomodoro-focus" }),
    });
    const instBRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ widgetId: "custom.pomodoro-focus" }),
    });
    const instA = ((await instARes.json()) as { instance: { id: string } }).instance;
    const instB = ((await instBRes.json()) as { instance: { id: string } }).instance;

    await app.request(`/api/widgets/instances/${instA.id}/kv/stats`, {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ value: { completedToday: 4 } }),
    });
    await app.request(`/api/widgets/instances/${instB.id}/kv/stats`, {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ value: { completedToday: 9 } }),
    });

    // Unauthenticated viewer can read public widget KV, cannot write
    const viewerReadA = await app.request(`/api/widgets/instances/${instA.id}/kv/stats`);
    assert.equal(viewerReadA.status, 200);
    assert.deepEqual(((await viewerReadA.json()) as { value: unknown }).value, {
      completedToday: 4,
    });

    const viewerReadB = await app.request(`/api/widgets/instances/${instB.id}/kv/stats`);
    assert.deepEqual(((await viewerReadB.json()) as { value: unknown }).value, {
      completedToday: 9,
    });

    const viewerWrite = await app.request(`/api/widgets/instances/${instA.id}/kv/stats`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: { completedToday: 999 } }),
    });
    assert.equal(viewerWrite.status, 401);

    // Oversized KV write (>256KB) must return 413 cleanly
    const hugeRes = await app.request(`/api/widgets/instances/${instA.id}/kv/huge`, {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ value: "x".repeat(300 * 1024) }),
    });
    assert.equal(hugeRes.status, 413);
  });

  it("tortures proxy pathPrefix, allowedQueryParams stripping, secret preservation across partial config updates, caching, SSRF, and adminOnly isolation (github-radar)", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(tmpDir), secretKey };
    const upstreamRequests: Array<{ url: string; auth: string | null }> = [];

    const mockFetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      upstreamRequests.push({ url, auth: headers.get("authorization") });

      if (url.includes("/releases")) {
        return new Response(
          JSON.stringify([
            {
              tag_name: "v1.9.0",
              name: '<script>alert("xss")</script> Release',
              html_url: "javascript:alert(1)",
              published_at: "2026-11-20T00:00:00Z",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          full_name: "honojs/hono",
          stargazers_count: 24500,
          forks_count: 810,
          open_issues_count: 42,
          description: "<img src=x onerror=alert(1)> Fast web framework",
          html_url: "https://github.com/honojs/hono",
          language: "TypeScript",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const app = new Hono<AppEnv>();
    app.use("/api/*", attachAuthContext(deps));
    app.route("/api/auth", createAuthRouter(deps));
    app.route("/api/board", createBoardRouter(deps));
    app.route("/api/widgets/instances", createProxyRouter(deps, { fetcher: mockFetcher }));
    app.route("/api/widgets", createWidgetsRouter(deps, { fetcher: mockFetcher }));

    const cookie = await onboard(app);

    // Install github-radar from examples as custom widget
    const zipBuf = createZipBuffer(
      collectExampleFiles(path.join(EXAMPLES_DIR, "github-radar"), "", "custom.github-radar"),
    );
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(zipBuf)], "github-radar.zip"));
    const installRes = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd,
    });
    assert.equal(installRes.status, 201);

    // Add instance with secret PAT
    const addRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        widgetId: "custom.github-radar",
        config: {
          baseUrl: "https://api.github.com",
          repo: "solidjs/solid",
          apiKey: "ghp_real_pat_token",
        },
      }),
    });
    assert.equal(addRes.status, 201);
    const { instance } = (await addRes.json()) as {
      instance: { id: string; config: Record<string, unknown> };
    };
    assert.equal(instance.config.apiKey, SECRET_MASK_SENTINEL);

    // Simulate sdk.setConfig({ repo: "honojs/hono" }) sending merged config with masked sentinel
    const patchRes = await app.request(`/api/board/instances/${instance.id}`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        config: {
          ...instance.config,
          repo: "honojs/hono",
        },
      }),
    });
    assert.equal(patchRes.status, 200);

    // Proxy call should inject the preserved encrypted PAT and strip disallowed query params
    const relRes = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/releases?__path=honojs/hono/releases&per_page=3&evil_param=dropme`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(relRes.status, 200);
    assert.equal(relRes.headers.get("x-blomboard-cache"), "MISS");
    assert.equal(upstreamRequests.length, 1);
    assert.equal(upstreamRequests[0]!.auth, "Bearer ghp_real_pat_token");
    assert.match(upstreamRequests[0]!.url, /per_page=3/);
    assert.doesNotMatch(upstreamRequests[0]!.url, /evil_param/);

    // Second identical call hits SQLite TTL cache without hitting upstream again
    const relCached = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/releases?__path=honojs/hono/releases&per_page=3`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(relCached.status, 200);
    assert.equal(relCached.headers.get("x-blomboard-cache"), "HIT");
    assert.equal(upstreamRequests.length, 1);

    // Explicit __refresh=1 bypasses the warm cache and refreshes from upstream
    const relForced = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/releases?__path=honojs/hono/releases&per_page=3&__refresh=1`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(relForced.status, 200);
    assert.equal(relForced.headers.get("x-blomboard-cache"), "MISS");
    assert.equal(upstreamRequests.length, 2);

    // Path traversal attack in __path must be blocked with 400
    const traversal = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/repo?__path=../../user/emails`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(traversal.status, 400);

    // Mark instance adminOnly -> unauthenticated proxy requests must be rejected with 404
    await app.request(`/api/board/instances/${instance.id}`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ adminOnly: true }),
    });
    const unauthProxy = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/repo?__path=honojs/hono`,
    );
    assert.equal(unauthProxy.status, 404);

    // SSRF attempt via cloud metadata baseUrl must be blocked with 400
    await app.request(`/api/board/instances/${instance.id}`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        config: {
          ...instance.config,
          baseUrl: "http://169.254.169.254",
        },
      }),
    });
    const ssrfRes = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/repo?__path=latest/meta-data`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(ssrfRes.status, 400);
  });

  it("tortures all HTTP methods (GET/POST/PUT/DELETE), all 3 secret auth modes, wrong-method 405, non-JSON upstream errors, and layout preset secret persistence (api-webhook-runner)", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(tmpDir), secretKey };
    const seenCalls: Array<{
      method: string;
      url: string;
      auth: string | null;
      apiKeyHeader: string | null;
      body: string;
    }> = [];

    const mockFetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      seenCalls.push({
        method: init?.method ?? "GET",
        url,
        auth: headers.get("authorization"),
        apiKeyHeader: headers.get("x-api-key"),
        body,
      });

      if (url.includes("/html-error")) {
        return new Response("<html><body>502 Bad Gateway</body></html>", {
          status: 502,
          headers: { "Content-Type": "text/html" },
        });
      }
      return new Response(JSON.stringify({ ok: true, method: init?.method ?? "GET" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const app = new Hono<AppEnv>();
    app.use("/api/*", attachAuthContext(deps));
    app.route("/api/auth", createAuthRouter(deps));
    app.route("/api/board", createBoardRouter(deps));
    app.route("/api/widgets/instances", createProxyRouter(deps, { fetcher: mockFetcher }));
    app.route("/api/widgets", createWidgetsRouter(deps, { fetcher: mockFetcher }));

    const cookie = await onboard(app);

    const zipBuf = createZipBuffer(
      collectExampleFiles(
        path.join(EXAMPLES_DIR, "api-webhook-runner"),
        "",
        "custom.api-webhook-runner",
      ),
    );
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(zipBuf)], "api-webhook-runner.zip"));
    const installRes = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd,
    });
    assert.equal(installRes.status, 201);

    const addRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        widgetId: "custom.api-webhook-runner",
        config: {
          baseUrl: "http://localhost:9000",
          apiKey: "homelab-secret-999",
        },
      }),
    });
    assert.equal(addRes.status, 201);
    const { instance } = (await addRes.json()) as { instance: { id: string } };

    // 1. GET with Bearer
    const r1 = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/get_bearer?__path=status`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(r1.status, 200);
    assert.equal(seenCalls[0]!.auth, "Bearer homelab-secret-999");

    // 2. GET with custom X-API-Key header
    const r2 = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/get_header?__path=status`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(r2.status, 200);
    assert.equal(seenCalls[1]!.apiKeyHeader, "homelab-secret-999");

    // 3. GET with query param ?api_key=
    const r3 = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/get_query?__path=status`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(r3.status, 200);
    assert.match(seenCalls[2]!.url, /api_key=homelab-secret-999/);

    // 4. POST JSON with X-API-Key
    const r4 = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/post_json?__path=webhooks/deploy`,
      {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restart" }),
      },
    );
    assert.equal(r4.status, 200);
    assert.equal(seenCalls[3]!.method, "POST");
    assert.equal(seenCalls[3]!.apiKeyHeader, "homelab-secret-999");
    assert.equal(seenCalls[3]!.body, JSON.stringify({ action: "restart" }));

    // 5. PUT JSON with Bearer
    const r5 = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/put_json?__path=items/42`,
      {
        method: "PUT",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      },
    );
    assert.equal(r5.status, 200);
    assert.equal(seenCalls[4]!.method, "PUT");
    assert.equal(seenCalls[4]!.auth, "Bearer homelab-secret-999");

    // 6. DELETE with empty body
    const r6 = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/delete_item?__path=items/42`,
      { method: "DELETE", headers: { Cookie: cookie } },
    );
    assert.equal(r6.status, 200);
    assert.equal(seenCalls[5]!.method, "DELETE");
    assert.equal(seenCalls[5]!.body, "");

    // 7. Wrong HTTP method rejected with 405
    const wrongMethod = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/get_bearer?__path=status`,
      { method: "POST", headers: { Cookie: cookie } },
    );
    assert.equal(wrongMethod.status, 405);

    // 8. Non-JSON HTML error page passed through safely with nosniff
    const htmlErr = await app.request(
      `/api/widgets/instances/${instance.id}/proxy/get_bearer?__path=html-error`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(htmlErr.status, 502);
    assert.equal(htmlErr.headers.get("x-content-type-options"), "nosniff");

    // 9. Save custom layout preset, wipe board, restore preset, verify encrypted secret still works!
    const presetRes = await app.request("/api/board/presets", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "With Custom Webhook" }),
    });
    assert.equal(presetRes.status, 201);
    const { preset } = (await presetRes.json()) as { preset: { id: string } };

    await app.request("/api/board/preset", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ preset: "blank" }),
    });

    const restoreRes = await app.request(`/api/board/presets/${preset.id}/apply`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(restoreRes.status, 200);
    const restored = (await restoreRes.json()) as {
      instances: Array<{ id: string; widgetId: string }>;
    };
    const restoredWebhook = restored.instances.find(
      (i) => i.widgetId === "custom.api-webhook-runner",
    );
    assert.ok(restoredWebhook);

    const postRestoreCall = await app.request(
      `/api/widgets/instances/${restoredWebhook.id}/proxy/get_header?__path=after-restore`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(postRestoreCall.status, 200);
    assert.equal(seenCalls[seenCalls.length - 1]!.apiKeyHeader, "homelab-secret-999");
  });

  it("tortures zero-JS declarative widget install, null JSON fields, malformed packages, and zip-bomb guard (hn-pulse)", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(tmpDir), secretKey };
    const app = createApp(deps);
    const cookie = await onboard(app);

    // 1. Install zero-JS declarative hn-pulse widget (contains ONLY widget.json)
    const hnZip = createZipBuffer(
      collectExampleFiles(path.join(EXAMPLES_DIR, "hn-pulse"), "", "custom.hn-pulse"),
    );
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(hnZip)], "hn-pulse.zip"));
    const installRes = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd,
    });
    assert.equal(installRes.status, 201);
    const { widget } = (await installRes.json()) as {
      widget: { id: string; manifest: { renderer: string } };
    };
    assert.equal(widget.id, "custom.hn-pulse");
    assert.equal(widget.manifest.renderer, "declarative");

    // Verify JSONPath extraction resilience on Ask HN item with url: null and missing points
    const mockHnPayload = {
      hits: [
        { title: "Ask HN: Self-hosted dashboards?", author: "pg", url: null, num_comments: 42 },
        {
          title: "<b>Show HN</b>: Blomboard",
          author: "blom",
          points: 128,
          url: "https://example.com",
        },
      ],
    };
    const hits = extractJsonPath(mockHnPayload, "hits") as unknown[];
    assert.equal(hits.length, 2);
    assert.equal(extractJsonPath(hits[0], "url"), null);
    assert.equal(formatExtractedValue(extractJsonPath(hits[0], "points")), "N/A");
    assert.equal(formatExtractedValue(extractJsonPath(hits[1], "points")), "128");

    // 2. Reject package missing widget.json
    const missingManifestZip = createZipBuffer([
      { name: "index.js", content: "export function mount() {}" },
    ]);
    const fdMissing = new FormData();
    fdMissing.append("file", new File([new Uint8Array(missingManifestZip)], "bad.zip"));
    const badRes1 = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fdMissing,
    });
    assert.equal(badRes1.status, 400);

    // 3. Reject module widget missing its declared entry file
    const missingEntryZip = createZipBuffer([
      {
        name: "widget.json",
        content: JSON.stringify({
          id: "custom.no-entry",
          name: "Missing Entry",
          version: "1.0.0",
          renderer: "module",
          entry: "missing.js",
          defaultSize: { w: 4, h: 2 },
        }),
      },
    ]);
    const fdNoEntry = new FormData();
    fdNoEntry.append("file", new File([new Uint8Array(missingEntryZip)], "no-entry.zip"));
    const badRes2 = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fdNoEntry,
    });
    assert.equal(badRes2.status, 400);

    // 4. Reject built-in ID overwrite via .zip upload
    const builtinOverwriteZip = createZipBuffer([
      {
        name: "widget.json",
        content: JSON.stringify({
          id: "core.clock",
          name: "Hijack Clock",
          version: "1.0.0",
          renderer: "module",
          entry: "index.js",
          defaultSize: { w: 4, h: 2 },
        }),
      },
      { name: "index.js", content: "export function mount() {}" },
    ]);
    const fdHijack = new FormData();
    fdHijack.append("file", new File([new Uint8Array(builtinOverwriteZip)], "hijack.zip"));
    const hijackRes = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fdHijack,
    });
    assert.equal(hijackRes.status, 400);

    // 5. Reject zip-bomb archive exceeding per-entry / total uncompressed limit
    const highlyCompressible = Buffer.alloc(100_000, 0x41);
    const bombZip = createZipBuffer([{ name: "huge.txt", content: highlyCompressible }]);
    assert.throws(
      () => readZipEntries(bombZip, { maxEntryBytes: 50_000 }),
      /exceeds per-file size limit/i,
    );
    assert.ok(existsSync(path.join(deps.config.widgetsDir, "custom.hn-pulse", "widget.json")));
  });

  it("enforces audio upload magic-byte security, Range serving, preset preservation, and automatic orphan cleanup", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(tmpDir), secretKey };
    const app = createApp(deps);
    const cookie = await onboard(app);

    // Valid minimal WAV header (RIFF + size + WAVE + fmt chunk)
    const wavBytes = Buffer.concat([
      Buffer.from("RIFF", "ascii"),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from("WAVEfmt ", "ascii"),
      Buffer.alloc(28, 0),
    ]);
    // Valid minimal OGG header
    const oggBytes = Buffer.concat([Buffer.from("OggS", "ascii"), Buffer.alloc(32, 1)]);

    // 1. Reject unauthenticated upload
    const unauthFd = new FormData();
    unauthFd.append("file", new File([new Uint8Array(wavBytes)], "chime.wav", { type: "audio/wav" }));
    const unauthRes = await app.request("/api/widgets/upload-audio", {
      method: "POST",
      body: unauthFd,
    });
    assert.equal(unauthRes.status, 401);

    // 2. Reject spoofed HTML/JS pretending to be audio/mpeg (.mp3)
    const spoofFd = new FormData();
    spoofFd.append(
      "file",
      new File([new TextEncoder().encode("<script>alert(1)</script>")], "evil.mp3", {
        type: "audio/mpeg",
      }),
    );
    const spoofRes = await app.request("/api/widgets/upload-audio", {
      method: "POST",
      headers: { Cookie: cookie },
      body: spoofFd,
    });
    assert.equal(spoofRes.status, 400);

    // 3. Reject oversized (> 2 MB) audio file
    const bigWav = Buffer.concat([wavBytes, Buffer.alloc(2 * 1024 * 1024 + 16, 0)]);
    const bigFd = new FormData();
    bigFd.append("file", new File([new Uint8Array(bigWav)], "huge.wav", { type: "audio/wav" }));
    const bigRes = await app.request("/api/widgets/upload-audio", {
      method: "POST",
      headers: { Cookie: cookie },
      body: bigFd,
    });
    assert.equal(bigRes.status, 400);

    // 4. Upload valid WAV -> verify content-addressed dedup + safe Range serving
    const fd1 = new FormData();
    fd1.append("file", new File([new Uint8Array(wavBytes)], "chime.wav", { type: "audio/wav" }));
    const up1 = await app.request("/api/widgets/upload-audio", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd1,
    });
    assert.equal(up1.status, 201);
    const saved1 = (await up1.json()) as { audioPath: string; filename: string };
    assert.match(saved1.audioPath, /^\/api\/uploads\/audio-[a-f0-9]{16}\.wav$/);

    const diskPath1 = path.join(deps.config.uploadsDir, saved1.filename);
    assert.ok(existsSync(diskPath1));

    // Serving with Range header returns 206 Partial Content + strict CSP & nosniff
    const rangeRes = await app.request(saved1.audioPath, {
      headers: { Cookie: cookie, Range: "bytes=0-11" },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get("content-type"), "audio/wav");
    assert.equal(rangeRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(rangeRes.headers.get("content-security-policy"), "default-src 'none'");
    assert.equal(rangeRes.headers.get("accept-ranges"), "bytes");
    assert.equal(rangeRes.headers.get("content-range"), `bytes 0-11/${wavBytes.length}`);

    // 5. Attach audio to Pomodoro instance & save a custom preset referencing it
    const instRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        widgetId: "util.pomodoro",
        config: { soundVolume: 75, customSound: saved1.audioPath },
      }),
    });
    assert.equal(instRes.status, 201);
    const { instance } = (await instRes.json()) as { instance: { id: string } };

    const presetRes = await app.request("/api/board/presets", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Focus Layout With Audio" }),
    });
    assert.equal(presetRes.status, 201);
    const { preset } = (await presetRes.json()) as { preset: { id: string } };

    // 6. Upload second sound (OGG), switch instance to OGG -> WAV must STAY on disk because preset still references it!
    const fd2 = new FormData();
    fd2.append("file", new File([new Uint8Array(oggBytes)], "bell.ogg", { type: "audio/ogg" }));
    const up2 = await app.request("/api/widgets/upload-audio", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd2,
    });
    assert.equal(up2.status, 201);
    const saved2 = (await up2.json()) as { audioPath: string; filename: string };
    const diskPath2 = path.join(deps.config.uploadsDir, saved2.filename);

    await app.request(`/api/board/instances/${instance.id}`, {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ config: { soundVolume: 50, customSound: saved2.audioPath } }),
    });
    assert.ok(existsSync(diskPath1), "WAV should remain while referenced by saved preset");
    assert.ok(existsSync(diskPath2), "OGG should remain while referenced by active instance");

    // 7. Delete the preset -> WAV is now unreferenced and MUST be auto-deleted, while OGG stays
    await app.request(`/api/board/presets/${preset.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(existsSync(diskPath1), false, "Orphaned WAV should be deleted after preset removal");
    assert.ok(existsSync(diskPath2), "Active OGG must remain on disk");

    // 8. Delete the widget instance -> OGG is now unreferenced and MUST be auto-deleted
    await app.request(`/api/board/instances/${instance.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(existsSync(diskPath2), false, "Orphaned OGG should be deleted after instance removal");

    // 9. Abandoned unsaved upload is immediately removed by /api/widgets/uploads/cleanup
    const draftFd = new FormData();
    draftFd.append("file", new File([new Uint8Array(wavBytes)], "draft.wav", { type: "audio/wav" }));
    const draftUp = await app.request("/api/widgets/upload-audio", {
      method: "POST",
      headers: { Cookie: cookie },
      body: draftFd,
    });
    const draftSaved = (await draftUp.json()) as { filename: string };
    assert.ok(existsSync(path.join(deps.config.uploadsDir, draftSaved.filename)));

    const cleanRes = await app.request("/api/widgets/uploads/cleanup", {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(cleanRes.status, 200);
    assert.equal(((await cleanRes.json()) as { deleted: number }).deleted, 1);
    assert.equal(existsSync(path.join(deps.config.uploadsDir, draftSaved.filename)), false);
  });
});
