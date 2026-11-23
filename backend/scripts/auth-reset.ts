import readline from "node:readline";
import { PasswordSchema, UsernameSchema } from "@blomboard/shared";
import { loadConfig } from "../src/config.js";
import { openDatabase } from "../src/db/connection.js";
import { hashPassword } from "../src/db/crypto.js";

function parseArgs(argv: string[]): {
  username?: string;
  password?: string;
  resetPasswordInteractive: boolean;
  invalidateSessions: boolean;
} {
  let username: string | undefined;
  let password: string | undefined;
  let resetPasswordInteractive = false;
  let invalidateSessions = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--username" && argv[i + 1]) {
      username = argv[++i];
    } else if (arg === "--password" && argv[i + 1]) {
      password = argv[++i];
    } else if (arg === "--reset-password") {
      resetPasswordInteractive = true;
    } else if (arg === "--invalidate-sessions") {
      invalidateSessions = true;
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }
  }

  return { username, password, resetPasswordInteractive, invalidateSessions };
}

function printUsage(): void {
  console.log(`Usage: npm run auth:reset -- [options]

Options:
  --username <name>        Set a new admin username (1-50 characters)
  --password <pass>        Set a new admin password non-interactively (6-50 characters)
  --reset-password         Prompt interactively for a new password (masked)
  --invalidate-sessions    Sign out all existing admin sessions
  -h, --help               Show this help message
`);
}

function promptHidden(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error("Interactive password prompt requires a TTY. Use --password instead."));
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const stdin = process.stdin;
    let value = "";
    process.stdout.write(promptText);
    stdin.setRawMode(true);
    stdin.resume();

    const onData = (chunk: Buffer) => {
      const char = chunk.toString("utf8");
      if (char === "\r" || char === "\n") {
        stdin.setRawMode(false);
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        rl.close();
        resolve(value);
      } else if (char === "\u0003") {
        stdin.setRawMode(false);
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        rl.close();
        process.exit(130);
      } else if (char === "\u007f" || char === "\b") {
        if (value.length > 0) {
          value = value.slice(0, -1);
        }
      } else {
        value += char;
      }
    };

    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.username && !args.password && !args.resetPasswordInteractive && !args.invalidateSessions) {
    printUsage();
    process.exit(1);
  }

  let nextPassword = args.password;
  if (args.resetPasswordInteractive) {
    const first = await promptHidden("New admin password: ");
    const second = await promptHidden("Confirm new admin password: ");
    if (first !== second) {
      console.error("Error: Passwords do not match.");
      process.exit(1);
    }
    nextPassword = first;
  }

  if (args.username !== undefined) {
    const res = UsernameSchema.safeParse(args.username);
    if (!res.success) {
      console.error(`Error: ${res.error.issues[0]?.message}`);
      process.exit(1);
    }
  }

  if (nextPassword !== undefined) {
    const res = PasswordSchema.safeParse(nextPassword);
    if (!res.success) {
      console.error(`Error: ${res.error.issues[0]?.message}`);
      process.exit(1);
    }
  }

  const config = loadConfig();
  if (config.demoMode) {
    console.error("Error: Cannot reset credentials while DEMO_MODE is active.");
    process.exit(1);
  }

  const db = openDatabase(config.dbPath);
  try {
    const existing = db.sqlite
      .prepare("SELECT username FROM admin_user WHERE id = 1")
      .get() as { username: string } | undefined;

    if (!existing) {
      console.error("Error: No admin account exists yet. Complete web onboarding first.");
      process.exit(1);
    }

    const now = Date.now();
    if (args.username !== undefined && nextPassword !== undefined) {
      db.sqlite
        .prepare("UPDATE admin_user SET username = ?, password_hash = ?, updated_at = ? WHERE id = 1")
        .run(args.username.trim(), hashPassword(nextPassword), now);
      console.log(`Updated admin username to "${args.username.trim()}" and reset password.`);
    } else if (args.username !== undefined) {
      db.sqlite
        .prepare("UPDATE admin_user SET username = ?, updated_at = ? WHERE id = 1")
        .run(args.username.trim(), now);
      console.log(`Updated admin username to "${args.username.trim()}".`);
    } else if (nextPassword !== undefined) {
      db.sqlite
        .prepare("UPDATE admin_user SET password_hash = ?, updated_at = ? WHERE id = 1")
        .run(hashPassword(nextPassword), now);
      console.log("Reset admin password.");
    }

    if (args.invalidateSessions) {
      db.sqlite.prepare("DELETE FROM sessions").run();
      console.log("Invalidated all existing admin sessions.");
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
