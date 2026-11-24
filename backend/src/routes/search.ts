import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import {
  CreateSearchEngineSchema,
  ReorderIdsSchema,
  type SearchEngine,
  UpdateCurrencyProviderConfigSchema,
  UpdateSearchAutocompleteConfigSchema,
  UpdateSearchEngineSchema,
} from "@blomboard/shared";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import {
  fetchAutocompleteSuggestions,
  getAutocompleteConfig,
  updateAutocompleteConfig,
} from "../services/autocomplete.js";
import {
  getCurrencyProviderConfig,
  getCurrencyRates,
  updateCurrencyProviderConfig,
} from "../services/currency.js";
import type { AppDependencies, AppEnv } from "../types.js";

function listSearchEngines(db: DatabaseSync): SearchEngine[] {
  const rows = db
    .prepare(
      "SELECT id, name, url_template, bang, is_default, sort_order FROM search_engines ORDER BY sort_order ASC, name ASC",
    )
    .all() as Array<{
    id: string;
    name: string;
    url_template: string;
    bang: string | null;
    is_default: number;
    sort_order: number;
  }>;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    urlTemplate: row.url_template,
    bang: row.bang,
    isDefault: row.is_default === 1,
    sortOrder: row.sort_order,
  }));
}

export interface SearchRouterOptions {
  fetcher?: typeof fetch;
}

export function createSearchRouter(
  deps: AppDependencies,
  options: SearchRouterOptions = {},
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // Search Engines CRUD
  router.get("/engines", enforceSecureMode(deps), (c) => {
    return c.json({
      engines: listSearchEngines(deps.db.sqlite),
      autocompleteEnabled: getAutocompleteConfig(deps.db.sqlite).enabled,
    });
  });

  router.post("/engines", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateSearchEngineSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid search engine." }, 400);
    }

    if (parsed.data.bang) {
      const dup = deps.db.sqlite
        .prepare("SELECT id FROM search_engines WHERE lower(bang) = lower(?)")
        .get(parsed.data.bang);
      if (dup) {
        return c.json({ error: `Bang '!${parsed.data.bang}' is already in use.` }, 409);
      }
    }

    const existing = listSearchEngines(deps.db.sqlite);
    const makeDefault = Boolean(parsed.data.isDefault) || existing.length === 0;
    const maxOrder = existing.reduce((acc, e) => Math.max(acc, e.sortOrder), -1);
    const id = crypto.randomUUID();

    deps.db.sqlite.exec("BEGIN");
    try {
      if (makeDefault) {
        deps.db.sqlite.prepare("UPDATE search_engines SET is_default = 0").run();
      }
      deps.db.sqlite
        .prepare(
          "INSERT INTO search_engines (id, name, url_template, bang, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          id,
          parsed.data.name,
          parsed.data.urlTemplate,
          parsed.data.bang ?? null,
          makeDefault ? 1 : 0,
          maxOrder + 1,
        );
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    const engines = listSearchEngines(deps.db.sqlite);
    return c.json({ engine: engines.find((e) => e.id === id)!, engines }, 201);
  });

  router.put("/engines/reorder", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = ReorderIdsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: "Invalid reorder payload." }, 400);
    }

    deps.db.sqlite.exec("BEGIN");
    try {
      const stmt = deps.db.sqlite.prepare("UPDATE search_engines SET sort_order = ? WHERE id = ?");
      parsed.data.ids.forEach((engineId, index) => {
        stmt.run(index, engineId);
      });
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({ engines: listSearchEngines(deps.db.sqlite) });
  });

  router.patch("/engines/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    const existing = listSearchEngines(deps.db.sqlite).find((e) => e.id === id);
    if (!existing) {
      return c.json({ error: "Search engine not found." }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateSearchEngineSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid search engine update." }, 400);
    }

    const nextBang = parsed.data.bang === undefined ? existing.bang : parsed.data.bang;
    if (nextBang) {
      const dup = deps.db.sqlite
        .prepare("SELECT id FROM search_engines WHERE lower(bang) = lower(?) AND id != ?")
        .get(nextBang, id);
      if (dup) {
        return c.json({ error: `Bang '!${nextBang}' is already in use.` }, 409);
      }
    }

    const nextDefault = parsed.data.isDefault ?? existing.isDefault;

    deps.db.sqlite.exec("BEGIN");
    try {
      if (nextDefault) {
        deps.db.sqlite.prepare("UPDATE search_engines SET is_default = 0").run();
      }
      deps.db.sqlite
        .prepare(
          "UPDATE search_engines SET name = ?, url_template = ?, bang = ?, is_default = ?, sort_order = ? WHERE id = ?",
        )
        .run(
          parsed.data.name ?? existing.name,
          parsed.data.urlTemplate ?? existing.urlTemplate,
          nextBang,
          nextDefault ? 1 : 0,
          parsed.data.sortOrder ?? existing.sortOrder,
          id,
        );
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    const engines = listSearchEngines(deps.db.sqlite);
    return c.json({ engine: engines.find((e) => e.id === id)!, engines });
  });

  router.delete("/engines/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const existing = listSearchEngines(deps.db.sqlite).find((e) => e.id === id);
    if (!existing) {
      return c.json({ error: "Search engine not found." }, 404);
    }

    deps.db.sqlite.exec("BEGIN");
    try {
      deps.db.sqlite.prepare("DELETE FROM search_engines WHERE id = ?").run(id);
      if (existing.isDefault) {
        const next = deps.db.sqlite
          .prepare("SELECT id FROM search_engines ORDER BY sort_order ASC, name ASC LIMIT 1")
          .get() as { id: string } | undefined;
        if (next) {
          deps.db.sqlite.prepare("UPDATE search_engines SET is_default = 1 WHERE id = ?").run(next.id);
        }
      }
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({ deleted: true, id, engines: listSearchEngines(deps.db.sqlite) });
  });

  // Search Autocomplete API
  router.get("/autocomplete", enforceSecureMode(deps), async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    try {
      const payload = await fetchAutocompleteSuggestions(deps.db.sqlite, deps.secretKey, q, {
        fetcher: options.fetcher,
      });
      return c.json(payload);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Autocomplete is currently unavailable." },
        502,
      );
    }
  });

  router.get("/autocomplete/config", requireAdmin(deps), (c) => {
    return c.json({ config: getAutocompleteConfig(deps.db.sqlite) });
  });

  router.patch("/autocomplete/config", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateSearchAutocompleteConfigSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid autocomplete settings." },
        400,
      );
    }

    const config = updateAutocompleteConfig(deps.db.sqlite, deps.secretKey, parsed.data);
    return c.json({ config });
  });

  // Currency Converter API
  router.get("/currency/rates", enforceSecureMode(deps), async (c) => {
    try {
      const payload = await getCurrencyRates(deps.db.sqlite, deps.secretKey);
      return c.json(payload);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Currency rates are currently unavailable." },
        503,
      );
    }
  });

  router.get("/currency/config", requireAdmin(deps), (c) => {
    return c.json({ config: getCurrencyProviderConfig(deps.db.sqlite) });
  });

  router.patch("/currency/config", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateCurrencyProviderConfigSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid currency provider settings." },
        400,
      );
    }

    const config = updateCurrencyProviderConfig(deps.db.sqlite, deps.secretKey, parsed.data);
    return c.json({ config });
  });

  router.post("/currency/refresh", requireAdmin(deps), async (c) => {
    try {
      const payload = await getCurrencyRates(deps.db.sqlite, deps.secretKey, {
        forceRefresh: true,
      });
      return c.json(payload);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to refresh currency rates." },
        502,
      );
    }
  });

  return router;
}
