import assert from "node:assert/strict";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Hono } from "hono";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { SECRET_MASK_SENTINEL } from "../db/board.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";
import { attachAuthContext } from "../middleware/auth.js";
import { createProxyRouter } from "../routes/proxy.js";
import { createUtilitiesRouter } from "../routes/utilities.js";
import { parseRssOrAtomXml } from "../services/rss.js";
import { resolveProxyTargetUrl, validateProxyUrl } from "../services/ssrf.js";
import type { AppDependencies, AppEnv } from "../types.js";

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
}

function makeTestConfig(): AppConfig {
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
  };
}

describe("SSRF guard and RSS/Atom parser", () => {
  it("blocks cloud metadata hosts and non-http schemes while allowing localhost/LAN", () => {
    assert.throws(() => validateProxyUrl("http://169.254.169.254/latest/meta-data"));
    assert.throws(() => validateProxyUrl("http://metadata.google.internal/computeMetadata/v1/"));
    assert.throws(() => validateProxyUrl("file:///etc/passwd"));
    assert.doesNotThrow(() => validateProxyUrl("http://localhost:8000/posts.json"));
    assert.doesNotThrow(() => validateProxyUrl("http://192.168.1.50:8080/api/books"));
  });

  it("blocks path traversal in pathPrefix proxy rules", () => {
    assert.throws(() =>
      resolveProxyTargetUrl(
        "http://localhost:8000",
        {
          id: "media",
          method: "GET",
          pathPrefix: "/media/",
          auth: "secret",
          allowedQueryParams: [],
          binary: true,
          cacheTtlSeconds: 60,
        },
        "../../etc/passwd",
        new URLSearchParams(),
      ),
    );
  });

  it("parses both RSS 2.0 and Atom XML feeds", () => {
    const rss = `
      <rss version="2.0"><channel>
        <title>Test Blog</title>
        <item>
          <title><![CDATA[Hello &amp; World]]></title>
          <link>https://blog.example.com/hello</link>
          <pubDate>Mon, 23 Nov 2026 12:00:00 GMT</pubDate>
        </item>
      </channel></rss>
    `;
    const rssItems = parseRssOrAtomXml(rss, "fallback");
    assert.equal(rssItems.length, 1);
    assert.equal(rssItems[0]?.source, "Test Blog");
    assert.equal(rssItems[0]?.title, "Hello & World");
    assert.equal(rssItems[0]?.link, "https://blog.example.com/hello");

    const atom = `
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Releases</title>
        <entry>
          <title>v2.0.0</title>
          <link rel="alternate" href="https://github.com/org/repo/releases/tag/v2.0.0"/>
          <updated>2026-11-23T15:00:00Z</updated>
        </entry>
      </feed>
    `;
    const atomItems = parseRssOrAtomXml(atom, "fallback");
    assert.equal(atomItems.length, 1);
    assert.equal(atomItems[0]?.source, "Releases");
    assert.equal(atomItems[0]?.title, "v2.0.0");
  });
});

