import crypto from "node:crypto";
import { Hono } from "hono";
import {
  ApplyPresetSchema,
  BatchUpdateLayoutSchema,
  clampGridRect,
  CreateCustomPresetSchema,
  CreateWidgetInstanceSchema,
  extractDefaultConfig,
  findNextAvailablePosition,
  type GridStep,
  resolveCollisions,
  UpdateCustomPresetSchema,
  UpdateWidgetInstanceSchema,
} from "@blomboard/shared";
import {
  applyCustomPreset,
  applyLayoutPreset,
  createCustomPresetFromBoard,
  deleteCustomPreset,
  encryptConfigSecrets,
  getWidgetInstance,
  getWidgetRegistryEntry,
  isBoardInitialized,
  listCustomPresets,
  listWidgetInstances,
  listWidgetRegistry,
  markBoardInitialized,
  updateCustomPreset,
} from "../db/board.js";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import { cleanupOrphanAudioUploads } from "../services/audioUpload.js";
import type { AppDependencies, AppEnv } from "../types.js";

export function createBoardRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  function getGridOptions(): { cols: number; step: GridStep } {
    const settings = deps.db.getGeneralSettings();
    return {
      cols: settings.gridColumns,
      step: settings.subgridPositioning ? 0.5 : 1,
    };
  }

  router.get("/", enforceSecureMode(deps), (c) => {
    const auth = c.get("auth");
    const isAdmin = Boolean(auth?.authenticated);
    const settings = deps.db.getGeneralSettings();

    if (deps.db.isOnboarded() && !isBoardInitialized(deps.db.sqlite)) {
      const existing = listWidgetInstances(deps.db.sqlite, true);
      if (existing.length === 0 && settings.layoutPreset !== "blank") {
        applyLayoutPreset(deps.db.sqlite, settings.layoutPreset);
      } else {
        markBoardInitialized(deps.db.sqlite);
      }
    }

    const instances = listWidgetInstances(deps.db.sqlite, isAdmin);
    const registry = listWidgetRegistry(deps.db.sqlite, isAdmin);

    return c.json({
      layoutPreset: settings.layoutPreset,
      instances,
      registry,
    });
  });

  router.post("/instances", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateWidgetInstanceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid widget instance payload.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const data = parsed.data;
    const registryEntry = getWidgetRegistryEntry(deps.db.sqlite, data.widgetId);
    if (!registryEntry) {
      return c.json({ error: `Widget '${data.widgetId}' is not installed.` }, 404);
    }

    const { cols, step } = getGridOptions();
    const existing = listWidgetInstances(deps.db.sqlite, true);
    const manifest = registryEntry.manifest;
    const desiredW = Math.max(
      Math.min(manifest.defaultSize.minW, cols),
      Math.min(data.w ?? manifest.defaultSize.w, cols),
    );
    const desiredH = Math.max(
      manifest.defaultSize.minH,
      Math.min(data.h ?? manifest.defaultSize.h, 24),
    );

    const slot =
      data.x !== undefined && data.y !== undefined
        ? clampGridRect(
            {
              id: "__new__",
              x: data.x,
              y: data.y,
              w: desiredW,
              h: desiredH,
              minW: Math.min(manifest.defaultSize.minW, cols),
              minH: manifest.defaultSize.minH,
            },
            cols,
            step,
          )
        : findNextAvailablePosition(existing, desiredW, desiredH, cols, step);

    const id = crypto.randomUUID();
    const maxMobileOrder = existing.reduce((acc, item) => Math.max(acc, item.mobileOrder), -1);
    const mobileOrder = data.mobileOrder ?? maxMobileOrder + 1;
    const mergedConfig = encryptConfigSecrets(
      manifest,
      {
        ...extractDefaultConfig(manifest),
        ...(data.config ?? {}),
      },
      {},
      deps.secretKey,
    );
    const frameless = manifest.supportsFrameless ? Boolean(data.frameless ?? false) : false;

    const resolved = resolveCollisions(
      [
        ...existing.map((inst) => ({
          id: inst.id,
          x: inst.x,
          y: inst.y,
          w: inst.w,
          h: inst.h,
        })),
        { id, x: slot.x, y: slot.y, w: slot.w, h: slot.h },
      ],
      id,
      cols,
      step,
    );

    const placedSelf = resolved.find((r) => r.id === id)!;

    deps.db.sqlite.exec("BEGIN");
    try {
      deps.db.sqlite
        .prepare(`
          INSERT INTO widget_instances (
            id, widget_id, title_override, x, y, w, h,
            mobile_order, frameless, admin_only, config_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          id,
          data.widgetId,
          data.titleOverride ?? null,
          placedSelf.x,
          placedSelf.y,
          placedSelf.w,
          placedSelf.h,
          mobileOrder,
          frameless ? 1 : 0,
          data.adminOnly ? 1 : 0,
          JSON.stringify(mergedConfig),
        );

      const updatePos = deps.db.sqlite.prepare(
        "UPDATE widget_instances SET x = ?, y = ?, w = ?, h = ? WHERE id = ?",
      );
      for (const rect of resolved) {
        if (rect.id === id) continue;
        updatePos.run(rect.x, rect.y, rect.w, rect.h, rect.id);
      }

      markBoardInitialized(deps.db.sqlite);
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    const instance = getWidgetInstance(deps.db.sqlite, id)!;
    const instances = listWidgetInstances(deps.db.sqlite, true);
    return c.json({ instance, instances }, 201);
  });

  router.patch("/instances/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    const existing = getWidgetInstance(deps.db.sqlite, id, { maskSecrets: false });
    if (!existing) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateWidgetInstanceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid instance update payload.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const patch = parsed.data;
    const { cols, step } = getGridOptions();
    const registryEntry = getWidgetRegistryEntry(deps.db.sqlite, existing.widgetId);
    const minW = Math.min(registryEntry?.manifest.defaultSize.minW ?? 1, cols);
    const minH = registryEntry?.manifest.defaultSize.minH ?? 1;
    const supportsFrameless = registryEntry?.manifest.supportsFrameless ?? true;

    const clamped = clampGridRect(
      {
        id,
        x: patch.x ?? existing.x,
        y: patch.y ?? existing.y,
        w: patch.w ?? existing.w,
        h: patch.h ?? existing.h,
        minW,
        minH,
      },
      cols,
      step,
    );

    const nextTitleOverride =
      patch.titleOverride === undefined
        ? existing.titleOverride
        : patch.titleOverride && patch.titleOverride.length > 0
          ? patch.titleOverride
          : null;
    const nextMobileOrder = patch.mobileOrder ?? existing.mobileOrder;
    const nextFrameless = supportsFrameless
      ? (patch.frameless ?? existing.frameless)
      : false;
    const nextAdminOnly = patch.adminOnly ?? existing.adminOnly;
    const nextConfig = patch.config
      ? encryptConfigSecrets(
          registryEntry?.manifest,
          patch.config,
          existing.config,
          deps.secretKey,
        )
      : existing.config;

    deps.db.sqlite
      .prepare(`
        UPDATE widget_instances
        SET title_override = ?,
            x = ?,
            y = ?,
            w = ?,
            h = ?,
            mobile_order = ?,
            frameless = ?,
            admin_only = ?,
            config_json = ?
        WHERE id = ?
      `)
      .run(
        nextTitleOverride,
        clamped.x,
        clamped.y,
        clamped.w,
        clamped.h,
        nextMobileOrder,
        nextFrameless ? 1 : 0,
        nextAdminOnly ? 1 : 0,
        JSON.stringify(nextConfig),
        id,
      );

    if (patch.config) {
      cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);
    }

    const updated = getWidgetInstance(deps.db.sqlite, id)!;
    return c.json({ instance: updated });
  });

  router.delete("/instances/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const existing = getWidgetInstance(deps.db.sqlite, id);
    if (!existing) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    deps.db.sqlite.prepare("DELETE FROM widget_instances WHERE id = ?").run(id);
    markBoardInitialized(deps.db.sqlite);
    cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);
    return c.json({ deleted: true, id });
  });

  router.post("/instances/:id/duplicate", requireAdmin(deps), (c) => {
    const sourceId = c.req.param("id");
    const source = getWidgetInstance(deps.db.sqlite, sourceId, { maskSecrets: false });
    if (!source) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    const { cols, step } = getGridOptions();
    const all = listWidgetInstances(deps.db.sqlite, true);
    const slot = findNextAvailablePosition(all, source.w, source.h, cols, step);
    const maxMobileOrder = all.reduce((acc, item) => Math.max(acc, item.mobileOrder), -1);
    const newId = crypto.randomUUID();

    deps.db.sqlite
      .prepare(`
        INSERT INTO widget_instances (
          id, widget_id, title_override, x, y, w, h,
          mobile_order, frameless, admin_only, config_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        newId,
        source.widgetId,
        source.titleOverride,
        slot.x,
        slot.y,
        slot.w,
        slot.h,
        maxMobileOrder + 1,
        source.frameless ? 1 : 0,
        source.adminOnly ? 1 : 0,
        JSON.stringify(source.config),
      );

    const instance = getWidgetInstance(deps.db.sqlite, newId)!;
    return c.json({ instance }, 201);
  });

  router.put("/layout", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = BatchUpdateLayoutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid layout batch payload.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { cols, step } = getGridOptions();
    const existingMap = new Map(
      listWidgetInstances(deps.db.sqlite, true).map((inst) => [inst.id, inst]),
    );
    const registryMap = new Map(
      listWidgetRegistry(deps.db.sqlite, true).map((entry) => [entry.id, entry]),
    );

    deps.db.sqlite.exec("BEGIN");
    try {
      const stmt = deps.db.sqlite.prepare(
        "UPDATE widget_instances SET x = ?, y = ?, w = ?, h = ?, mobile_order = ? WHERE id = ?",
      );

      for (const item of parsed.data.items) {
        const current = existingMap.get(item.id);
        if (!current) continue;
        const manifest = registryMap.get(current.widgetId)?.manifest;
        const clamped = clampGridRect(
          {
            id: item.id,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
            minW: Math.min(manifest?.defaultSize.minW ?? 1, cols),
            minH: manifest?.defaultSize.minH ?? 1,
          },
          cols,
          step,
        );
        stmt.run(
          clamped.x,
          clamped.y,
          clamped.w,
          clamped.h,
          item.mobileOrder ?? current.mobileOrder,
          item.id,
        );
      }

      markBoardInitialized(deps.db.sqlite);
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({ instances: listWidgetInstances(deps.db.sqlite, true) });
  });

  router.post("/preset", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = ApplyPresetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid preset name." },
        400,
      );
    }

    const preset = parsed.data.preset;
    const instances = applyLayoutPreset(deps.db.sqlite, preset);
    deps.db.updateGeneralSettings({ layoutPreset: preset });
    cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);

    return c.json({
      layoutPreset: preset,
      instances,
    });
  });

  // Saved Custom Layout Presets
  router.get("/presets", requireAdmin(deps), (c) => {
    return c.json({ presets: listCustomPresets(deps.db.sqlite) });
  });

  router.post("/presets", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateCustomPresetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid preset payload." },
        400,
      );
    }

    const settings = deps.db.getGeneralSettings();
    const preset = createCustomPresetFromBoard(deps.db.sqlite, {
      name: parsed.data.name,
      description: parsed.data.description,
      gridColumns: settings.gridColumns,
      subgridPositioning: settings.subgridPositioning,
    });

    return c.json({ preset, presets: listCustomPresets(deps.db.sqlite) }, 201);
  });

  router.patch("/presets/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateCustomPresetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid preset update." },
        400,
      );
    }

    const settings = deps.db.getGeneralSettings();
    const updated = updateCustomPreset(deps.db.sqlite, id, {
      ...parsed.data,
      gridColumns: settings.gridColumns,
      subgridPositioning: settings.subgridPositioning,
    });
    if (!updated) {
      return c.json({ error: "Custom preset not found." }, 404);
    }

    if (parsed.data.overwriteWithCurrent) {
      cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);
    }

    return c.json({ preset: updated, presets: listCustomPresets(deps.db.sqlite) });
  });

  router.post("/presets/:id/apply", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const result = applyCustomPreset(deps.db.sqlite, id);
    if (!result) {
      return c.json({ error: "Custom preset not found." }, 404);
    }

    const settings = deps.db.updateGeneralSettings({
      gridColumns: result.gridColumns,
      subgridPositioning: result.subgridPositioning,
    });
    cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);

    return c.json({
      preset: result.preset,
      instances: result.instances,
      settings,
    });
  });

  router.delete("/presets/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const deleted = deleteCustomPreset(deps.db.sqlite, id);
    if (!deleted) {
      return c.json({ error: "Custom preset not found." }, 404);
    }
    cleanupOrphanAudioUploads(deps.db.sqlite, deps.config.uploadsDir);
    return c.json({ deleted: true, id, presets: listCustomPresets(deps.db.sqlite) });
  });

  return router;
}
