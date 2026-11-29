import { existsSync, mkdirSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/connection.js";
import { loadOrCreateSecretKey } from "./db/crypto.js";
import { cleanupOrphanAudioUploads } from "./services/audioUpload.js";
import { cleanupOrphanUploads } from "./services/favicon.js";
import { cleanupOrphanWallpapers } from "./services/wallpaper.js";

function main(): void {
  const config = loadConfig();

  if (!config.demoMode) {
    mkdirSync(config.dataDir, { recursive: true });
    mkdirSync(config.uploadsDir, { recursive: true });
    mkdirSync(config.widgetsDir, { recursive: true });
  }

  const secretKey = config.demoMode
    ? loadOrCreateSecretKey(config.dataDir, "blomboard-demo-ephemeral-key")
    : loadOrCreateSecretKey(config.dataDir, config.secretKeyEnv);

  const db = openDatabase(config.dbPath);

  if (!config.demoMode) {
    cleanupOrphanUploads(db.sqlite, config.uploadsDir);
    cleanupOrphanAudioUploads(db.sqlite, config.uploadsDir);
    cleanupOrphanWallpapers(db.sqlite, config.uploadsDir);
  }

  if (config.demoMode && !db.isOnboarded()) {
    db.updateGeneralSettings({
      siteTitle: "Blomboard (Demo)",
      secureMode: false,
      layoutPreset: "minimal",
    });
    db.setOnboarded(true);
  }

  const app = createApp({ db, config, secretKey });

  const server = serve(
    {
      fetch: app.fetch,
      hostname: config.host,
      port: config.port,
    },
    (info) => {
      console.log(`Blomboard listening on http://${info.address}:${info.port}`);
      if (!existsSync(config.frontendDistDir)) {
        console.log(
          "No frontend/dist build found. Run the Vite dev server (npm run dev:frontend) or build first (npm run build).",
        );
      }
      if (config.demoMode) {
        console.log("Running in DEMO_MODE (ephemeral in-memory storage; mutations disabled).");
      }
    },
  );

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Shutting down Blomboard (${signal})...`);
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => {
      db.close();
      process.exit(0);
    }, 5000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();
