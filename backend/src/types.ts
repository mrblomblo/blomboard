import type { AppConfig } from "./config.js";
import type { BlomboardDB } from "./db/connection.js";

export interface AuthContext {
  authenticated: boolean;
  username: string | null;
  sessionHash: string | null;
}

export interface AppDependencies {
  db: BlomboardDB;
  config: AppConfig;
  secretKey: Buffer;
}

export interface AppEnv {
  Variables: {
    auth: AuthContext;
  };
}
