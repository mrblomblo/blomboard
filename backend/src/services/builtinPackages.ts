import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { type WidgetManifest, WidgetManifestSchema } from "@blomboard/shared";
import { REPO_ROOT } from "../config.js";
import { sanitizeArchiveEntryPath } from "./zip.js";

export interface BuiltinPackageWidget {
  manifest: WidgetManifest;
  dir: string;
}

export function getDefaultBuiltinWidgetsDir(): string {
  return path.join(REPO_ROOT, "examples", "widgets");
}

/**
 * Discovers all packaged built-in widgets located under examples/widgets/<folder>/widget.json.
 * Any valid widget folder added there is automatically registered as a built-in widget on startup.
 */
export function discoverBuiltinPackageWidgets(
  rootDir: string = getDefaultBuiltinWidgetsDir(),
): BuiltinPackageWidget[] {
  if (!existsSync(rootDir)) return [];

  const found: BuiltinPackageWidget[] = [];
  for (const entry of readdirSync(rootDir).sort()) {
    if (entry === "zips" || entry.startsWith(".")) continue;
    const dir = path.join(rootDir, entry);
    let st;
    try {
      st = statSync(dir);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;

    const manifestPath = path.join(dir, "widget.json");
    if (!existsSync(manifestPath)) continue;

    try {
      const raw = JSON.parse(readFileSync(manifestPath, "utf8"));
      const parsed = WidgetManifestSchema.safeParse(raw);
      if (!parsed.success) continue;
      found.push({ manifest: parsed.data, dir });
    } catch {
      // Skip malformed example widget folder
    }
  }

  return found;
}

export function findBuiltinPackageWidget(
  widgetId: string,
  rootDir: string = getDefaultBuiltinWidgetsDir(),
): BuiltinPackageWidget | null {
  const packages = discoverBuiltinPackageWidgets(rootDir);
  return packages.find((pkg) => pkg.manifest.id === widgetId) ?? null;
}

export function resolveBuiltinPackageAssetPath(
  widgetId: string,
  relPath: string,
  rootDir: string = getDefaultBuiltinWidgetsDir(),
): string | null {
  const pkg = findBuiltinPackageWidget(widgetId, rootDir);
  if (!pkg) return null;

  const safeRel = sanitizeArchiveEntryPath(relPath);
  if (!safeRel) {
    throw new Error("Asset path is required.");
  }

  const baseDir = path.resolve(pkg.dir);
  const resolved = path.resolve(baseDir, safeRel);
  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    throw new Error("Asset path escapes widget directory.");
  }
  return resolved;
}
