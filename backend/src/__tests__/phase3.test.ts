import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  computeCurrencyConversion,
  detectDirectUrl,
  evaluateMathExpression,
  evaluateUnitConversion,
  exportNetscapeBookmarksHtml,
  parseBangQuery,
  parseCurrencyQuery,
  parseNetscapeBookmarksHtml,
} from "@blomboard/shared";
import { createApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { type BlomboardDB, openDatabase } from "../db/connection.js";
import {
  clearAutocompleteCache,
  fetchAutocompleteSuggestions,
  updateAutocompleteConfig,
} from "../services/autocomplete.js";
import { getCurrencyRates, parseRatesResponse, updateCurrencyProviderConfig } from "../services/currency.js";
import { cleanupOrphanUploads, sanitizeSvg, saveIconBuffer } from "../services/favicon.js";

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "Expected Set-Cookie header");
  return raw.split(";")[0];
}

describe("omnibox math, unit, currency, URL, and bang utilities", () => {
  it("evaluates safe math expressions without eval", () => {
    assert.equal(evaluateMathExpression("(10 + 5) * 2")?.value, 30);
    assert.equal(evaluateMathExpression("2^10")?.value, 1024);
    assert.equal(evaluateMathExpression("15% of 240")?.value, 36);
    assert.equal(evaluateMathExpression("200 + 15%")?.value, 230);
    assert.equal(evaluateMathExpression("sqrt(144)")?.value, 12);
    assert.equal(evaluateMathExpression("2026"), null);
    assert.equal(evaluateMathExpression("process.exit(1)"), null);
  });

  it("converts offline units accurately", () => {
    const kmToMi = evaluateUnitConversion("10 km to mi");
    assert.ok(kmToMi && Math.abs(kmToMi.value - 6.21371) < 0.01);

    const fToC = evaluateUnitConversion("77 f in c");
    assert.ok(fToC && Math.abs(fToC.value - 25) < 0.001);

    const gbToMb = evaluateUnitConversion("2.5 gb to mb");
    assert.ok(gbToMb && Math.abs(gbToMb.value - 2500) < 0.01);

    assert.equal(evaluateUnitConversion("10 km to kg"), null);
  });

  it("parses and computes currency conversions", () => {
    const q1 = parseCurrencyQuery("100 usd to eur");
    assert.deepEqual(q1, { amount: 100, from: "USD", to: "EUR" });

    const q2 = parseCurrencyQuery("€50 in sek");
    assert.deepEqual(q2, { amount: 50, from: "EUR", to: "SEK" });

    const res = computeCurrencyConversion(q2!, "USD", { EUR: 0.9, SEK: 10.8 });
    assert.ok(res && Math.abs(res.value - 600) < 0.01);
  });

  it("detects direct URLs, domains, localhost, and IP addresses", () => {
    assert.equal(detectDirectUrl("https://example.com/a"), "https://example.com/a");
    assert.equal(detectDirectUrl("github.com/solidjs"), "https://github.com/solidjs");
    assert.equal(detectDirectUrl("localhost:4300"), "http://localhost:4300");
    assert.equal(detectDirectUrl("192.168.1.10:8000"), "http://192.168.1.10:8000");
    assert.equal(detectDirectUrl("hello world"), null);
    assert.equal(detectDirectUrl("999.999.1.1"), null);
  });

  it("parses !bang queries", () => {
    const engines = [
      { id: "gh", name: "GitHub", urlTemplate: "https://github.com/search?q=%s", bang: "gh", isDefault: false, sortOrder: 0 },
    ];
    const parsed = parseBangQuery("!gh solidjs 2", engines);
    assert.equal(parsed?.engine.id, "gh");
    assert.equal(parsed?.query, "solidjs 2");
    assert.equal(parseBangQuery("!unknown test", engines), null);
  });
});

