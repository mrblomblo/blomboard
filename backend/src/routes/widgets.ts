import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import {
  CreateNoCodeWidgetSchema,
  ForkWidgetSchema,
  SaveWidgetFilesSchema,
  TestNoCodeEndpointSchema,
  UpdateWidgetRegistryEntrySchema,
  WidgetInstallUrlSchema,
  WidgetKvSetSchema,
} from "@blomboard/shared";
import {
  getWidgetInstance,
  getWidgetRegistryEntry,
  listWidgetRegistry,
} from "../db/board.js";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import { cleanupOrphanAudioUploads, saveAudioBuffer } from "../services/audioUpload.js";
import { resolveBuiltinPackageAssetPath } from "../services/builtinPackages.js";
import { validateProxyUrl } from "../services/ssrf.js";
import {
  exportWidgetAsZip,
  forkWidget,
  getWidgetAssetMimeType,
  installWidgetFromUrl,
  installWidgetFromZip,
  previewWidgetFromUrl,
  readWidgetFiles,
  resolveWidgetAssetPath,
  saveNoCodeWidget,
  saveWidgetFilesFromEditor,
  uninstallCustomWidget,
} from "../services/widgetPackages.js";
import type { AppDependencies, AppEnv } from "../types.js";

function validateKvKey(key: string): boolean {
  return key.length >= 1 && key.length <= 128;
}

export interface WidgetsRouterOptions {
  fetcher?: typeof fetch;
}

