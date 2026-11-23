import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../..");

export interface AppConfig {
  host: string;
  port: number;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  widgetsDir: string;
  frontendDistDir: string;
  secretKeyEnv: string | undefined;
  cookieSecure: boolean;
  demoMode: boolean;
  corsOrigins: string[];
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return fallback;
}

export function loadConfig(): AppConfig {
  const envFile = path.join(REPO_ROOT, ".env");
  if (existsSync(envFile) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(envFile);
    } catch {
      // Ignore malformed optional .env file and fall back to process.env
    }
  }

  const host = process.env.HOST?.trim() || "127.0.0.1";
  const rawPort = Number(process.env.PORT ?? 7850);
  if (!Number.isInteger(rawPort) || rawPort <= 0 || rawPort > 65535) {
    throw new Error(`Invalid PORT value: ${process.env.PORT}`);
  }

  const rawDataDir = process.env.DATA_DIR?.trim() || "./data";
  const dataDir = path.isAbsolute(rawDataDir)
    ? rawDataDir
    : path.resolve(REPO_ROOT, rawDataDir);

  const demoMode = parseBool(process.env.DEMO_MODE, false);
  const dbPath = demoMode ? ":memory:" : path.join(dataDir, "blomboard.db");

  const corsOrigins = (process.env.CORS_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    host,
    port: rawPort,
    dataDir,
    dbPath,
    uploadsDir: path.join(dataDir, "uploads"),
    widgetsDir: path.join(dataDir, "widgets"),
    frontendDistDir: path.join(REPO_ROOT, "frontend", "dist"),
    secretKeyEnv: process.env.BLOMBOARD_SECRET_KEY?.trim() || undefined,
    cookieSecure: parseBool(process.env.COOKIE_SECURE, false),
    demoMode,
    corsOrigins,
  };
}
