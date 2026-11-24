import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import {
  type Bookmark,
  type Category,
  CreateBookmarkSchema,
  CreateCategorySchema,
  exportNetscapeBookmarksHtml,
  FetchFaviconSchema,
  ImportBookmarksHtmlSchema,
  parseNetscapeBookmarksHtml,
  ReorderIdsSchema,
  UpdateBookmarkSchema,
  UpdateCategorySchema,
} from "@blomboard/shared";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import {
  cleanupOrphanUploads,
  fetchAndCacheFavicon,
  saveIconBuffer,
} from "../services/favicon.js";
import type { AppDependencies, AppEnv } from "../types.js";

function listCategories(db: DatabaseSync): Category[] {
  const rows = db
    .prepare("SELECT id, name, sort_order, is_hidden FROM categories ORDER BY sort_order ASC, name ASC")
    .all() as Array<{ id: string; name: string; sort_order: number; is_hidden: number }>;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order,
    isHidden: row.is_hidden === 1,
  }));
}

function listBookmarks(db: DatabaseSync): Bookmark[] {
  const rows = db
    .prepare(
      "SELECT id, name, url, icon_path, is_favorite, sort_order, created_at FROM bookmarks ORDER BY sort_order ASC, name ASC",
    )
    .all() as Array<{
    id: string;
    name: string;
    url: string;
    icon_path: string | null;
    is_favorite: number;
    sort_order: number;
    created_at: number;
  }>;

  const links = db
    .prepare("SELECT bookmark_id, category_id FROM bookmark_categories")
    .all() as Array<{ bookmark_id: string; category_id: string }>;

  const catMap = new Map<string, string[]>();
  for (const link of links) {
    const arr = catMap.get(link.bookmark_id) ?? [];
    arr.push(link.category_id);
    catMap.set(link.bookmark_id, arr);
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    url: row.url,
    iconPath: row.icon_path,
    isFavorite: row.is_favorite === 1,
    sortOrder: row.sort_order,
    categoryIds: catMap.get(row.id) ?? [],
    createdAt: row.created_at,
  }));
}

function getBookmark(db: DatabaseSync, id: string): Bookmark | null {
  return listBookmarks(db).find((b) => b.id === id) ?? null;
}

