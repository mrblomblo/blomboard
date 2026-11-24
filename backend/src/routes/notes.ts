import crypto from "node:crypto";
import { Hono } from "hono";
import {
  type NoteData,
  type NoteSketchItem,
  NoteSketchItemSchema,
  type NoteTodoItem,
  NoteTodoItemSchema,
  UpdateNoteSchema,
} from "@blomboard/shared";
import { getWidgetInstance } from "../db/board.js";
import { enforceSecureMode, requireAdmin } from "../middleware/auth.js";
import { sanitizeSvg } from "../services/favicon.js";
import type { AppDependencies, AppEnv } from "../types.js";

interface NoteRow {
  id: string;
  instance_id: string;
  title: string;
  content: string;
  todos_json: string;
  sketches_json: string;
  updated_at: number;
}

function safeParseTodos(raw: string): NoteTodoItem[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => NoteTodoItemSchema.safeParse(item))
        .filter((r) => r.success)
        .map((r) => r.data);
    }
  } catch {
    // Fallback empty
  }
  return [];
}

function safeParseSketches(raw: string): NoteSketchItem[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => NoteSketchItemSchema.safeParse(item))
        .filter((r) => r.success)
        .map((r) => r.data);
    }
  } catch {
    // Fallback empty
  }
  return [];
}

function mapNoteRow(row: NoteRow): NoteData {
  return {
    instanceId: row.instance_id,
    title: row.title,
    content: row.content,
    todos: safeParseTodos(row.todos_json),
    sketches: safeParseSketches(row.sketches_json),
    updatedAt: row.updated_at,
  };
}

export function createNotesRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/:instanceId", enforceSecureMode(deps), (c) => {
    const instanceId = c.req.param("instanceId");
    const isAdmin = Boolean(c.get("auth")?.authenticated);
    const instance = getWidgetInstance(deps.db.sqlite, instanceId);

    if (!instance || (instance.adminOnly && !isAdmin)) {
      return c.json({ error: "Widget instance not found." }, 404);
    }

    const row = deps.db.sqlite
      .prepare(
        "SELECT id, instance_id, title, content, todos_json, sketches_json, updated_at FROM notes WHERE instance_id = ? LIMIT 1",
      )
      .get(instanceId) as NoteRow | undefined;

    if (!row) {
      const empty: NoteData = {
        instanceId,
        title: "",
        content: "",
        todos: [],
        sketches: [],
        updatedAt: 0,
      };
      return c.json({ note: empty });
    }

    return c.json({ note: mapNoteRow(row) });
  });

  router.put("/:instanceId", requireAdmin(deps), async (c) => {
    const instanceId = c.req.param("instanceId");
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

    const parsed = UpdateNoteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid note payload." },
        400,
      );
    }

    const existing = deps.db.sqlite
      .prepare(
        "SELECT id, instance_id, title, content, todos_json, sketches_json, updated_at FROM notes WHERE instance_id = ? LIMIT 1",
      )
      .get(instanceId) as NoteRow | undefined;

    const nextTitle = parsed.data.title ?? existing?.title ?? "";
    const nextContent = parsed.data.content ?? existing?.content ?? "";
    const nextTodos = parsed.data.todos ?? (existing ? safeParseTodos(existing.todos_json) : []);

    let nextSketches: NoteSketchItem[];
    if (parsed.data.sketches !== undefined) {
      nextSketches = [];
      for (const sketch of parsed.data.sketches) {
        const cleanSvg = sanitizeSvg(sketch.svg);
        if (!cleanSvg) {
          return c.json({ error: "Sketch contains invalid or unsafe SVG markup." }, 400);
        }
        nextSketches.push({
          ...sketch,
          svg: cleanSvg,
        });
      }
    } else {
      nextSketches = existing ? safeParseSketches(existing.sketches_json) : [];
    }

    const now = Date.now();
    if (existing) {
      deps.db.sqlite
        .prepare(
          "UPDATE notes SET title = ?, content = ?, todos_json = ?, sketches_json = ?, updated_at = ? WHERE id = ?",
        )
        .run(
          nextTitle,
          nextContent,
          JSON.stringify(nextTodos),
          JSON.stringify(nextSketches),
          now,
          existing.id,
        );
    } else {
      deps.db.sqlite
        .prepare(
          "INSERT INTO notes (id, instance_id, title, content, todos_json, sketches_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          crypto.randomUUID(),
          instanceId,
          nextTitle,
          nextContent,
          JSON.stringify(nextTodos),
          JSON.stringify(nextSketches),
          now,
        );
    }

    const updated: NoteData = {
      instanceId,
      title: nextTitle,
      content: nextContent,
      todos: nextTodos,
      sketches: nextSketches,
      updatedAt: now,
    };

    return c.json({ note: updated });
  });

  return router;
}
