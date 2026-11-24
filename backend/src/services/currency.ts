import type { DatabaseSync } from "node:sqlite";
import {
  CurrencyProviderConfigSchema,
  type CurrencyProviderConfig,
  type CurrencyRatesPayload,
  type UpdateCurrencyProviderConfigRequest,
} from "@blomboard/shared";
import { decryptSecret, encryptSecret } from "../db/crypto.js";

const CONFIG_KEY = "currency_provider";
const SECRET_KEY = "currency_provider_secret";
const CACHE_KEY = "currency:latest";
const FRANKFURTER_URL = "https://api.frankfurter.dev/v1/latest?base=USD";

export interface CurrencyConfigAdminView extends CurrencyProviderConfig {
  hasApiKey: boolean;
}

export function getCurrencyProviderConfig(db: DatabaseSync): CurrencyConfigAdminView {
  const row = db
    .prepare("SELECT value_json FROM settings WHERE key = ?")
    .get(CONFIG_KEY) as { value_json: string } | undefined;

  let config = CurrencyProviderConfigSchema.parse({});
  if (row) {
    try {
      config = CurrencyProviderConfigSchema.parse(JSON.parse(row.value_json));
    } catch {
      // Use defaults
    }
  }

  const secretRow = db
    .prepare("SELECT value_json FROM settings WHERE key = ?")
    .get(SECRET_KEY) as { value_json: string } | undefined;

  return {
    ...config,
    hasApiKey: Boolean(secretRow?.value_json),
  };
}

function readCurrencyApiKey(db: DatabaseSync, secretKey: Buffer): string | null {
  const row = db
    .prepare("SELECT value_json FROM settings WHERE key = ?")
    .get(SECRET_KEY) as { value_json: string } | undefined;
  if (!row?.value_json) return null;
  try {
    const encrypted = JSON.parse(row.value_json);
    if (typeof encrypted === "string" && encrypted.startsWith("v1:")) {
      return decryptSecret(encrypted, secretKey);
    }
  } catch {
    return null;
  }
  return null;
}