export function createWidgetsRouter(
  deps: AppDependencies,
  options: WidgetsRouterOptions = {},
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const fetcher = options.fetcher ?? fetch;

  router.get("/", enforceSecureMode(deps), (c) => {
    const isAdmin = Boolean(c.get("auth")?.authenticated);
    return c.json({
      widgets: listWidgetRegistry(deps.db.sqlite, isAdmin),
    });
  });

  // Serve custom and packaged built-in widget assets (/api/widgets/assets/:widgetId/*)
  router.get("/assets/:widgetId/*", enforceSecureMode(deps), (c) => {
    const widgetId = c.req.param("widgetId");
    const entry = getWidgetRegistryEntry(deps.db.sqlite, widgetId);
    if (!entry) {
      return c.json({ error: "Widget asset not found." }, 404);
    }

    const prefix = `/api/widgets/assets/${encodeURIComponent(widgetId)}/`;
    const reqPath = new URL(c.req.url).pathname;
    const rawPrefix = `/api/widgets/assets/${widgetId}/`;
    const relPath = reqPath.startsWith(rawPrefix)
      ? decodeURIComponent(reqPath.slice(rawPrefix.length))
      : reqPath.startsWith(prefix)
        ? decodeURIComponent(reqPath.slice(prefix.length))
        : "";

    let fullPath: string | null;
    try {
      fullPath =
        entry.source === "builtin"
          ? resolveBuiltinPackageAssetPath(widgetId, relPath)
          : resolveWidgetAssetPath(deps.config.widgetsDir, widgetId, relPath);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid asset path." }, 400);
    }

    if (!fullPath || !existsSync(fullPath) || !statSync(fullPath).isFile()) {
      return c.json({ error: "Widget asset not found." }, 404);
    }

    const body = readFileSync(fullPath);
    const contentType = getWidgetAssetMimeType(fullPath);
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
    };
    if (path.extname(fullPath).toLowerCase() === ".svg") {
      headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
    }

    return new Response(body, { status: 200, headers });
  });

  // Widget audio file upload & orphan cleanup
  router.post("/upload-audio", requireAdmin(deps), async (c) => {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json({ error: "Expected multipart form data with a 'file' field." }, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "Audio file is required." }, 400);
    }

    try {
      // Sweep abandoned unsaved draft audio uploads older than 60s
      cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir, { minAgeMs: 60_000 });
      const buf = Buffer.from(await file.arrayBuffer());
      const saved = saveAudioBuffer(deps.config.uploadsDir, buf);
      return c.json(saved, 201);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to upload audio file." },
        400,
      );
    }
  });

  router.post("/uploads/cleanup", requireAdmin(deps), (c) => {
    const deleted = cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);
    return c.json({ deleted });
  });

  // Flow 1: .zip Package Upload
  router.post("/install/zip", requireAdmin(deps), async (c) => {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json({ error: "Expected multipart form data with a 'file' field." }, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "ZIP package file is required." }, 400);
    }

    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const widget = installWidgetFromZip(deps.db.sqlite, deps.config.widgetsDir, buf, "zip", null);
      return c.json(
        {
          widget,
          widgets: listWidgetRegistry(deps.db.sqlite, true),
        },
        201,
      );
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to install widget package." },
        400,
      );
    }
  });

  // Flow 2 (Step 1): GitHub / Manifest URL Permission Review Preview
  router.post("/install/url/preview", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = WidgetInstallUrlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid URL." },
        400,
      );
    }

    try {
      const review = await previewWidgetFromUrl(deps.db.sqlite, parsed.data.url, fetcher);
      return c.json({ review });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to inspect remote widget." },
        400,
      );
    }
  });

  // Flow 2 (Step 2): Confirmed GitHub / Manifest URL Install
  router.post("/install/url/confirm", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = WidgetInstallUrlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid URL." },
        400,
      );
    }

    try {
      const widget = await installWidgetFromUrl(
        deps.db.sqlite,
        deps.config.widgetsDir,
        parsed.data.url,
        fetcher,
      );
      return c.json(
        {
          widget,
          widgets: listWidgetRegistry(deps.db.sqlite, true),
        },
        201,
      );
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to install remote widget." },
        400,
      );
    }
  });

  // Flow 3: No-Code Custom API Widget Builder
  router.post("/nocode/test", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = TestNoCodeEndpointSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid endpoint test request." },
        400,
      );
    }

    let target: URL;
    try {
      target = validateProxyUrl(parsed.data.url);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid target URL." }, 400);
    }

    const headers: Record<string, string> = {
      Accept: "application/json, text/plain, */*",
      "User-Agent": "Blomboard/1.0",
    };

    const key = parsed.data.apiKey.trim();
    if (key) {
      if (parsed.data.authMode === "bearer") {
        headers.Authorization = key.includes(" ") ? key : `Bearer ${key}`;
      } else if (parsed.data.authMode === "header" && parsed.data.authHeader) {
        headers[parsed.data.authHeader] = key;
      } else if (parsed.data.authMode === "query" && parsed.data.authQueryParam) {
        target.searchParams.set(parsed.data.authQueryParam, key);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetcher(target.toString(), { headers, signal: controller.signal });
      const text = (await res.text()).slice(0, 256 * 1024);
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {
        // Return raw text if non-JSON
      }
      if (!res.ok) {
        return c.json(
          { error: `Endpoint returned HTTP ${res.status}.`, status: res.status, data },
          502,
        );
      }
      return c.json({ status: res.status, data });
    } catch (err) {
      return c.json(
        {
          error:
            err instanceof Error && err.name === "AbortError"
              ? "Endpoint timed out."
              : "Could not reach target endpoint.",
        },
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  });

  router.post("/nocode", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateNoCodeWidgetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid No-Code widget configuration." },
        400,
      );
    }

    try {
      const widget = saveNoCodeWidget(deps.db.sqlite, deps.config.widgetsDir, parsed.data);
      return c.json(
        {
          widget,
          widgets: listWidgetRegistry(deps.db.sqlite, true),
        },
        201,
      );
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to save No-Code widget." },
        400,
      );
    }
  });

  // Flow 4: In-Browser Code Editor Save
  router.post("/editor", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = SaveWidgetFilesSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid widget files payload." },
        400,
      );
    }

    try {
      const widget = saveWidgetFilesFromEditor(
        deps.db.sqlite,
        deps.config.widgetsDir,
        parsed.data,
      );
      return c.json({
        widget,
        widgets: listWidgetRegistry(deps.db.sqlite, true),
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to save widget files." },
        400,
      );
    }
  });

  // Widget Instance KV Store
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

  // Per-widget source inspection, fork, export, toggle, uninstall
  router.get("/:id/files", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const files = readWidgetFiles(deps.db.sqlite, deps.config.widgetsDir, id);
    if (!files) {
      return c.json({ error: "Widget not found." }, 404);
    }
    return c.json(files);
  });

  router.post("/:id/fork", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = ForkWidgetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid fork payload." },
        400,
      );
    }

    try {
      const widget = forkWidget(
        deps.db.sqlite,
        deps.config.widgetsDir,
        id,
        parsed.data.newId,
        parsed.data.newName,
      );
      return c.json(
        {
          widget,
          widgets: listWidgetRegistry(deps.db.sqlite, true),
        },
        201,
      );
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to fork widget." },
        400,
      );
    }
  });

  router.get("/:id/export", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const exported = exportWidgetAsZip(deps.db.sqlite, deps.config.widgetsDir, id);
    if (!exported) {
      return c.json({ error: "Custom widget not found." }, 404);
    }

    return new Response(new Uint8Array(exported.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "X-Content-Type-Options": "nosniff",
      },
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
      widgets: listWidgetRegistry(deps.db.sqlite, true),
    });
  });

  router.delete("/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    try {
      const deleted = uninstallCustomWidget(deps.db.sqlite, deps.config.widgetsDir, id);
      if (!deleted) {
        return c.json({ error: "Widget not found." }, 404);
      }
      cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);
      return c.json({
        deleted: true,
        id,
        widgets: listWidgetRegistry(deps.db.sqlite, true),
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to uninstall widget." },
        400,
      );
    }
  });

  return router;
}