describe("SVG sanitizer, Netscape HTML parser, and CurrencyService", () => {
  it("sanitizes unsafe SVG scripts and handlers", () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><a href="javascript:alert(2)"><rect width="10" height="10" onclick="boom()"/></a></svg>`;
    const clean = sanitizeSvg(dirty);
    assert.ok(clean);
    assert.equal(clean.includes("<script"), false);
    assert.equal(clean.includes("onload"), false);
    assert.equal(clean.includes("onclick"), false);
    assert.equal(clean.includes("javascript:"), false);
    assert.equal(clean.includes("<rect"), true);
  });

  it("imports and exports Netscape Bookmark HTML", () => {
    const sample = `
      <!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3>Bookmarks Bar</H3>
        <DL><p>
          <DT><H3>Dev</H3>
          <DL><p>
            <DT><A HREF="https://github.com">GitHub &amp; Code</A>
          </DL><p>
          <DT><A HREF="javascript:void(0)">Ignore Me</A>
        </DL><p>
      </DL><p>
    `;
    const parsed = parseNetscapeBookmarksHtml(sample);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]?.name, "GitHub & Code");
    assert.equal(parsed[0]?.categoryName, "Dev");

    const exported = exportNetscapeBookmarksHtml(
      [
        {
          id: "1",
          name: "GitHub & Code",
          url: "https://github.com",
          iconPath: null,
          isFavorite: true,
          sortOrder: 0,
          categoryIds: ["c1"],
          createdAt: Date.now(),
        },
      ],
      [{ id: "c1", name: "Dev", sortOrder: 0, isHidden: false }],
    );
    assert.ok(exported.includes("NETSCAPE-Bookmark-file-1"));
    assert.ok(exported.includes("GitHub &amp; Code"));
  });

  it("supports custom currency JSON dot-paths, SQLite caching, and stale fallback", async () => {
    const db = openDatabase(":memory:");
    const key = crypto.randomBytes(32);
    try {
      const parsed = parseRatesResponse(
        { meta: { currency: "EUR" }, data: { quotes: { USD: 1.1, SEK: 11.4 } } },
        "meta.currency",
        "data.quotes",
      );
      assert.equal(parsed.base, "EUR");
      assert.equal(parsed.rates.USD, 1.1);

      updateCurrencyProviderConfig(db.sqlite, key, {
        mode: "custom",
        customUrl: "https://rates.example.test/latest",
        baseField: "base",
        ratesPath: "data.rates",
        apiKeyHeader: "X-API-Key",
        apiKey: "secret-key",
        ttlHours: 6,
      });

      let calls = 0;
      const mockFetcher: typeof fetch = async (_url, init) => {
        calls += 1;
        assert.equal((init?.headers as Record<string, string>)["X-API-Key"], "secret-key");
        return new Response(JSON.stringify({ base: "USD", data: { rates: { EUR: 0.92, SEK: 10.5 } } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      };

      const first = await getCurrencyRates(db.sqlite, key, { fetcher: mockFetcher });
      assert.equal(first.stale, false);
      assert.equal(first.rates.SEK, 10.5);
      assert.equal(calls, 1);

      // Second call hits SQLite cache without calling upstream
      const second = await getCurrencyRates(db.sqlite, key, { fetcher: mockFetcher });
      assert.equal(second.stale, false);
      assert.equal(calls, 1);

      // Force refresh when upstream fails -> gracefully serves stale cached rates
      const failingFetcher: typeof fetch = async () => {
        throw new Error("offline");
      };
      const stale = await getCurrencyRates(db.sqlite, key, {
        forceRefresh: true,
        fetcher: failingFetcher,
      });
      assert.equal(stale.stale, true);
      assert.equal(stale.rates.SEK, 10.5);
    } finally {
      db.close();
    }
  });
});

describe("bookmarks, uploads, orphan cleanup, and search engines API", () => {
  let db: BlomboardDB;
  let tmpUploads: string;

  beforeEach(() => {
    db = openDatabase(":memory:");
    tmpUploads = mkdtempSync(path.join(os.tmpdir(), "blomboard-uploads-"));
  });

  afterEach(() => {
    db.close();
    rmSync(tmpUploads, { recursive: true, force: true });
  });

  function makeApp() {
    const config: AppConfig = {
      host: "127.0.0.1",
      port: 7850,
      dataDir: tmpUploads,
      dbPath: ":memory:",
      uploadsDir: tmpUploads,
      widgetsDir: tmpUploads,
      frontendDistDir: "/tmp/blomboard-nonexistent-dist",
      secretKeyEnv: undefined,
      cookieSecure: false,
      demoMode: false,
      corsOrigins: ["http://localhost:5173"],
    };
    return createApp({ db, config, secretKey: crypto.randomBytes(32) });
  }

  async function onboard(app: ReturnType<typeof createApp>) {
    const res = await app.request("/api/auth/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "password123" }),
    });
    assert.equal(res.status, 201);
    return extractCookieHeader(res);
  }

  it("manages categories, bookmarks, SVG upload serving, orphan cleanup, and HTML export/import", async () => {
    const app = makeApp();
    const cookie = await onboard(app);

    // Create category
    const catRes = await app.request("/api/bookmarks/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "Self-Hosted" }),
    });
    assert.equal(catRes.status, 201);
    const cat = (await catRes.json()).category;

    // Upload sanitized SVG icon
    const iconPath = saveIconBuffer(
      tmpUploads,
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script><circle r="5"/></svg>'),
      "image/svg+xml",
      "logo.svg",
    );
    const uploadedFilename = path.basename(iconPath);

    // Verify serving /api/uploads/:filename with safe CSP
    const serveRes = await app.request(iconPath);
    assert.equal(serveRes.status, 200);
    assert.equal(serveRes.headers.get("content-type"), "image/svg+xml");
    assert.ok(serveRes.headers.get("content-security-policy")?.includes("default-src 'none'"));

    // Create bookmark referencing uploaded icon
    const bmRes = await app.request("/api/bookmarks", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name: "Blombooru",
        url: "http://localhost:8000",
        iconPath,
        isFavorite: true,
        categoryIds: [cat.id],
      }),
    });
    assert.equal(bmRes.status, 201);
    const bm = (await bmRes.json()).bookmark;
    assert.equal(bm.isFavorite, true);
    assert.deepEqual(bm.categoryIds, [cat.id]);

    // Export HTML
    const exportRes = await app.request("/api/bookmarks/export");
    assert.equal(exportRes.status, 200);
    const exportedHtml = await exportRes.text();
    assert.ok(exportedHtml.includes("Blombooru"));

    // Delete bookmark -> orphan upload is automatically cleaned up
    assert.equal(existsSync(path.join(tmpUploads, uploadedFilename)), true);
    const delRes = await app.request(`/api/bookmarks/${bm.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    assert.equal(delRes.status, 200);
    assert.equal(existsSync(path.join(tmpUploads, uploadedFilename)), false);

    // Import exported HTML back
    const importRes = await app.request("/api/bookmarks/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ html: exportedHtml }),
    });
    assert.equal(importRes.status, 200);
    const imported = await importRes.json();
    assert.equal(imported.importedBookmarks, 1);

    // Ensure cleanupOrphanUploads runs safely when empty
    assert.equal(cleanupOrphanUploads(db.sqlite, tmpUploads), 0);
  });

  it("seeds default search engines and supports CRUD, bangs, and reordering", async () => {
    const app = makeApp();
    const cookie = await onboard(app);

    const listRes = await app.request("/api/search/engines");
    assert.equal(listRes.status, 200);
    const initial = (await listRes.json()).engines;
    assert.ok(initial.length >= 5);
    assert.equal(initial.some((e: { bang: string }) => e.bang === "gh"), true);

    const createRes = await app.request("/api/search/engines", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name: "Blombooru",
        urlTemplate: "http://localhost:8000/posts?tags=%s",
        bang: "!bb",
        isDefault: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).engine;
    assert.equal(created.bang, "bb");
    assert.equal(created.isDefault, true);

    // Duplicate bang rejected
    const dupRes = await app.request("/api/search/engines", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name: "Duplicate",
        urlTemplate: "https://example.com/?q=%s",
        bang: "bb",
      }),
    });
    assert.equal(dupRes.status, 409);
  });

  it("supports configurable search autocomplete providers, encrypted API keys, and custom JSON paths", async () => {
    clearAutocompleteCache();
    const secretKey = crypto.randomBytes(32);

    // Disabled by default -> zero upstream calls
    let calls = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      calls += 1;
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (url.startsWith("https://duckduckgo.com/ac/")) {
        return new Response(JSON.stringify(["solid", ["solidjs", "solidarity", "solidjs router"]]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("https://api.search.brave.com/")) {
        assert.equal(headers["X-Subscription-Token"], "brave-secret-token");
        return new Response(
          JSON.stringify({ results: [{ query: "brave search" }, { query: "brave browser" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.startsWith("http://localhost:9090/suggest")) {
        assert.equal(headers["X-Custom-Key"], "my-custom-key");
        return new Response(
          JSON.stringify({ data: { items: [{ label: "custom one" }, { label: "custom two" }] } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const disabledRes = await fetchAutocompleteSuggestions(db.sqlite, secretKey, "solid", {
      fetcher: mockFetch,
    });
    assert.equal(disabledRes.enabled, false);
    assert.deepEqual(disabledRes.suggestions, []);
    assert.equal(calls, 0);

    // Enable DuckDuckGo
    updateAutocompleteConfig(db.sqlite, secretKey, {
      enabled: true,
      provider: "duckduckgo",
      maxSuggestions: 2,
    });
    const ddgRes = await fetchAutocompleteSuggestions(db.sqlite, secretKey, "solid", {
      fetcher: mockFetch,
    });
    assert.equal(ddgRes.enabled, true);
    assert.deepEqual(ddgRes.suggestions, ["solidjs", "solidarity"]);
    assert.equal(calls, 1);

    // Second identical query served from cache
    const ddgCached = await fetchAutocompleteSuggestions(db.sqlite, secretKey, "solid", {
      fetcher: mockFetch,
    });
    assert.deepEqual(ddgCached.suggestions, ["solidjs", "solidarity"]);
    assert.equal(calls, 1);

    // Switch to Brave Search with encrypted API key
    const braveCfg = updateAutocompleteConfig(db.sqlite, secretKey, {
      provider: "brave",
      apiKey: "brave-secret-token",
      maxSuggestions: 5,
    });
    assert.equal(braveCfg.hasApiKey, true);
    const braveRes = await fetchAutocompleteSuggestions(db.sqlite, secretKey, "brave", {
      fetcher: mockFetch,
    });
    assert.deepEqual(braveRes.suggestions, ["brave search", "brave browser"]);

    // Switch to Custom endpoint with JSON path & custom header auth
    updateAutocompleteConfig(db.sqlite, secretKey, {
      provider: "custom",
      customUrl: "http://localhost:9090/suggest?q=%s",
      responseFormat: "json-path",
      resultsPath: "data.items",
      itemField: "label",
      authType: "header",
      apiKeyHeader: "X-Custom-Key",
      apiKey: "my-custom-key",
    });
    const customRes = await fetchAutocompleteSuggestions(db.sqlite, secretKey, "cust", {
      fetcher: mockFetch,
    });
    assert.deepEqual(customRes.suggestions, ["custom one", "custom two"]);
  });
});
