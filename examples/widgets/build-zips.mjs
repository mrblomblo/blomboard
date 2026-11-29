import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createZipBuffer } from "../../backend/dist/services/zip.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "zips");
mkdirSync(outDir, { recursive: true });

function collect(dir, prefix = "", customZipId = "") {
  const entries = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const st = statSync(full);
    if (st.isDirectory()) {
      entries.push(...collect(full, rel, customZipId));
    } else if (st.isFile()) {
      if (customZipId && name === "widget.json") {
        const parsed = JSON.parse(readFileSync(full, "utf8"));
        parsed.id = customZipId;
        parsed.category = "custom";
        entries.push({ name: rel, content: Buffer.from(`${JSON.stringify(parsed, null, 2)}\n`, "utf8") });
      } else {
        entries.push({ name: rel, content: readFileSync(full) });
      }
    }
  }
  return entries;
}

const packages = [
  // Wrap pomodoro-focus in a top-level folder to exercise wrapper-folder stripping on upload
  { dir: "pomodoro-focus", out: "pomodoro-focus.zip", wrapper: "pomodoro-focus-v1", customId: "custom.pomodoro-focus" },
  { dir: "github-radar", out: "github-radar.zip", wrapper: "", customId: "custom.github-radar" },
  { dir: "hn-pulse", out: "hn-pulse.zip", wrapper: "", customId: "custom.hn-pulse" },
  { dir: "api-webhook-runner", out: "api-webhook-runner.zip", wrapper: "", customId: "custom.api-webhook-runner" },
];

for (const pkg of packages) {
  const entries = collect(path.join(__dirname, pkg.dir), pkg.wrapper, pkg.customId);
  const zip = createZipBuffer(entries);
  const dest = path.join(outDir, pkg.out);
  writeFileSync(dest, zip);
  console.log(`Built ${path.relative(process.cwd(), dest)} (${zip.length} bytes, ${entries.length} files)`);
}