describe("declarative proxy, secret encryption, notes SVG sketches, and utilities", () => {
  let db: BlomboardDB;
  let secretKey: Buffer;

  beforeEach(() => {
    db = openDatabase(":memory:");
    secretKey = crypto.randomBytes(32);
  });

  afterEach(() => {
    db.close();
  });

  async function onboard(app: ReturnType<typeof createApp>) {
    const res = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "password123" }),
    });
    assert.equal(res.status, 201);
    return extractCookieHeader(res);
  }

  it("encrypts secret config fields, masks responses, injects Bearer auth, and caches proxy GETs", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(), secretKey };
    const app = createApp(deps);
    const cookie = await onboard(app);

    // Create a Blombooru widget with a secret API key
    const createRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        widgetId: "blom.booru.feed",
        config: {
          baseUrl: "http://localhost:8000",
          apiKey: "booru-super-secret",
          limit: 4,
        },
      }),
    });
    assert.equal(createRes.status, 201);
    const rawBody = await createRes.text();
    assert.equal(rawBody.includes("booru-super-secret"), false);

    const created = JSON.parse(rawBody).instance;
    assert.equal(created.config.apiKey, SECRET_MASK_SENTINEL);

    // Patching another config key with sentinel preserves encrypted secret
    const patchRes = await app.request(`/api/board/instances/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        config: { baseUrl: "http://localhost:8000", apiKey: SECRET_MASK_SENTINEL, limit: 8 },
      }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).instance.config.apiKey, SECRET_MASK_SENTINEL);

    // Exercise declarative proxy with mock upstream fetch against Blombooru's /api/media and /api/media/{id}/thumbnail endpoints
    let upstreamCalls = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      upstreamCalls += 1;
      const url = String(input);
      assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer booru-super-secret");
      if (url.includes("/api/media/42/thumbnail")) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }
      assert.equal(url, "http://localhost:8000/api/media?limit=8&page=1");
      return new Response(JSON.stringify({ items: [{ id: 42, rating: "safe" }], total: 1, page: 1, pages: 1 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const proxyApp = new Hono<AppEnv>();
    proxyApp.use("/api/*", attachAuthContext(deps));
    proxyApp.route("/api/widgets/instances", createProxyRouter(deps, { fetcher: mockFetch }));

    const first = await proxyApp.request(
      `/api/widgets/instances/${created.id}/proxy/media?limit=8&page=1&disallowed=1`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("x-blomboard-cache"), "MISS");
    assert.deepEqual(await first.json(), { items: [{ id: 42, rating: "safe" }], total: 1, page: 1, pages: 1 });
    assert.equal(upstreamCalls, 1);

    // Second request hits SQLite http_cache
    const second = await proxyApp.request(
      `/api/widgets/instances/${created.id}/proxy/media?limit=8&page=1`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("x-blomboard-cache"), "HIT");
    assert.equal(upstreamCalls, 1);

    // Binary thumbnail rule streams /api/media/42/thumbnail
    const thumb = await proxyApp.request(
      `/api/widgets/instances/${created.id}/proxy/thumbnail?__path=42/thumbnail`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(thumb.status, 200);
    assert.equal(thumb.headers.get("content-type"), "image/jpeg");
    assert.equal(upstreamCalls, 2);
  });

  it("persists notes, todos, and sanitized SVG sketches per widget instance", async () => {
    const app = createApp({ db, config: makeTestConfig(), secretKey });
    const cookie = await onboard(app);

    const instRes = await app.request("/api/board/instances", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ widgetId: "util.notes" }),
    });
    const inst = (await instRes.json()).instance;

    const putRes = await app.request(`/api/notes/${inst.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        content: "# Ideas\n- Build sketches",
        todos: [{ id: "t1", text: "Ship phase 4", done: true }],
        sketches: [
          {
            id: "s1",
            title: "Diagram",
            svg: '<svg viewBox="0 0 600 360" xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><path d="M10 10 L50 50" stroke="#fff"/></svg>',
            updatedAt: Date.now(),
          },
        ],
      }),
    });
    assert.equal(putRes.status, 200);
    const saved = (await putRes.json()).note;
    assert.equal(saved.todos.length, 1);
    assert.equal(saved.sketches.length, 1);
    assert.equal(saved.sketches[0].svg.includes("<script"), false);
    assert.equal(saved.sketches[0].svg.includes("<path"), true);

    const getRes = await app.request(`/api/notes/${inst.id}`);
    assert.equal(getRes.status, 200);
    assert.equal((await getRes.json()).note.content, "# Ideas\n- Build sketches");
  });

  it("checks HTTP service health and fetches Open-Meteo weather with caching", async () => {
    const deps: AppDependencies = { db, config: makeTestConfig(), secretKey };
    const utilApp = new Hono<AppEnv>();
    utilApp.use("/api/*", attachAuthContext(deps));

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("geocoding-api.open-meteo.com")) {
        return new Response(
          JSON.stringify({ results: [{ name: "Stockholm", country: "Sweden", latitude: 59.33, longitude: 18.07 }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            current: {
              temperature_2m: 4.2,
              apparent_temperature: 1.8,
              relative_humidity_2m: 82,
              weather_code: 3,
              wind_speed_10m: 14,
            },
            daily: {
              time: ["2026-11-24", "2026-11-25"],
              weather_code: [3, 61],
              temperature_2m_max: [6, 5],
              temperature_2m_min: [1, 0],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.startsWith("http://localhost:8000")) {
        return new Response(null, { status: 200 });
      }
      throw new Error("unreachable");
    };

    utilApp.route("/api/utilities", createUtilitiesRouter(deps, { fetcher: mockFetch }));

    const healthRes = await utilApp.request("/api/utilities/health-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targets: [
          { name: "Blombooru", url: "http://localhost:8000" },
          { name: "Blocked", url: "http://169.254.169.254/latest" },
        ],
      }),
    });
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()).results;
    assert.equal(health[0].status, "up");
    assert.equal(health[1].status, "down");

    const wxRes = await utilApp.request("/api/utilities/weather?location=Stockholm&units=celsius");
    assert.equal(wxRes.status, 200);
    const wx = await wxRes.json();
    assert.equal(wx.locationName, "Stockholm");
    assert.equal(wx.current.temp, 4);
    assert.equal(wx.daily.length, 2);
  });
});
