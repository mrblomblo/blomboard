import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "@hono/node-server/serve-static";
import { attachAuthContext } from "./middleware/auth.js";
import { createAuthRouter } from "./routes/auth.js";
import { createSettingsRouter } from "./routes/settings.js";
import type { AppDependencies, AppEnv } from "./types.js";

export const APP_VERSION = "0.1.0";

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

  app.route("/api/auth", createAuthRouter(deps));
  app.route("/api/settings", createSettingsRouter(deps));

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
