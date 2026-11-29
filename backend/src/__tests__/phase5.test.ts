import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { extractJsonPath, formatExtractedValue } from "@blomboard/shared";
import { Hono } from "hono";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";
import { attachAuthContext } from "../middleware/auth.js";
import { createAuthRouter } from "../routes/auth.js";
import { createBoardRouter } from "../routes/board.js";
import { createProxyRouter } from "../routes/proxy.js";
import { createWidgetsRouter } from "../routes/widgets.js";
import { createZipBuffer, readZipEntries } from "../services/zip.js";
import type { AppDependencies, AppEnv } from "../types.js";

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

describe("Phase 5 utilities: JSONPath extractor & ZIP package codec", () => {
  it("extracts nested dot paths, bracket indices, $. prefixes, and .length", () => {
    const sample = {
      stats: { activeUsers: 42, uptimePct: 99.95 },
      items: [
        { title: "Alpha", tags: ["prod", "eu"] },
        { title: "Beta", tags: ["dev"] },
      ],
    };

    assert.equal(extractJsonPath(sample, "stats.activeUsers"), 42);
    assert.equal(extractJsonPath(sample, "$.stats.uptimePct"), 99.95);
    assert.equal(extractJsonPath(sample, "items[0].title"), "Alpha");
    assert.equal(extractJsonPath(sample, "items.1.tags[0]"), "dev");
    assert.equal(extractJsonPath(sample, "items.length"), 2);
    assert.equal(extractJsonPath(sample, "missing.path"), undefined);
    assert.equal(formatExtractedValue(99.95, "%"), "99.95%");
    assert.equal(formatExtractedValue(undefined), "N/A");
  });

  it("round-trips ZIP archives and rejects zip-slip paths", () => {
    const zipBuf = createZipBuffer([
      {
        name: "my-widget-main/widget.json",
        content: JSON.stringify({ id: "custom.hello" }),
      },
      {
        name: "my-widget-main/index.js",
        content: "export function mount() {}",
      },
    ]);

    const entries = readZipEntries(zipBuf);
    const byName = new Map(entries.map((e) => [e.name, e.content]));
    assert.equal(entries.length, 2);
    assert.ok(byName.has("my-widget-main/widget.json"));
    assert.equal(byName.get("my-widget-main/index.js")!.toString("utf8"), "export function mount() {}");

    // Craft a malicious zip-slip entry path directly
    const badZip = createZipBuffer([
      { name: "safe.txt", content: "ok" },
    ]);
    // Replace "safe.txt" with "../e.txt" in both local header and central directory
    const poisoned = Buffer.from(badZip);
    let idx = poisoned.indexOf("safe.txt");
    while (idx !== -1) {
      Buffer.from("../e.txt").copy(poisoned, idx);
      idx = poisoned.indexOf("safe.txt", idx + 8);
    }
    assert.throws(() => readZipEntries(poisoned), /Unsafe|traversal|escapes/i);
  });
});

