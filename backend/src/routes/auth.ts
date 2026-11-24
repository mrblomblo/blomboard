import { Hono } from "hono";
import {
  type AuthStatus,
  LoginRequestSchema,
  OnboardingRequestSchema,
} from "@blomboard/shared";
import { hashPassword, verifyPassword } from "../db/crypto.js";
import { applyLayoutPreset } from "../db/board.js";
import { clearSession, createSession } from "../middleware/auth.js";
import type { AppDependencies, AppEnv } from "../types.js";

function buildAuthStatus(
  deps: AppDependencies,
  authenticated: boolean,
  username: string | null,
): AuthStatus {
  const onboarded = deps.db.isOnboarded();
  const settings = deps.db.getGeneralSettings();
  return {
    onboarded,
    authenticated,
    username: authenticated ? username : null,
    secureMode: settings.secureMode,
    demoMode: deps.config.demoMode,
    siteTitle: settings.siteTitle,
    layoutPreset: settings.layoutPreset,
  };
}

export function createAuthRouter(deps: AppDependencies): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get("/status", (c) => {
    const auth = c.get("auth");
    return c.json(buildAuthStatus(deps, auth.authenticated, auth.username));
  });

  router.post("/onboarding", async (c) => {
    if (deps.config.demoMode) {
      return c.json({ error: "Onboarding is disabled in Demo Mode." }, 403);
    }
    if (deps.db.isOnboarded()) {
      return c.json({ error: "Blomboard has already been onboarded." }, 409);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = OnboardingRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid onboarding input.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { username, password, secureMode, layoutPreset, siteTitle } = parsed.data;
    const now = Date.now();
    const passwordHash = hashPassword(password);

    deps.db.sqlite.exec("BEGIN");
    try {
      deps.db.sqlite
        .prepare(
          "INSERT INTO admin_user (id, username, password_hash, created_at, updated_at) VALUES (1, ?, ?, ?, ?)",
        )
        .run(username, passwordHash, now, now);

      deps.db.updateGeneralSettings({
        siteTitle,
        secureMode,
        layoutPreset,
      });

      applyLayoutPreset(deps.db.sqlite, layoutPreset);
      deps.db.setOnboarded(true);
      deps.db.sqlite.exec("COMMIT");
    } catch (error) {
      deps.db.sqlite.exec("ROLLBACK");
      throw error;
    }

    createSession(deps, c);
    return c.json(buildAuthStatus(deps, true, username), 201);
  });

  router.post("/login", async (c) => {
    if (deps.config.demoMode) {
      return c.json({ error: "Admin login is disabled in Demo Mode." }, 403);
    }
    if (!deps.db.isOnboarded()) {
      return c.json({ error: "Complete onboarding before signing in." }, 400);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON request body." }, 400);
    }

    const parsed = LoginRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Username and password are required." },
        400,
      );
    }

    const userRow = deps.db.sqlite
      .prepare("SELECT username, password_hash FROM admin_user WHERE id = 1")
      .get() as { username: string; password_hash: string } | undefined;

    const usernameMatches =
      userRow !== undefined &&
      userRow.username.toLowerCase() === parsed.data.username.toLowerCase();

    const passwordValid = verifyPassword(
      parsed.data.password,
      usernameMatches ? userRow.password_hash : null,
    );

    if (!usernameMatches || !passwordValid) {
      return c.json({ error: "Invalid username or password." }, 401);
    }

    // Purge expired sessions on login
    deps.db.sqlite.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());

    createSession(deps, c);
    return c.json(buildAuthStatus(deps, true, userRow.username));
  });

  router.post("/logout", (c) => {
    clearSession(deps, c);
    return c.json(buildAuthStatus(deps, false, null));
  });

  return router;
}
