import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "@hono/node-server/serve-static";
import { attachAuthContext, enforceSecureMode } from "./middleware/auth.js";
import { createAuthRouter } from "./routes/auth.js";
import { createBoardRouter } from "./routes/board.js";
import { createBookmarksRouter } from "./routes/bookmarks.js";
import { createNotesRouter } from "./routes/notes.js";
import { createProxyRouter } from "./routes/proxy.js";
import { createSearchRouter } from "./routes/search.js";
import { createSettingsRouter } from "./routes/settings.js";
import { createSystemRouter } from "./routes/system.js";
import { createThemesRouter } from "./routes/themes.js";
import { createUtilitiesRouter } from "./routes/utilities.js";
import { createWidgetsRouter } from "./routes/widgets.js";
import type { AppDependencies, AppEnv } from "./types.js";

export const APP_VERSION = "0.1.0";

const UPLOAD_MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".webm": "audio/webm",
  ".flac": "audio/flac",
};

const AUDIO_UPLOAD_EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".webm", ".flac"]);

export function createApp(deps: AppDependencies): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use(
    "/api/*",
    cors({
      origin: (origin) => {
        if (!origin) return "";
        return deps.config.corsOrigins.includes(origin) ? origin : "";
      },
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type"],
    }),
  );

  app.use("/api/*", attachAuthContext(deps));

  app.get("/api/health", (c) => {
    return c.json({
      status: "ok",
      version: APP_VERSION,
      demoMode: deps.config.demoMode,
    });
  });

  app.get("/api/uploads/:filename", enforceSecureMode(deps), (c) => {
    const filename = c.req.param("filename");
    if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes("..")) {
      return c.json({ error: "Invalid filename." }, 400);
    }

    const fullPath = path.join(deps.config.uploadsDir, filename);
    if (!existsSync(fullPath)) {
      return c.json({ error: "File not found." }, 404);
    }

    const ext = path.extname(filename).toLowerCase();
    const contentType = UPLOAD_MIME_TYPES[ext] ?? "application/octet-stream";
    const body = readFileSync(fullPath);

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    };

    if (ext === ".svg") {
      headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
    } else if (AUDIO_UPLOAD_EXTS.has(ext)) {
      headers["Content-Security-Policy"] = "default-src 'none'";
      headers["Accept-Ranges"] = "bytes";

      const rangeHeader = c.req.header("range");
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const total = body.length;
          let start = match[1] ? Number.parseInt(match[1], 10) : 0;
          let end = match[2] ? Number.parseInt(match[2], 10) : total - 1;
          if (!match[1] && match[2]) {
            const suffixLen = Number.parseInt(match[2], 10);
            start = Math.max(0, total - suffixLen);
            end = total - 1;
          }
          if (
            Number.isNaN(start) ||
            Number.isNaN(end) ||
            start < 0 ||
            end >= total ||
            start > end
          ) {
            return new Response(null, {
              status: 416,
              headers: { "Content-Range": `bytes */${total}` },
            });
          }
          const chunk = body.subarray(start, end + 1);
          return new Response(chunk, {
            status: 206,
            headers: {
              ...headers,
              "Content-Range": `bytes ${start}-${end}/${total}`,
              "Content-Length": String(chunk.length),
            },
          });
        }
      }
    }

    return new Response(body, { status: 200, headers });
  });

  app.route("/api/auth", createAuthRouter(deps));
  app.route("/api/settings", createSettingsRouter(deps));
  app.route("/api/themes", createThemesRouter(deps));
  app.route("/api/system", createSystemRouter(deps, APP_VERSION));
  app.route("/api/board", createBoardRouter(deps));
  app.route("/api/widgets/instances", createProxyRouter(deps));
  app.route("/api/widgets", createWidgetsRouter(deps));
  app.route("/api/bookmarks", createBookmarksRouter(deps));
  app.route("/api/search", createSearchRouter(deps));
  app.route("/api/notes", createNotesRouter(deps));
  app.route("/api/utilities", createUtilitiesRouter(deps));

  app.all("/api/*", (c) => c.json({ error: "API endpoint not found." }, 404));

  const distDir = deps.config.frontendDistDir;
  if (existsSync(distDir)) {
    const relativeDistRoot = path.relative(process.cwd(), distDir) || ".";
    app.use("/*", serveStatic({ root: relativeDistRoot }));

    const indexPath = path.join(distDir, "index.html");
    app.get("/*", (c) => {
      if (existsSync(indexPath)) {
        return c.html(readFileSync(indexPath, "utf8"));
      }
      return c.text("Frontend build not found.", 404);
    });
  }

  return app;
}
