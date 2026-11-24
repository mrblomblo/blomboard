import type { DatabaseSync } from "node:sqlite";
import {
  SearchAutocompleteConfigSchema,
  type AutocompleteResponseFormat,
  type SearchAutocompleteConfig,
  type SearchAutocompleteResponse,
  type UpdateSearchAutocompleteConfigRequest,
} from "@blomboard/shared";
import { decryptSecret, encryptSecret } from "../db/crypto.js";
import { extractDotPath } from "./currency.js";
import { validateProxyUrl } from "./ssrf.js";

const CONFIG_KEY = "search_autocomplete";
const SECRET_KEY = "search_autocomplete_secret";
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;

interface CacheEntry {
  suggestions: string[];
  expiresAt: number;
}

const suggestionCache = new Map<string, CacheEntry>();

export interface AutocompleteConfigAdminView extends SearchAutocompleteConfig {
  hasApiKey: boolean;
}

export function clearAutocompleteCache(): void {
  suggestionCache.clear();
}

export function getAutocompleteConfig(db: DatabaseSync): AutocompleteConfigAdminView {
  const row = db
    .prepare("SELECT value_json FROM settings WHERE key = ?")
    .get(CONFIG_KEY) as { value_json: string } | undefined;

  let config = SearchAutocompleteConfigSchema.parse({});
  if (row) {
    try {
      config = SearchAutocompleteConfigSchema.parse(JSON.parse(row.value_json));
    } catch {
      // Fallback to defaults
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

function readAutocompleteApiKey(db: DatabaseSync, secretKey: Buffer): string | null {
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

export function updateAutocompleteConfig(
  db: DatabaseSync,
  secretKey: Buffer,
  patch: UpdateSearchAutocompleteConfigRequest,
): AutocompleteConfigAdminView {
  const current = getAutocompleteConfig(db);
  const { apiKey, ...rest } = patch;
  const next = SearchAutocompleteConfigSchema.parse({
    enabled: rest.enabled ?? current.enabled,
    provider: rest.provider ?? current.provider,
    customUrl: rest.customUrl ?? current.customUrl,
    responseFormat: rest.responseFormat ?? current.responseFormat,
    resultsPath: rest.resultsPath ?? current.resultsPath,
    itemField: rest.itemField ?? current.itemField,
    authType: rest.authType ?? current.authType,
    apiKeyHeader: rest.apiKeyHeader ?? current.apiKeyHeader,
    apiKeyQueryParam: rest.apiKeyQueryParam ?? current.apiKeyQueryParam,
    maxSuggestions: rest.maxSuggestions ?? current.maxSuggestions,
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

  clearAutocompleteCache();
  return getAutocompleteConfig(db);
}

function extractSuggestionText(item: unknown, itemField: string): string | null {
  if (typeof item === "string") return item;
  if (item && typeof item === "object" && !Array.isArray(item)) {
    if (itemField.trim()) {
      const extracted = extractDotPath(item, itemField.trim());
      return typeof extracted === "string" ? extracted : null;
    }
    const obj = item as Record<string, unknown>;
    for (const key of ["phrase", "query", "suggestion", "text", "title", "value", "word"]) {
      if (typeof obj[key] === "string") {
        return obj[key] as string;
      }
    }
  }
  return null;
}

function normalizeSuggestions(rawItems: unknown[], itemField: string, limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawItems) {
    const text = extractSuggestionText(item, itemField)?.trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= limit) break;
  }
  return out;
}

export function parseAutocompleteResponse(
  rawJson: unknown,
  format: AutocompleteResponseFormat,
  resultsPath: string,
  itemField: string,
  maxSuggestions: number,
): string[] {
  const limit = Math.max(1, Math.min(10, maxSuggestions));

  if (format === "opensearch") {
    if (Array.isArray(rawJson) && Array.isArray(rawJson[1])) {
      return normalizeSuggestions(rawJson[1], "", limit);
    }
    return [];
  }

  if (format === "json-path") {
    const target = extractDotPath(rawJson, resultsPath);
    if (Array.isArray(target)) {
      return normalizeSuggestions(target, itemField, limit);
    }
    return [];
  }

  // Auto-detect common autocomplete response shapes
  if (Array.isArray(rawJson)) {
    // OpenSearch Suggest: ["query", ["s1", "s2", ...]]
    if (rawJson.length >= 2 && typeof rawJson[0] === "string" && Array.isArray(rawJson[1])) {
      return normalizeSuggestions(rawJson[1], itemField, limit);
    }
    // Plain string[] or DuckDuckGo [{ phrase: "..." }]
    return normalizeSuggestions(rawJson, itemField, limit);
  }

  if (rawJson && typeof rawJson === "object") {
    const obj = rawJson as Record<string, unknown>;
    if (resultsPath.trim()) {
      const target = extractDotPath(obj, resultsPath.trim());
      if (Array.isArray(target)) {
        return normalizeSuggestions(target, itemField, limit);
      }
    }
    for (const key of ["results", "suggestions", "items", "data", "completions"]) {
      if (Array.isArray(obj[key])) {
        return normalizeSuggestions(obj[key] as unknown[], itemField, limit);
      }
    }
  }

  return [];
}

function buildProviderRequest(
  config: SearchAutocompleteConfig,
  query: string,
  apiKey: string | null,
): { url: URL; headers: Record<string, string>; format: AutocompleteResponseFormat; resultsPath: string; itemField: string } {
  const encoded = encodeURIComponent(query);
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    "User-Agent": "Blomboard/1.0",
  };

  if (config.provider === "duckduckgo") {
    return {
      url: validateProxyUrl(`https://duckduckgo.com/ac/?q=${encoded}&type=list`),
      headers,
      format: "opensearch",
      resultsPath: "",
      itemField: "",
    };
  }

  if (config.provider === "google") {
    return {
      url: validateProxyUrl(`https://suggestqueries.google.com/complete/search?client=firefox&q=${encoded}`),
      headers,
      format: "opensearch",
      resultsPath: "",
      itemField: "",
    };
  }

  if (config.provider === "wikipedia") {
    return {
      url: validateProxyUrl(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encoded}&limit=${config.maxSuggestions}&format=json`,
      ),
      headers,
      format: "opensearch",
      resultsPath: "",
      itemField: "",
    };
  }

  if (config.provider === "brave") {
    if (!apiKey) {
      throw new Error("Brave Search autocomplete requires an API key.");
    }
    headers["X-Subscription-Token"] = apiKey;
    return {
      url: validateProxyUrl(
        `https://api.search.brave.com/res/v1/suggest/search?q=${encoded}&count=${config.maxSuggestions}`,
      ),
      headers,
      format: "json-path",
      resultsPath: "results",
      itemField: "query",
    };
  }

  // Custom provider
  const rawTemplate = config.customUrl.trim();
  if (!rawTemplate) {
    throw new Error("Custom autocomplete URL is not configured.");
  }

  let url: URL;
  if (rawTemplate.includes("%s")) {
    url = validateProxyUrl(rawTemplate.replaceAll("%s", encoded));
  } else {
    url = validateProxyUrl(rawTemplate);
    url.searchParams.set("q", query);
  }

  if (apiKey) {
    if (config.authType === "bearer") {
      headers.Authorization = apiKey.includes(" ") ? apiKey : `Bearer ${apiKey}`;
    } else if (config.authType === "header" && config.apiKeyHeader.trim()) {
      headers[config.apiKeyHeader.trim()] = apiKey;
    } else if (config.authType === "query" && config.apiKeyQueryParam.trim()) {
      url.searchParams.set(config.apiKeyQueryParam.trim(), apiKey);
    }
  }

  return {
    url,
    headers,
    format: config.responseFormat,
    resultsPath: config.resultsPath,
    itemField: config.itemField,
  };
}

export async function fetchAutocompleteSuggestions(
  db: DatabaseSync,
  secretKey: Buffer,
  rawQuery: string,
  options: { fetcher?: typeof fetch } = {},
): Promise<SearchAutocompleteResponse> {
  const config = getAutocompleteConfig(db);
  const query = rawQuery.trim();
  if (!config.enabled || query.length < 1 || query.length > 200) {
    return { enabled: config.enabled, provider: config.provider, suggestions: [] };
  }

  const cacheKey = `${config.provider}:${config.customUrl}:${query.toLowerCase()}`;
  const now = Date.now();
  const cached = suggestionCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return {
      enabled: true,
      provider: config.provider,
      suggestions: cached.suggestions.slice(0, config.maxSuggestions),
    };
  }

  const apiKey = readAutocompleteApiKey(db, secretKey);
  const req = buildProviderRequest(config, query, apiKey);
  const fetcher = options.fetcher ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetcher(req.url.toString(), {
      headers: req.headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Autocomplete provider returned HTTP ${res.status}.`);
    }
    const rawJson = await res.json();
    const suggestions = parseAutocompleteResponse(
      rawJson,
      req.format,
      req.resultsPath,
      req.itemField,
      config.maxSuggestions,
    );

    if (suggestionCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = suggestionCache.keys().next().value;
      if (oldestKey) suggestionCache.delete(oldestKey);
    }
    suggestionCache.set(cacheKey, { suggestions, expiresAt: now + CACHE_TTL_MS });

    return {
      enabled: true,
      provider: config.provider,
      suggestions,
    };
  } finally {
    clearTimeout(timer);
  }
}
