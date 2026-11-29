import crypto from "node:crypto";
import { Hono } from "hono";
import {
  CreateThemeSchema,
  ThemeImportSchema,
  UpdateThemeSchema,
} from "@blomboard/shared";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import type { AppDependencies, AppEnv } from "../types.js";

function slugifyThemeId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = crypto.randomBytes(3).toString("hex");
  return `custom-${base || "theme"}-${suffix}`;
}

export function createThemesRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/", enforceSecureMode(deps), (c) => {
    return c.json({ themes: deps.db.listThemes() });
  });

  router.post("/", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateThemeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid theme payload." },
        400,
      );
    }

    const id = parsed.data.id ?? slugifyThemeId(parsed.data.name);
    const existing = deps.db.sqlite
      .prepare("SELECT id, is_builtin FROM themes WHERE id = ?")
      .get(id) as { id: string; is_builtin: number } | undefined;

    if (existing) {
      return c.json(
        {
          error:
            existing.is_builtin === 1
              ? `Cannot overwrite built-in theme '${id}'.`
              : `Theme ID '${id}' already exists.`,
        },
        400,
      );
    }

    deps.db.sqlite
      .prepare(
        "INSERT INTO themes (id, name, mode, is_builtin, variables_json) VALUES (?, ?, ?, 0, ?)",
      )
      .run(id, parsed.data.name, parsed.data.mode, JSON.stringify(parsed.data.variables));

    const themes = deps.db.listThemes();
    const theme = themes.find((t) => t.id === id)!;
    return c.json({ theme, themes }, 201);
  });

  router.post("/import", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid theme JSON." }, 400);
    }

    const parsed = ThemeImportSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid theme JSON format." },
        400,
      );
    }

    const id = slugifyThemeId(parsed.data.name);
    deps.db.sqlite
      .prepare(
        "INSERT INTO themes (id, name, mode, is_builtin, variables_json) VALUES (?, ?, ?, 0, ?)",
      )
      .run(id, parsed.data.name, parsed.data.mode, JSON.stringify(parsed.data.variables));

    const themes = deps.db.listThemes();
    const theme = themes.find((t) => t.id === id)!;
    return c.json({ theme, themes }, 201);
  });

  router.patch("/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    const existing = deps.db.sqlite
      .prepare("SELECT id, name, mode, is_builtin, variables_json FROM themes WHERE id = ?")
      .get(id) as
      | { id: string; name: string; mode: "light" | "dark"; is_builtin: number; variables_json: string }
      | undefined;

    if (!existing) {
      return c.json({ error: "Theme not found." }, 404);
    }
    if (existing.is_builtin === 1) {
      return c.json({ error: "Built-in themes cannot be edited directly. Clone it first." }, 400);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateThemeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid theme update payload." },
        400,
      );
    }

    const nextName = parsed.data.name ?? existing.name;
    const nextMode = parsed.data.mode ?? existing.mode;
    const nextVarsJson = parsed.data.variables
      ? JSON.stringify(parsed.data.variables)
      : existing.variables_json;

    deps.db.sqlite
      .prepare("UPDATE themes SET name = ?, mode = ?, variables_json = ? WHERE id = ?")
      .run(nextName, nextMode, nextVarsJson, id);

    const themes = deps.db.listThemes();
    const theme = themes.find((t) => t.id === id)!;
    return c.json({ theme, themes });
  });

  router.delete("/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const existing = deps.db.sqlite
      .prepare("SELECT id, is_builtin FROM themes WHERE id = ?")
      .get(id) as { id: string; is_builtin: number } | undefined;

    if (!existing) {
      return c.json({ error: "Theme not found." }, 404);
    }
    if (existing.is_builtin === 1) {
      return c.json({ error: "Built-in themes cannot be deleted." }, 400);
    }

    deps.db.sqlite.prepare("DELETE FROM themes WHERE id = ?").run(id);

    const currentSettings = deps.db.getGeneralSettings();
    const settings =
      currentSettings.activeThemeId === id
        ? deps.db.updateGeneralSettings({ activeThemeId: "autumn" })
        : currentSettings;

    return c.json({
      deleted: true,
      id,
      themes: deps.db.listThemes(),
      settings,
    });
  });

  return router;
}