export function updateCurrencyProviderConfig(
  db: DatabaseSync,
  secretKey: Buffer,
  patch: UpdateCurrencyProviderConfigRequest,
): CurrencyConfigAdminView {
  const current = getCurrencyProviderConfig(db);
  const { apiKey, ...rest } = patch;
  const next = CurrencyProviderConfigSchema.parse({
    mode: rest.mode ?? current.mode,
    customUrl: rest.customUrl ?? current.customUrl,
    baseField: rest.baseField ?? current.baseField,
    ratesPath: rest.ratesPath ?? current.ratesPath,
    apiKeyHeader: rest.apiKeyHeader ?? current.apiKeyHeader,
    apiKeyQueryParam: rest.apiKeyQueryParam ?? current.apiKeyQueryParam,
    ttlHours: rest.ttlHours ?? current.ttlHours,
  });

  const now = Date.now();
  db.prepare(`
    INSERT INTO settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(CONFIG_KEY, JSON.stringify(next), now);

  if (apiKey !== undefined) {
    if (apiKey === null || apiKey.trim() === "") {
      db.prepare("DELETE FROM settings WHERE key = ?").run(SECRET_KEY);
    } else {
      const encrypted = encryptSecret(apiKey.trim(), secretKey);
      db.prepare(`
        INSERT INTO settings (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `).run(SECRET_KEY, JSON.stringify(encrypted), now);
    }
  }

  // Invalidate cached rates when provider config changes
  db.prepare("DELETE FROM http_cache WHERE cache_key = ?").run(CACHE_KEY);

  return getCurrencyProviderConfig(db);
}

export function extractDotPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath.trim()) return obj;
  const parts = dotPath.split(".").filter(Boolean);
  let cursor: unknown = obj;
  for (const part of parts) {
    if (cursor === null || typeof cursor !== "object" || !(part in cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

export function parseRatesResponse(
  rawJson: unknown,
  baseField: string,
  ratesPath: string,
): { base: string; rates: Record<string, number> } {
  const baseVal = extractDotPath(rawJson, baseField);
  const base =
    typeof baseVal === "string" && /^[a-zA-Z]{3}$/.test(baseVal.trim())
      ? baseVal.trim().toUpperCase()
      : "USD";

  const ratesObj = extractDotPath(rawJson, ratesPath);
  if (!ratesObj || typeof ratesObj !== "object" || Array.isArray(ratesObj)) {
    throw new Error(`Currency rates object not found at path '${ratesPath}'.`);
  }

  const rates: Record<string, number> = { [base]: 1 };
  let count = 0;
  for (const [code, val] of Object.entries(ratesObj as Record<string, unknown>)) {
    const num = typeof val === "number" ? val : Number(val);
    if (/^[a-zA-Z]{3}$/.test(code) && Number.isFinite(num) && num > 0) {
      rates[code.toUpperCase()] = num;
      count += 1;
    }
  }

  if (count === 0) {
    throw new Error("Currency provider returned no valid exchange rates.");
  }

  return { base, rates };
}

function readCachedRates(db: DatabaseSync): { payload: CurrencyRatesPayload; expiresAt: number } | null {
  const row = db
    .prepare("SELECT body, fetched_at, expires_at FROM http_cache WHERE cache_key = ?")
    .get(CACHE_KEY) as { body: Uint8Array; fetched_at: number; expires_at: number } | undefined;
  if (!row) return null;

  try {
    const parsed = JSON.parse(Buffer.from(row.body).toString("utf8")) as CurrencyRatesPayload;
    if (parsed && typeof parsed.base === "string" && parsed.rates) {
      return { payload: parsed, expiresAt: row.expires_at };
    }
  } catch {
    return null;
  }
  return null;
}

export async function getCurrencyRates(
  db: DatabaseSync,
  secretKey: Buffer,
  options: { forceRefresh?: boolean; fetcher?: typeof fetch } = {},
): Promise<CurrencyRatesPayload> {
  const now = Date.now();
  const cached = readCachedRates(db);
  if (!options.forceRefresh && cached && cached.expiresAt > now) {
    return { ...cached.payload, stale: false };
  }

  const config = getCurrencyProviderConfig(db);
  const fetcher = options.fetcher ?? fetch;
  const isCustom = config.mode === "custom" && Boolean(config.customUrl);

  let targetUrl: URL;
  try {
    targetUrl = new URL(isCustom ? config.customUrl : FRANKFURTER_URL);
  } catch {
    if (cached) return { ...cached.payload, stale: true };
    throw new Error("Invalid currency provider URL.");
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (isCustom) {
    const apiKey = readCurrencyApiKey(db, secretKey);
    if (apiKey) {
      if (config.apiKeyHeader) {
        headers[config.apiKeyHeader] = apiKey;
      } else if (config.apiKeyQueryParam) {
        targetUrl.searchParams.set(config.apiKeyQueryParam, apiKey);
      }
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetcher(targetUrl.toString(), {
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Currency provider returned HTTP ${res.status}.`);
    }
    const rawJson = await res.json();
    const { base, rates } = parseRatesResponse(
      rawJson,
      isCustom ? config.baseField : "base",
      isCustom ? config.ratesPath : "rates",
    );

    const payload: CurrencyRatesPayload = {
      base,
      rates,
      fetchedAt: now,
      provider: isCustom ? targetUrl.hostname : "Frankfurter (ECB)",
      stale: false,
    };

    const ttlMs = config.ttlHours * 60 * 60 * 1000;
    const bodyBuf = Buffer.from(JSON.stringify(payload), "utf8");
    db.prepare(`
      INSERT INTO http_cache (cache_key, status_code, content_type, body, fetched_at, expires_at)
      VALUES (?, 200, 'application/json', ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET
        status_code = excluded.status_code,
        content_type = excluded.content_type,
        body = excluded.body,
        fetched_at = excluded.fetched_at,
        expires_at = excluded.expires_at
    `).run(CACHE_KEY, bodyBuf, now, now + ttlMs);

    return payload;
  } catch (error) {
    if (cached) {
      return { ...cached.payload, stale: true };
    }
    throw error instanceof Error ? error : new Error("Failed to fetch currency rates.");
  } finally {
    clearTimeout(timer);
  }
}
