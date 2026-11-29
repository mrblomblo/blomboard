import { Hono } from "hono";
import { UpdateGeneralSettingsSchema } from "@blomboard/shared";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import { cleanupOrphanWallpapers } from "../services/wallpaper.js";
import type { AppDependencies, AppEnv } from "../types.js";

export function createSettingsRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/", enforceSecureMode(deps), (c) => {
    return c.json({
      settings: deps.db.getGeneralSettings(),
      themes: deps.db.listThemes(),
    });
  });

  router.patch("/", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateGeneralSettingsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid settings payload.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const updated = deps.db.updateGeneralSettings(parsed.data);
    if (parsed.data.wallpaper) {
      cleanupOrphanWallpapers(deps.db.sqlite, deps.config.uploadsDir);
    }
    return c.json({
      settings: updated,
      themes: deps.db.listThemes(),
    });
  });

  return router;
}
