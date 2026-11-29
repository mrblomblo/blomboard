import { Hono } from "hono";
import { requireAdmin } from "../middleware/auth.js";
import { createBackupZip, restoreBackupZip } from "../services/backup.js";
import { cleanupOrphanWallpapers, saveWallpaperBuffer } from "../services/wallpaper.js";
import type { AppDependencies, AppEnv } from "../types.js";

export function createSystemRouter(deps: AppDependencies, appVersion: string): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  // Wallpaper upload & orphan cleanup
  router.post("/wallpaper", requireAdmin(deps), async (c) => {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json({ error: "Expected multipart form data with a 'file' field." }, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "Wallpaper image file is required." }, 400);
    }

    try {
      cleanupOrphanWallpapers(deps.db.sqlite, deps.config.uploadsDir, { minAgeMs: 60_000 });
      const buf = Buffer.from(await file.arrayBuffer());
      const saved = saveWallpaperBuffer(deps.config.uploadsDir, buf);
      return c.json(saved, 201);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to upload wallpaper." },
        400,
      );
    }
  });

  router.post("/wallpaper/cleanup", requireAdmin(deps), (c) => {
    const deleted = cleanupOrphanWallpapers(deps.db.sqlite, deps.config.uploadsDir);
    return c.json({ deleted });
  });

  // WAL-safe full .zip backup
  router.get("/backup", requireAdmin(deps), (c) => {
    try {
      const backup = createBackupZip(deps.db, deps.config, appVersion);
      return new Response(new Uint8Array(backup.buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${backup.filename}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to create backup archive." },
        500,
      );
    }
  });

  // Atomic restore from .zip backup
  router.post("/restore", requireAdmin(deps), async (c) => {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json({ error: "Expected multipart form data with a 'file' field." }, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "Backup .zip file is required." }, 400);
    }

    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const summary = restoreBackupZip(deps.db, deps.config, buf);
      return c.json({
        restored: true,
        summary,
        settings: deps.db.getGeneralSettings(),
        themes: deps.db.listThemes(),
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to restore backup archive." },
        400,
      );
    }
  });

  return router;
}
