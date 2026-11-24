import crypto from "node:crypto";
import net from "node:net";
import { Hono } from "hono";
import {
  HealthCheckRequestSchema,
  type HealthCheckResult,
  type HealthCheckTarget,
  type RssFeedItem,
  RssFetchRequestSchema,
  type WeatherPayload,
} from "@blomboard/shared";
import { enforceSecureMode } from "../middleware/auth.js";
import { parseRssOrAtomXml } from "../services/rss.js";
import { validateProxyUrl, validateTcpHost } from "../services/ssrf.js";
import type { AppDependencies, AppEnv } from "../types.js";

const HEALTH_TIMEOUT_MS = 4000;
const WEATHER_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RSS_TTL_MS = 15 * 60 * 1000; // 15 minutes

async function checkTcpTarget(host: string, port: number, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const socket = net.createConnection({ host, port });

    const onError = (err: Error) => {
      socket.destroy();
      reject(err);
    };

    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error("TCP connection timed out."));
    });

    socket.once("connect", () => {
      const latency = Math.round(performance.now() - started);
      socket.end();
      resolve(latency);
    });

    socket.once("error", onError);
  });
}

async function checkSingleHealthTarget(
  target: HealthCheckTarget,
  fetcher: typeof fetch,
): Promise<HealthCheckResult> {
  const checkedAt = Date.now();
  const rawUrl = target.url.trim();

  // Support tcp://host:port
  if (rawUrl.toLowerCase().startsWith("tcp://")) {
    try {
      const withoutScheme = rawUrl.slice(6);
      const lastColon = withoutScheme.lastIndexOf(":");
      if (lastColon <= 0) throw new Error("TCP target must be tcp://host:port.");
      const host = withoutScheme.slice(0, lastColon).replace(/^\[|\]$/g, "");
      const port = Number(withoutScheme.slice(lastColon + 1));
      validateTcpHost(host);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Invalid TCP port.");
      }
      const latencyMs = await checkTcpTarget(host, port, HEALTH_TIMEOUT_MS);
      return {
        name: target.name,
        url: rawUrl,
        status: "up",
        statusCode: null,
        latencyMs,
        error: null,
        checkedAt,
      };
    } catch (err) {
      return {
        name: target.name,
        url: rawUrl,
        status: "down",
        statusCode: null,
        latencyMs: null,
        error: err instanceof Error ? err.message : "TCP check failed.",
        checkedAt,
      };
    }
  }

  let parsedUrl: URL;
  try {
    parsedUrl = validateProxyUrl(rawUrl);
  } catch (err) {
    return {
      name: target.name,
      url: rawUrl,
      status: "down",
      statusCode: null,
      latencyMs: null,
      error: err instanceof Error ? err.message : "Invalid URL.",
      checkedAt,
    };
  }

  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    let res = await fetcher(parsedUrl.toString(), {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
    });

    // Some services reject HEAD with 405 Method Not Allowed -> retry GET
    if (res.status === 405 || res.status === 501) {
      res = await fetcher(parsedUrl.toString(), {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
      });
    }

    const latencyMs = Math.round(performance.now() - started);
    const status = res.status >= 200 && res.status < 400 ? "up" : "degraded";
    return {
      name: target.name,
      url: rawUrl,
      status,
      statusCode: res.status,
      latencyMs,
      error: status === "degraded" ? `HTTP ${res.status}` : null,
      checkedAt,
    };
  } catch (err) {
    return {
      name: target.name,
      url: rawUrl,
      status: "down",
      statusCode: null,
      latencyMs: null,
      error:
        err instanceof Error && err.name === "AbortError"
          ? "Timed out"
          : "Unreachable",
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface UtilitiesRouterOptions {
  fetcher?: typeof fetch;
}

export function createUtilitiesRouter(
  deps: AppDependencies,
  options: UtilitiesRouterOptions = {},
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const fetcher = options.fetcher ?? fetch;

  // Service Health Monitor
  router.post("/health-check", enforceSecureMode(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = HealthCheckRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid health targets." },
        400,
      );
    }

    const results = await Promise.all(
      parsed.data.targets.map((target) => checkSingleHealthTarget(target, fetcher)),
    );
    return c.json({ results });
  });

  // Keyless Open-Meteo Weather with SQLite http_cache
  router.get("/weather", enforceSecureMode(deps), async (c) => {
    const location = (c.req.query("location") ?? "").trim();
    const units = c.req.query("units") === "fahrenheit" ? "fahrenheit" : "celsius";
    if (!location) {
      return c.json({ error: "Location query parameter is required." }, 400);
    }

    const cacheKey = `weather:v2:${location.toLowerCase()}:${units}`;
    const now = Date.now();

    const cachedRow = deps.db.sqlite
      .prepare("SELECT body, expires_at FROM http_cache WHERE cache_key = ?")
      .get(cacheKey) as { body: Uint8Array; expires_at: number } | undefined;

    let cachedPayload: WeatherPayload | null = null;
    if (cachedRow) {
      try {
        cachedPayload = JSON.parse(Buffer.from(cachedRow.body).toString("utf8")) as WeatherPayload;
      } catch {
        cachedPayload = null;
      }
      if (cachedPayload && cachedRow.expires_at > now) {
        return c.json({ ...cachedPayload, stale: false });
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=en&format=json`;
      const geoRes = await fetcher(geoUrl, { signal: controller.signal });
      if (!geoRes.ok) throw new Error("Geocoding service unavailable.");
      const geoJson = (await geoRes.json()) as {
        results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
      };
      const place = geoJson.results?.[0];
      if (!place) {
        return c.json({ error: `Could not find location '${location}'.` }, 404);
      }

      const forecastUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
        `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day,precipitation` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=5` +
        `&temperature_unit=${units}`;

      const wxRes = await fetcher(forecastUrl, { signal: controller.signal });
      if (!wxRes.ok) throw new Error("Weather forecast service unavailable.");
      const wxJson = (await wxRes.json()) as {
        current: {
          temperature_2m: number;
          apparent_temperature: number;
          relative_humidity_2m: number;
          weather_code: number;
          wind_speed_10m: number;
          is_day?: number;
          precipitation?: number;
        };
        daily: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
          precipitation_probability_max?: Array<number | null>;
          sunrise?: string[];
          sunset?: string[];
        };
      };

      const payload: WeatherPayload = {
        locationName: place.name,
        country: place.country ?? "",
        units,
        current: {
          temp: Math.round(wxJson.current.temperature_2m),
          feelsLike: Math.round(wxJson.current.apparent_temperature),
          weatherCode: wxJson.current.weather_code,
          windSpeed: Math.round(wxJson.current.wind_speed_10m),
          humidity: Math.round(wxJson.current.relative_humidity_2m),
          isDay: wxJson.current.is_day === undefined ? true : wxJson.current.is_day === 1,
          precipitation:
            typeof wxJson.current.precipitation === "number"
              ? Math.round(wxJson.current.precipitation * 10) / 10
              : 0,
        },
        daily: (wxJson.daily.time ?? []).slice(0, 5).map((date, idx) => ({
          date,
          weatherCode: wxJson.daily.weather_code?.[idx] ?? 0,
          tempMax: Math.round(wxJson.daily.temperature_2m_max?.[idx] ?? 0),
          tempMin: Math.round(wxJson.daily.temperature_2m_min?.[idx] ?? 0),
          precipProb:
            typeof wxJson.daily.precipitation_probability_max?.[idx] === "number"
              ? Math.round(wxJson.daily.precipitation_probability_max[idx]!)
              : undefined,
          sunrise: wxJson.daily.sunrise?.[idx],
          sunset: wxJson.daily.sunset?.[idx],
        })),
        fetchedAt: now,
        stale: false,
      };

      deps.db.sqlite
        .prepare(`
          INSERT INTO http_cache (cache_key, status_code, content_type, body, fetched_at, expires_at)
          VALUES (?, 200, 'application/json', ?, ?, ?)
          ON CONFLICT(cache_key) DO UPDATE SET
            body = excluded.body,
            fetched_at = excluded.fetched_at,
            expires_at = excluded.expires_at
        `)
        .run(cacheKey, Buffer.from(JSON.stringify(payload), "utf8"), now, now + WEATHER_TTL_MS);

      return c.json(payload);
    } catch (err) {
      if (cachedPayload) {
        return c.json({ ...cachedPayload, stale: true });
      }
      return c.json(
        { error: err instanceof Error ? err.message : "Weather data unavailable." },
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  });

  // RSS & Atom Multi-Feed Reader with SQLite http_cache
  router.post("/rss", enforceSecureMode(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = RssFetchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid RSS feed list." }, 400);
    }

    const now = Date.now();
    const allItems: RssFeedItem[] = [];
    const errors: string[] = [];

    await Promise.all(
      parsed.data.feeds.map(async (feedUrlRaw) => {
        let parsedUrl: URL;
        try {
          parsedUrl = validateProxyUrl(feedUrlRaw);
        } catch (err) {
          errors.push(`${feedUrlRaw}: ${err instanceof Error ? err.message : "Invalid URL"}`);
          return;
        }

        const cacheKey = `rss:${crypto.createHash("sha256").update(parsedUrl.toString()).digest("hex").slice(0, 24)}`;
        const cached = deps.db.sqlite
          .prepare("SELECT body, expires_at FROM http_cache WHERE cache_key = ?")
          .get(cacheKey) as { body: Uint8Array; expires_at: number } | undefined;

        if (cached && cached.expires_at > now) {
          try {
            const items = JSON.parse(Buffer.from(cached.body).toString("utf8")) as RssFeedItem[];
            allItems.push(...items);
            return;
          } catch {
            // Refetch
          }
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
          const res = await fetcher(parsedUrl.toString(), {
            headers: {
              Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
              "User-Agent": "Blomboard/1.0",
            },
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const xml = await res.text();
          const items = parseRssOrAtomXml(xml, parsedUrl.hostname);

          deps.db.sqlite
            .prepare(`
              INSERT INTO http_cache (cache_key, status_code, content_type, body, fetched_at, expires_at)
              VALUES (?, 200, 'application/json', ?, ?, ?)
              ON CONFLICT(cache_key) DO UPDATE SET
                body = excluded.body,
                fetched_at = excluded.fetched_at,
                expires_at = excluded.expires_at
            `)
            .run(cacheKey, Buffer.from(JSON.stringify(items), "utf8"), now, now + RSS_TTL_MS);

          allItems.push(...items);
        } catch (err) {
          if (cached) {
            try {
              const staleItems = JSON.parse(Buffer.from(cached.body).toString("utf8")) as RssFeedItem[];
              allItems.push(...staleItems);
              return;
            } catch {
              // Fall through to error
            }
          }
          errors.push(`${parsedUrl.hostname}: ${err instanceof Error ? err.message : "Fetch failed"}`);
        } finally {
          clearTimeout(timer);
        }
      }),
    );

    allItems.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
    return c.json({
      items: allItems.slice(0, parsed.data.limit),
      errors,
    });
  });

  return router;
}