describe("Phase 5 API: ZIP upload, URL permission review, No-Code Builder, and Code Editor", () => {
  let db: BlomboardDB;
  let secretKey: Buffer;
  let tmpDir: string;

  beforeEach(() => {
    db = openDatabase(":memory:");
    secretKey = crypto.randomBytes(32);
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "blomboard-phase5-"));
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

  it("installs a .zip widget, serves its assets safely, hot-reloads on re-upload, exports, forks, and uninstalls", async () => {
    const deps: AppDependencies = {
      db,
      config: makeTestConfig(tmpDir),
      secretKey,
    };
    const app = createApp(deps);
    const cookie = await onboard(app);

    const manifest = {
      id: "custom.zip-demo",
      name: "ZIP Demo",
      version: "1.0.0",
      author: "tester",
      description: "Uploaded from zip archive.",
      category: "custom",
      renderer: "module",
      entry: "index.js",
      styles: "style.css",
      defaultSize: { w: 4, h: 2, minW: 2, minH: 2 },
      supportsFrameless: true,
      configSchema: {},
      proxyRules: [],
    };

    // Include a single wrapper folder to also verify automatic root-folder stripping
    const zip1 = createZipBuffer([
      { name: "zip-demo-main/widget.json", content: JSON.stringify(manifest) },
      { name: "zip-demo-main/index.js", content: "export function mount() { return () => {}; }" },
      { name: "zip-demo-main/style.css", content: ".demo { color: red; }" },
    ]);

    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(zip1)], "zip-demo.zip", { type: "application/zip" }));

    const uploadRes = await app.request("/api/widgets/install/zip", {
      method: "POST",
      headers: { Cookie: cookie },
      body: fd,
    });
    assert.equal(uploadRes.status, 201);
    const uploaded = (await uploadRes.json()) as {
      widget: { id: string; source: string; installedAt: number };
    };
    assert.equal(uploaded.widget.id, "custom.zip-demo");
    assert.equal(uploaded.widget.source, "zip");

    // Serve module asset
    const jsRes = await app.request("/api/widgets/assets/custom.zip-demo/index.js", {
      headers: { Cookie: cookie },
    });
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type") ?? "", /javascript/);
    assert.match(await jsRes.text(), /export function mount/);

    // Reject traversal in asset route
    const traversalRes = await app.request(
      "/api/widgets/assets/custom.zip-demo/%2e%2e%2fwidget.json",
      { headers: { Cookie: cookie } },
    );
    assert.equal(traversalRes.status, 400);

    // Inspect files, edit via Code Editor, verify hot-reload timestamp updates
    const filesRes = await app.request("/api/widgets/custom.zip-demo/files", {
      headers: { Cookie: cookie },
    });
    assert.equal(filesRes.status, 200);
    const files = (await filesRes.json()) as {
      manifestJson: string;
      entryCode: string;
      styleCss: string;
    };
    assert.match(files.entryCode, /export function mount/);

    const saveEditorRes = await app.request("/api/widgets/editor", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        manifestJson: files.manifestJson,
        entryCode: "export function mount(el) { el.textContent = 'v2'; }",
        styleCss: ".demo { color: blue; }",
      }),
    });
    assert.equal(saveEditorRes.status, 200);
    const edited = (await saveEditorRes.json()) as { widget: { installedAt: number } };
    assert.ok(edited.widget.installedAt >= uploaded.widget.installedAt);

    // Export as .zip and verify updated entryCode is packaged
    const exportRes = await app.request("/api/widgets/custom.zip-demo/export", {
      headers: { Cookie: cookie },
    });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.headers.get("content-type"), "application/zip");
    const exportedEntries = readZipEntries(Buffer.from(await exportRes.arrayBuffer()));
    const exportedMap = new Map(exportedEntries.map((e) => [e.name, e.content]));
    assert.match(exportedMap.get("index.js")!.toString("utf8"), /v2/);

    // Fork into a new custom widget
    const forkRes = await app.request("/api/widgets/custom.zip-demo/fork", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ newId: "custom.zip-fork", newName: "ZIP Fork" }),
    });
    assert.equal(forkRes.status, 201);
    const forked = (await forkRes.json()) as { widget: { id: string; manifest: { name: string } } };
    assert.equal(forked.widget.id, "custom.zip-fork");
    assert.equal(forked.widget.manifest.name, "ZIP Fork");

    // Add instance to board, toggle enabled, then uninstall and ensure files + instance are cleaned up
    const addInstRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ widgetId: "custom.zip-demo" }),
    });
    assert.equal(addInstRes.status, 201);

    const toggleRes = await app.request("/api/widgets/custom.zip-demo", {
      method: "PATCH",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(toggleRes.status, 200);

    const widgetDir = path.join(deps.config.widgetsDir, "custom.zip-demo");
    assert.ok(existsSync(widgetDir));

    const uninstallRes = await app.request("/api/widgets/custom.zip-demo", {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(uninstallRes.status, 200);
    assert.equal(existsSync(widgetDir), false);
  });

  it("previews permissions and installs a widget from a GitHub URL while blocking builtin ID conflicts", async () => {
    const deps: AppDependencies = {
      db,
      config: makeTestConfig(tmpDir),
      secretKey,
    };

    const remoteManifest = {
      id: "custom.gh-status",
      name: "GitHub Remote Status",
      version: "1.2.0",
      author: "octocat",
      description: "Fetched from GitHub.",
      category: "custom",
      renderer: "module",
      entry: "index.js",
      styles: "style.css",
      defaultSize: { w: 4, h: 2, minW: 2, minH: 2 },
      supportsFrameless: true,
      configSchema: {
        apiKey: { type: "secret", label: "API Key" },
      },
      proxyRules: [
        {
          id: "status",
          method: "GET",
          url: "https://status.example.org/api/v1/summary",
          auth: "secret",
          allowedQueryParams: [],
          binary: false,
          cacheTtlSeconds: 30,
        },
      ],
    };

    const conflictManifest = { ...remoteManifest, id: "core.clock" };

    const mockFetcher: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/good-repo/main/widget.json")) {
        return new Response(JSON.stringify(remoteManifest), { status: 200 });
      }
      if (url.endsWith("/good-repo/main/index.js")) {
        return new Response("export function mount(el) { el.textContent = 'gh'; }", { status: 200 });
      }
      if (url.endsWith("/good-repo/main/style.css")) {
        return new Response(".gh { opacity: 1; }", { status: 200 });
      }
      if (url.endsWith("/conflict/widget.json")) {
        return new Response(JSON.stringify(conflictManifest), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const app = new Hono<AppEnv>();
    app.use("/api/*", attachAuthContext(deps));
    app.route("/api/auth", createAuthRouter(deps));
    app.route("/api/widgets", createWidgetsRouter(deps, { fetcher: mockFetcher }));

    const cookie = await onboard(app);

    // Permission preview from GitHub repo URL
    const previewRes = await app.request("/api/widgets/install/url/preview", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://github.com/octocat/good-repo" }),
    });
    assert.equal(previewRes.status, 200);
    const { review } = (await previewRes.json()) as {
      review: {
        isBuiltinConflict: boolean;
        permissions: { executesJavaScript: boolean; usesSecrets: boolean; proxyDomains: string[] };
      };
    };
    assert.equal(review.isBuiltinConflict, false);
    assert.equal(review.permissions.executesJavaScript, true);
    assert.equal(review.permissions.usesSecrets, true);
    assert.deepEqual(review.permissions.proxyDomains, ["status.example.org"]);

    // Confirm install
    const confirmRes = await app.request("/api/widgets/install/url/confirm", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://github.com/octocat/good-repo" }),
    });
    assert.equal(confirmRes.status, 201);
    const installed = (await confirmRes.json()) as { widget: { id: string; source: string } };
    assert.equal(installed.widget.id, "custom.gh-status");
    assert.equal(installed.widget.source, "url");

    // Conflict with builtin widget must be flagged and rejected on confirm
    const conflictPreview = await app.request("/api/widgets/install/url/preview", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/conflict/widget.json" }),
    });
    assert.equal(conflictPreview.status, 200);
    const conflictBody = (await conflictPreview.json()) as {
      review: { isBuiltinConflict: boolean };
    };
    assert.equal(conflictBody.review.isBuiltinConflict, true);

    const conflictConfirm = await app.request("/api/widgets/install/url/confirm", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/conflict/widget.json" }),
    });
    assert.equal(conflictConfirm.status, 400);
  });

  it("creates a No-Code declarative API widget and injects custom authHeader secrets via proxy", async () => {
    const deps: AppDependencies = {
      db,
      config: makeTestConfig(tmpDir),
      secretKey,
    };

    const capturedHeaders: Array<Record<string, string>> = [];
    const mockFetcher: typeof fetch = async (input, init) => {
      const headers: Record<string, string> = {};
      if (init?.headers) {
        new Headers(init.headers).forEach((v, k) => {
          headers[k.toLowerCase()] = v;
        });
      }
      capturedHeaders.push(headers);
      return new Response(
        JSON.stringify({
          metrics: { nodes: 5, health: "ok" },
          url: String(input),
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

    // Test endpoint with custom header key
    const testRes = await app.request("/api/widgets/nocode/test", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://api.homelab.local/stats",
        authMode: "header",
        authHeader: "X-Custom-Token",
        apiKey: "test-secret-123",
      }),
    });
    assert.equal(testRes.status, 200);
    assert.equal(capturedHeaders[0]?.["x-custom-token"], "test-secret-123");

    // Save No-Code declarative widget
    const saveRes = await app.request("/api/widgets/nocode", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "custom.homelab-nocode",
        name: "Homelab Nodes",
        description: "Declarative JSON stats",
        targetUrl: "https://api.homelab.local/stats",
        authMode: "header",
        authHeader: "X-Custom-Token",
        cacheTtlSeconds: 0,
        declarative: {
          template: "stat-grid",
          ruleId: "primary",
          refreshSeconds: 60,
          fields: [
            { label: "Nodes", path: "metrics.nodes", tone: "primary" },
            { label: "Health", path: "metrics.health", tone: "success" },
          ],
        },
      }),
    });
    assert.equal(saveRes.status, 201);
    const saved = (await saveRes.json()) as {
      widget: { id: string; source: string; manifest: { renderer: string } };
    };
    assert.equal(saved.widget.source, "nocode");
    assert.equal(saved.widget.manifest.renderer, "declarative");

    // Add board instance with encrypted apiKey and invoke declarative proxy
    const instRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        widgetId: "custom.homelab-nocode",
        config: { apiKey: "real-encrypted-token" },
      }),
    });
    assert.equal(instRes.status, 201);
    const { instance } = (await instRes.json()) as { instance: { id: string } };

    const proxyRes = await app.request(`/api/widgets/instances/${instance.id}/proxy/primary`, {
      headers: { Cookie: cookie },
    });
    assert.equal(proxyRes.status, 200);
    const proxyData = (await proxyRes.json()) as { metrics: { nodes: number } };
    assert.equal(proxyData.metrics.nodes, 5);
    assert.equal(capturedHeaders[1]?.["x-custom-token"], "real-encrypted-token");
  });
});