export function createBookmarksRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/", enforceSecureMode(deps), (c) => {
    const settings = deps.db.getGeneralSettings();
    return c.json({
      bookmarks: listBookmarks(deps.db.sqlite),
      categories: listCategories(deps.db.sqlite),
      sortMode: settings.bookmarkSortMode,
    });
  });

  // Categories
  router.post("/categories", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateCategorySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid category." }, 400);
    }

    const existing = deps.db.sqlite
      .prepare("SELECT id FROM categories WHERE lower(name) = lower(?)")
      .get(parsed.data.name) as { id: string } | undefined;
    if (existing) {
      return c.json({ error: "A category with that name already exists." }, 409);
    }

    const maxOrder = deps.db.sqlite
      .prepare("SELECT COALESCE(MAX(sort_order), -1) as m FROM categories")
      .get() as { m: number };

    const id = crypto.randomUUID();
    deps.db.sqlite
      .prepare("INSERT INTO categories (id, name, sort_order, is_hidden) VALUES (?, ?, ?, ?)")
      .run(id, parsed.data.name, maxOrder.m + 1, parsed.data.isHidden ? 1 : 0);

    const category = listCategories(deps.db.sqlite).find((cat) => cat.id === id)!;
    return c.json({ category }, 201);
  });

  router.patch("/categories/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    const existing = listCategories(deps.db.sqlite).find((cat) => cat.id === id);
    if (!existing) {
      return c.json({ error: "Category not found." }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateCategorySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid category update." }, 400);
    }

    if (parsed.data.name && parsed.data.name.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = deps.db.sqlite
        .prepare("SELECT id FROM categories WHERE lower(name) = lower(?) AND id != ?")
        .get(parsed.data.name, id);
      if (dup) {
        return c.json({ error: "A category with that name already exists." }, 409);
      }
    }

    deps.db.sqlite
      .prepare("UPDATE categories SET name = ?, sort_order = ?, is_hidden = ? WHERE id = ?")
      .run(
        parsed.data.name ?? existing.name,
        parsed.data.sortOrder ?? existing.sortOrder,
        (parsed.data.isHidden ?? existing.isHidden) ? 1 : 0,
        id,
      );

    const category = listCategories(deps.db.sqlite).find((cat) => cat.id === id)!;
    return c.json({ category });
  });

  router.delete("/categories/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const res = deps.db.sqlite.prepare("DELETE FROM categories WHERE id = ?").run(id);
    if (res.changes === 0) {
      return c.json({ error: "Category not found." }, 404);
    }
    return c.json({ deleted: true, id });
  });

  router.put("/categories/reorder", requireAdmin(deps), async (c) => {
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
      const stmt = deps.db.sqlite.prepare("UPDATE categories SET sort_order = ? WHERE id = ?");
      parsed.data.ids.forEach((catId, index) => {
        stmt.run(index, catId);
      });
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({ categories: listCategories(deps.db.sqlite) });
  });

  // Favicons & custom icon upload
  router.post("/fetch-favicon", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = FetchFaviconSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid URL." }, 400);
    }

    const iconPath = await fetchAndCacheFavicon(deps.config.uploadsDir, parsed.data.url);
    if (!iconPath) {
      return c.json({ error: "Could not find a favicon for that URL." }, 404);
    }
    return c.json({ iconPath });
  });

  router.post("/upload-icon", requireAdmin(deps), async (c) => {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json({ error: "Expected multipart/form-data upload." }, 400);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "Missing 'file' upload field." }, 400);
    }

    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const iconPath = saveIconBuffer(deps.config.uploadsDir, buf, file.type, file.name);
      return c.json({ iconPath }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid icon file." }, 400);
    }
  });

  // Import & Export Netscape Bookmark HTML
  router.post("/import", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = ImportBookmarksHtmlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid import payload." }, 400);
    }

    const entries = parseNetscapeBookmarksHtml(parsed.data.html);
    if (entries.length === 0) {
      return c.json({ error: "No valid http/https bookmarks found in that HTML file." }, 400);
    }

    const existingCats = new Map(
      listCategories(deps.db.sqlite).map((cat) => [cat.name.toLowerCase(), cat.id]),
    );
    const existingUrls = new Set(
      listBookmarks(deps.db.sqlite).map((bm) => bm.url.toLowerCase()),
    );

    let maxCatOrder = (
      deps.db.sqlite
        .prepare("SELECT COALESCE(MAX(sort_order), -1) as m FROM categories")
        .get() as { m: number }
    ).m;
    let maxBmOrder = (
      deps.db.sqlite
        .prepare("SELECT COALESCE(MAX(sort_order), -1) as m FROM bookmarks")
        .get() as { m: number }
    ).m;

    let importedCategories = 0;
    let importedBookmarks = 0;
    const now = Date.now();

    deps.db.sqlite.exec("BEGIN");
    try {
      const insertCat = deps.db.sqlite.prepare(
        "INSERT INTO categories (id, name, sort_order, is_hidden) VALUES (?, ?, ?, 0)",
      );
      const insertBm = deps.db.sqlite.prepare(
        "INSERT INTO bookmarks (id, name, url, icon_path, is_favorite, sort_order, created_at) VALUES (?, ?, ?, NULL, 0, ?, ?)",
      );
      const insertLink = deps.db.sqlite.prepare(
        "INSERT OR IGNORE INTO bookmark_categories (bookmark_id, category_id) VALUES (?, ?)",
      );

      for (const entry of entries) {
        let catId: string | null = null;
        if (entry.categoryName) {
          const key = entry.categoryName.toLowerCase();
          catId = existingCats.get(key) ?? null;
          if (!catId) {
            catId = crypto.randomUUID();
            maxCatOrder += 1;
            insertCat.run(catId, entry.categoryName, maxCatOrder);
            existingCats.set(key, catId);
            importedCategories += 1;
          }
        }

        if (existingUrls.has(entry.url.toLowerCase())) continue;
        existingUrls.add(entry.url.toLowerCase());

        const bmId = crypto.randomUUID();
        maxBmOrder += 1;
        insertBm.run(bmId, entry.name, entry.url, maxBmOrder, now);
        if (catId) {
          insertLink.run(bmId, catId);
        }
        importedBookmarks += 1;
      }

      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({
      importedBookmarks,
      importedCategories,
      bookmarks: listBookmarks(deps.db.sqlite),
      categories: listCategories(deps.db.sqlite),
    });
  });

  router.get("/export", enforceSecureMode(deps), (c) => {
    const html = exportNetscapeBookmarksHtml(
      listBookmarks(deps.db.sqlite),
      listCategories(deps.db.sqlite),
    );
    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": 'attachment; filename="blomboard-bookmarks.html"',
      },
    });
  });

  // Bookmarks CRUD & Reorder
  router.put("/reorder", requireAdmin(deps), async (c) => {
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
      const stmt = deps.db.sqlite.prepare("UPDATE bookmarks SET sort_order = ? WHERE id = ?");
      parsed.data.ids.forEach((bmId, index) => {
        stmt.run(index, bmId);
      });
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({ bookmarks: listBookmarks(deps.db.sqlite) });
  });

  router.post("/", requireAdmin(deps), async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = CreateBookmarkSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid bookmark." }, 400);
    }

    let iconPath = parsed.data.iconPath ?? null;
    if (!iconPath && parsed.data.fetchFavicon) {
      iconPath = await fetchAndCacheFavicon(deps.config.uploadsDir, parsed.data.url);
    }

    const validCats = new Set(listCategories(deps.db.sqlite).map((cat) => cat.id));
    const catIds = (parsed.data.categoryIds ?? []).filter((id) => validCats.has(id));

    const maxOrder = deps.db.sqlite
      .prepare("SELECT COALESCE(MAX(sort_order), -1) as m FROM bookmarks")
      .get() as { m: number };

    const id = crypto.randomUUID();
    const now = Date.now();

    deps.db.sqlite.exec("BEGIN");
    try {
      deps.db.sqlite
        .prepare(
          "INSERT INTO bookmarks (id, name, url, icon_path, is_favorite, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          id,
          parsed.data.name,
          parsed.data.url,
          iconPath,
          parsed.data.isFavorite ? 1 : 0,
          maxOrder.m + 1,
          now,
        );

      const linkStmt = deps.db.sqlite.prepare(
        "INSERT OR IGNORE INTO bookmark_categories (bookmark_id, category_id) VALUES (?, ?)",
      );
      for (const catId of catIds) {
        linkStmt.run(id, catId);
      }

      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    return c.json({ bookmark: getBookmark(deps.db.sqlite, id)! }, 201);
  });

  router.patch("/:id", requireAdmin(deps), async (c) => {
    const id = c.req.param("id");
    const existing = getBookmark(deps.db.sqlite, id);
    if (!existing) {
      return c.json({ error: "Bookmark not found." }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = UpdateBookmarkSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid bookmark update." }, 400);
    }

    const nextIconPath =
      parsed.data.iconPath === undefined ? existing.iconPath : parsed.data.iconPath;

    deps.db.sqlite.exec("BEGIN");
    try {
      deps.db.sqlite
        .prepare(
          "UPDATE bookmarks SET name = ?, url = ?, icon_path = ?, is_favorite = ?, sort_order = ? WHERE id = ?",
        )
        .run(
          parsed.data.name ?? existing.name,
          parsed.data.url ?? existing.url,
          nextIconPath,
          (parsed.data.isFavorite ?? existing.isFavorite) ? 1 : 0,
          parsed.data.sortOrder ?? existing.sortOrder,
          id,
        );

      if (parsed.data.categoryIds !== undefined) {
        const validCats = new Set(listCategories(deps.db.sqlite).map((cat) => cat.id));
        const catIds = parsed.data.categoryIds.filter((cid) => validCats.has(cid));
        deps.db.sqlite.prepare("DELETE FROM bookmark_categories WHERE bookmark_id = ?").run(id);
        const linkStmt = deps.db.sqlite.prepare(
          "INSERT OR IGNORE INTO bookmark_categories (bookmark_id, category_id) VALUES (?, ?)",
        );
        for (const catId of catIds) {
          linkStmt.run(id, catId);
        }
      }

      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    if (nextIconPath !== existing.iconPath) {
      cleanupOrphanUploads(deps.db.sqlite, deps.config.uploadsDir);
    }

    return c.json({ bookmark: getBookmark(deps.db.sqlite, id)! });
  });

  router.delete("/:id", requireAdmin(deps), (c) => {
    const id = c.req.param("id");
    const res = deps.db.sqlite.prepare("DELETE FROM bookmarks WHERE id = ?").run(id);
    if (res.changes === 0) {
      return c.json({ error: "Bookmark not found." }, 404);
    }

    cleanupOrphanUploads(deps.db.sqlite, deps.config.uploadsDir);
    return c.json({ deleted: true, id });
  });

  return router;
}
