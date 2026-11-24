import { Hono } from "hono";
import { UpdateWidgetRegistryEntrySchema, WidgetKvSetSchema } from "@blomboard/shared";
import {
  getWidgetInstance,
  getWidgetRegistryEntry,
  listWidgetRegistry,
} from "../db/board.js";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import type { AppDependencies, AppEnv } from "../types.js";

function validateKvKey(key: string): boolean {
  return key.length >= 1 && key.length <= 128;
}

export function createWidgetsRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/", enforceSecureMode(deps), (c) => {
    const isAdmin = Boolean(c.get("auth")?.authenticated);
    return c.json({
      widgets: listWidgetRegistry(deps.db.sqlite, isAdmin),
    });
  });

  router.patch("/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    const entry = getWidgetRegistryEntry(deps.db.sqlite, id);
    if (!entry) {
      return c.json({ error: "Widget not found." }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateWidgetRegistryEntrySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid widget update payload." },
        400,
      );
    }

    deps.db.sqlite
      .prepare("UPDATE widgets_registry SET enabled = ? WHERE id = ?")
      .run(parsed.data.enabled ? 1 : 0, id);

    return c.json({
      widget: getWidgetRegistryEntry(deps.db.sqlite, id),
    });
  });

  router.get("/instances/:instanceId/kv", enforceSecureMode(deps), (c) => {
    const instanceId = c.req.param("instanceId");
    const instance = getWidgetInstance(deps.db.sqlite, instanceId);
    const isAdmin = Boolean(c.get("auth")?.authenticated);

    if (!instance || (instance.adminOnly && !isAdmin)) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    const rows = deps.db.sqlite
      .prepare("SELECT key, value_json, updated_at FROM widget_kv WHERE instance_id = ? ORDER BY key ASC")
      .all(instanceId) as Array<{ key: string; value_json: string; updated_at: number }>;

    const items: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        items[row.key] = JSON.parse(row.value_json);
      } catch {
        items[row.key] = null;
      }
    }

    return c.json({ instanceId, items });
  });

  router.get("/instances/:instanceId/kv/:key", enforceSecureMode(deps), (c) => {
    const instanceId = c.req.param("instanceId");
    const key = c.req.param("key");
    if (!validateKvKey(key)) {
      return c.json({ error: "Invalid KV key." }, 400);
    }

    const instance = getWidgetInstance(deps.db.sqlite, instanceId);
    const isAdmin = Boolean(c.get("auth")?.authenticated);
    if (!instance || (instance.adminOnly && !isAdmin)) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    const row = deps.db.sqlite
      .prepare("SELECT value_json FROM widget_kv WHERE instance_id = ? AND key = ?")
      .get(instanceId, key) as { value_json: string } | undefined;

    if (!row) {
      return c.json({ key, value: null });
    }

    try {
      return c.json({ key, value: JSON.parse(row.value_json) });
    } catch {
      return c.json({ key, value: null });
    }
  });

  router.put("/instances/:instanceId/kv/:key", requireAdmin(deps), async (c) => {
    const instanceId = c.req.param("instanceId");
    const key = c.req.param("key");
    if (!validateKvKey(key)) {
      return c.json({ error: "Invalid KV key." }, 400);
    }

    const instance = getWidgetInstance(deps.db.sqlite, instanceId);
    if (!instance) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = WidgetKvSetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: "Invalid KV payload." }, 400);
    }

    const serialized = JSON.stringify(parsed.data.value ?? null);
    if (serialized.length > 256 * 1024) {
      return c.json({ error: "KV value exceeds 256KB limit." }, 413);
    }

    deps.db.sqlite
      .prepare(`
        INSERT INTO widget_kv (instance_id, key, value_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(instance_id, key) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
      `)
      .run(instanceId, key, serialized, Date.now());

    return c.json({ key, value: parsed.data.value ?? null });
  });

  router.delete("/instances/:instanceId/kv/:key", requireAdmin(deps), (c) => {
    const instanceId = c.req.param("instanceId");
    const key = c.req.param("key");
    if (!validateKvKey(key)) {
      return c.json({ error: "Invalid KV key." }, 400);
    }

    const instance = getWidgetInstance(deps.db.sqlite, instanceId);
    if (!instance) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    deps.db.sqlite
      .prepare("DELETE FROM widget_kv WHERE instance_id = ? AND key = ?")
      .run(instanceId, key);

    return c.json({ deleted: true, key });
  });

  return router;
}
