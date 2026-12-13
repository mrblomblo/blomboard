import crypto from "node:crypto";
import { Hono } from "hono";
import {
  decryptWidgetSecrets,
  getWidgetInstance,
  getWidgetRegistryEntry,
} from "../db/board.js";
import { enforceSecureMode } from "../middleware/auth.js";
import { resolveProxyTargetUrl } from "../services/ssrf.js";
import type { AppDependencies, AppEnv } from "../types.js";

const PROXY_TIMEOUT_MS = 8000;
const MAX_CACHE_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_HTTP_CACHE_ENTRIES = 150;
let proxyCacheWrites = 0;

export function pruneHttpCache(db: AppDependencies["db"]["sqlite"], now = Date.now()): number {
  const expired = db
    .prepare("DELETE FROM http_cache WHERE expires_at <= ?")
    .run(now);
  const overflow = db
    .prepare(`
      DELETE FROM http_cache
      WHERE cache_key IN (
        SELECT cache_key FROM http_cache
        ORDER BY fetched_at DESC
        LIMIT -1 OFFSET ?
      )
    `)
    .run(MAX_HTTP_CACHE_ENTRIES);
  return Number(expired.changes) + Number(overflow.changes);
}

export interface ProxyRouterOptions {
  fetcher?: typeof fetch;
}

export function createProxyRouter(
  deps: AppDependencies,
  options: ProxyRouterOptions = {},
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const fetcher = options.fetcher ?? fetch;

  router.all("/:instanceId/proxy/:ruleId", enforceSecureMode(deps), async (c) => {
    const instanceId = c.req.param("instanceId");
    const ruleId = c.req.param("ruleId");
    const isAdmin = Boolean(c.get("auth")?.authenticated);

    const instance = getWidgetInstance(deps.db.sqlite, instanceId, { maskSecrets: false });
    if (!instance || (instance.adminOnly && !isAdmin)) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    const registryEntry = getWidgetRegistryEntry(deps.db.sqlite, instance.widgetId);
    if (!registryEntry) {
      return c.json({ error: "Widget manifest not found." }, 404);
    }

    const rule = registryEntry.manifest.proxyRules.find((r) => r.id === ruleId);
    if (!rule) {
      return c.json({ error: `Proxy rule '${ruleId}' is not declared by this widget.` }, 404);
    }

    if (c.req.method.toUpperCase() !== rule.method.toUpperCase()) {
      return c.json({ error: `Method ${c.req.method} is not allowed for rule '${ruleId}'.` }, 405);
    }

    const reqUrl = new URL(c.req.url);
    const pathSuffix = reqUrl.searchParams.get("__path") ?? undefined;
    const baseUrl =
      typeof instance.config.baseUrl === "string" ? instance.config.baseUrl : undefined;

    let targetUrl: URL;
    try {
      targetUrl = resolveProxyTargetUrl(baseUrl, rule, pathSuffix, reqUrl.searchParams);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid proxy target." }, 400);
    }

    const canCache = rule.method === "GET" && rule.cacheTtlSeconds > 0;
    const forceRefresh = reqUrl.searchParams.get("__refresh") === "1";
    const cacheKey = canCache
      ? `proxy:${instanceId}:${ruleId}:${crypto.createHash("sha256").update(targetUrl.toString()).digest("hex").slice(0, 24)}`
      : "";
    const now = Date.now();

    if (canCache && !forceRefresh) {
      const cached = deps.db.sqlite
        .prepare("SELECT status_code, content_type, body, expires_at FROM http_cache WHERE cache_key = ?")
        .get(cacheKey) as
        | { status_code: number; content_type: string; body: Uint8Array; expires_at: number }
        | undefined;

      if (cached && cached.expires_at > now) {
        return new Response(Buffer.from(cached.body), {
          status: cached.status_code,
          headers: {
            "Content-Type": cached.content_type,
            "X-Content-Type-Options": "nosniff",
            "X-Blomboard-Cache": "HIT",
          },
        });
      }
    }

    const headers: Record<string, string> = {
      Accept: rule.binary ? "image/*, application/octet-stream, */*" : "application/json, text/plain, */*",
      "User-Agent": "Blomboard/1.0",
    };

    if (rule.auth === "secret") {
      const secrets = decryptWidgetSecrets(
        registryEntry.manifest,
        instance.config,
        deps.secretKey,
      );
      const token = secrets.apiKey ?? secrets.token ?? Object.values(secrets)[0];
      if (token) {
        if (rule.authHeader) {
          headers[rule.authHeader] = token;
        } else if (rule.authQueryParam) {
          targetUrl.searchParams.set(rule.authQueryParam, token);
        } else {
          headers.Authorization = token.includes(" ") ? token : `Bearer ${token}`;
        }
      }
    }

    let requestBody: string | undefined;
    if (rule.method !== "GET") {
      try {
        const raw = await c.req.text();
        if (raw.length > 0) {
          requestBody = raw;
          headers["Content-Type"] = c.req.header("content-type") ?? "application/json";
        }
      } catch {
        requestBody = undefined;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
    try {
      const upstream = await fetcher(targetUrl.toString(), {
        method: rule.method,
        headers,
        body: requestBody,
        signal: controller.signal,
      });

      const contentType =
        upstream.headers.get("content-type") ??
        (rule.binary ? "application/octet-stream" : "application/json; charset=utf-8");
      const bodyBuffer = Buffer.from(await upstream.arrayBuffer());

      if (canCache && upstream.ok && bodyBuffer.length <= MAX_CACHE_BODY_BYTES) {
        deps.db.sqlite
          .prepare(`
            INSERT INTO http_cache (cache_key, status_code, content_type, body, fetched_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
              status_code = excluded.status_code,
              content_type = excluded.content_type,
              body = excluded.body,
              fetched_at = excluded.fetched_at,
              expires_at = excluded.expires_at
          `)
          .run(
            cacheKey,
            upstream.status,
            contentType,
            bodyBuffer,
            now,
            now + rule.cacheTtlSeconds * 1000,
          );
        proxyCacheWrites += 1;
        if (proxyCacheWrites >= 20) {
          proxyCacheWrites = 0;
          try {
            pruneHttpCache(deps.db.sqlite, now);
          } catch {
            // Best-effort cache pruning
          }
        }
      }

      const responseHeaders: Record<string, string> = {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "X-Blomboard-Cache": "MISS",
      };
      if (contentType.toLowerCase().includes("svg")) {
        responseHeaders["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
      }

      return new Response(bodyBuffer, {
        status: upstream.status,
        headers: responseHeaders,
      });
    } catch (err) {
      return c.json(
        {
          error:
            err instanceof Error && err.name === "AbortError"
              ? "Upstream service timed out."
              : "Could not reach upstream service.",
        },
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}
