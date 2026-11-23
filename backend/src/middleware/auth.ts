import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { generateSessionToken, hashSessionToken } from "../db/crypto.js";
import type { AppDependencies, AppEnv } from "../types.js";

export const SESSION_COOKIE_NAME = "blomboard_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000; // Refresh sliding expiry after 1 day

export function createSession(deps: AppDependencies, c: Context<AppEnv>): string {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  deps.db.sqlite
    .prepare(
      "INSERT INTO sessions (token_hash, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run(tokenHash, now, now, expiresAt);

  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    secure: deps.config.cookieSecure,
  });

  return tokenHash;
}

export function clearSession(deps: AppDependencies, c: Context<AppEnv>): void {
  const auth = c.get("auth");
  if (auth?.sessionHash) {
    deps.db.sqlite
      .prepare("DELETE FROM sessions WHERE token_hash = ?")
      .run(auth.sessionHash);
  }
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: deps.config.cookieSecure,
  });
}

export function attachAuthContext(deps: AppDependencies): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const rawToken = getCookie(c, SESSION_COOKIE_NAME);
    if (!rawToken) {
      c.set("auth", { authenticated: false, username: null, sessionHash: null });
      await next();
      return;
    }

    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();

    const sessionRow = deps.db.sqlite
      .prepare("SELECT token_hash, last_seen_at, expires_at FROM sessions WHERE token_hash = ?")
      .get(tokenHash) as { token_hash: string; last_seen_at: number; expires_at: number } | undefined;

    if (!sessionRow || sessionRow.expires_at <= now) {
      if (sessionRow) {
        deps.db.sqlite.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      }
      deleteCookie(c, SESSION_COOKIE_NAME, {
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
        secure: deps.config.cookieSecure,
      });
      c.set("auth", { authenticated: false, username: null, sessionHash: null });
      await next();
      return;
    }

    const userRow = deps.db.sqlite
      .prepare("SELECT username FROM admin_user WHERE id = 1")
      .get() as { username: string } | undefined;

    if (!userRow) {
      c.set("auth", { authenticated: false, username: null, sessionHash: null });
      await next();
      return;
    }

    if (now - sessionRow.last_seen_at > SESSION_REFRESH_INTERVAL_MS) {
      const nextExpiry = now + SESSION_TTL_MS;
      deps.db.sqlite
        .prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?")
        .run(now, nextExpiry, tokenHash);
      setCookie(c, SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: "Lax",
        path: "/",
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
        secure: deps.config.cookieSecure,
      });
    }

    c.set("auth", {
      authenticated: true,
      username: userRow.username,
      sessionHash: tokenHash,
    });
    await next();
  };
}

export function requireAdmin(deps: AppDependencies): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (deps.config.demoMode) {
      return c.json({ error: "Demo mode is enabled. Changes cannot be saved." }, 403);
    }
    const auth = c.get("auth");
    if (!auth?.authenticated) {
      return c.json({ error: "Admin authentication required." }, 401);
    }
    await next();
  };
}

export function enforceSecureMode(deps: AppDependencies): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!deps.db.isOnboarded()) {
      await next();
      return;
    }
    const settings = deps.db.getGeneralSettings();
    const auth = c.get("auth");
    if (settings.secureMode && !auth?.authenticated) {
      return c.json({ error: "Authentication required (Secure Mode is active)." }, 401);
    }
    await next();
  };
}
