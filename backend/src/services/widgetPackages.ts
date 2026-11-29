import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  type CreateNoCodeWidgetRequest,
  type SaveWidgetFilesRequest,
  type WidgetFilesPayload,
  type WidgetManifest,
  WidgetManifestSchema,
  type WidgetPermissionReview,
  type WidgetRegistryEntry,
  type WidgetSource,
} from "@blomboard/shared";
import { getWidgetRegistryEntry } from "../db/board.js";
import { findBuiltinPackageWidget } from "./builtinPackages.js";
import { validateProxyUrl } from "./ssrf.js";
import { createZipBuffer, readZipEntries, sanitizeArchiveEntryPath, type ZipEntryOutput } from "./zip.js";

const ALLOWED_EXTENSIONS = new Set([
  ".json",
  ".js",
  ".mjs",
  ".css",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".txt",
  ".md",
]);

const WIDGET_ASSET_MIME: Record<string, string> = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const FETCH_TIMEOUT_MS = 10_000;
const MAX_REMOTE_ZIP_BYTES = 5 * 1024 * 1024;
const MAX_REMOTE_TEXT_BYTES = 512 * 1024;

export function getWidgetAssetMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return WIDGET_ASSET_MIME[ext] ?? "application/octet-stream";
}

function assertValidWidgetId(widgetId: string): void {
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(widgetId) || widgetId.includes("..")) {
    throw new Error("Invalid widget ID.");
  }
}

export function resolveWidgetAssetPath(
  widgetsDir: string,
  widgetId: string,
  relPath: string,
): string {
  assertValidWidgetId(widgetId);
  const safeRel = sanitizeArchiveEntryPath(relPath);
  if (!safeRel) {
    throw new Error("Asset path is required.");
  }
  const baseDir = path.resolve(widgetsDir, widgetId);
  const resolved = path.resolve(baseDir, safeRel);
  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    throw new Error("Asset path escapes widget directory.");
  }
  return resolved;
}

/**
 * Strips a single top-level wrapper folder (e.g. GitHub repo zip "repo-main/widget.json")
 * when widget.json is located one directory down.
 */
function normalizeZipEntries(rawEntries: ZipEntryOutput[]): ZipEntryOutput[] {
  const hasRootManifest = rawEntries.some((e) => e.name === "widget.json");
  if (hasRootManifest) return rawEntries;

  const nestedManifest = rawEntries.find((e) => /^[^/]+\/widget\.json$/.test(e.name));
  if (!nestedManifest) return rawEntries;

  const prefix = `${nestedManifest.name.split("/")[0]}/`;
  return rawEntries
    .filter((e) => e.name.startsWith(prefix))
    .map((e) => ({
      name: e.name.slice(prefix.length),
      content: e.content,
    }))
    .filter((e) => e.name.length > 0);
}

function parseManifestFromEntries(entries: ZipEntryOutput[]): WidgetManifest {
  const manifestEntry = entries.find((e) => e.name === "widget.json");
  if (!manifestEntry) {
    throw new Error("Widget package is missing a root 'widget.json' manifest.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(manifestEntry.content.toString("utf8"));
  } catch {
    throw new Error("widget.json contains invalid JSON.");
  }

  const parsed = WidgetManifestSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error(`Invalid widget.json: ${parsed.error.issues[0]?.message ?? "validation failed"}`);
  }

  const manifest = parsed.data;
  if (manifest.renderer === "module") {
    const entryFile = sanitizeArchiveEntryPath(manifest.entry ?? "index.js");
    if (!entries.some((e) => e.name === entryFile)) {
      throw new Error(`Module widget declares entry '${entryFile}', which is missing from the package.`);
    }
  }

  return manifest;
}

function writeWidgetFilesToDisk(
  widgetsDir: string,
  widgetId: string,
  entries: Array<{ name: string; content: Buffer | string }>,
): void {
  assertValidWidgetId(widgetId);
  const targetDir = path.resolve(widgetsDir, widgetId);
  mkdirSync(widgetsDir, { recursive: true });

  // Clean existing custom widget files before writing new version
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }
  mkdirSync(targetDir, { recursive: true });

  for (const entry of entries) {
    const safeRel = sanitizeArchiveEntryPath(entry.name);
    if (!safeRel) continue;
    const ext = path.extname(safeRel).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      continue;
    }
    const fullPath = resolveWidgetAssetPath(widgetsDir, widgetId, safeRel);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, entry.content);
  }
}

function upsertCustomWidgetRegistry(
  db: DatabaseSync,
  manifest: WidgetManifest,
  source: WidgetSource,
  sourceUrl: string | null,
): WidgetRegistryEntry {
  const existing = getWidgetRegistryEntry(db, manifest.id);
  if (existing && existing.source === "builtin") {
    throw new Error(`Cannot overwrite built-in widget '${manifest.id}'. Choose a different widget ID.`);
  }

  const now = Date.now();
  db.prepare(`
    INSERT INTO widgets_registry (id, source, manifest_json, version, enabled, source_url, installed_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      source = excluded.source,
      manifest_json = excluded.manifest_json,
      version = excluded.version,
      source_url = excluded.source_url,
      installed_at = excluded.installed_at
  `).run(manifest.id, source, JSON.stringify(manifest), manifest.version, sourceUrl, now);

  return getWidgetRegistryEntry(db, manifest.id)!;
}

export function buildPermissionReview(
  db: DatabaseSync,
  manifest: WidgetManifest,
  resolvedSourceType: "manifest" | "zip",
  resolvedUrl: string,
): WidgetPermissionReview {
  const existing = getWidgetRegistryEntry(db, manifest.id);
  const domains = new Set<string>();
  let usesBaseUrl = false;

  for (const rule of manifest.proxyRules) {
    if (rule.url) {
      try {
        domains.add(new URL(rule.url).host);
      } catch {
        domains.add(rule.url);
      }
    } else {
      usesBaseUrl = true;
    }
  }
  if (usesBaseUrl) {
    domains.add("User-configured widget URL");
  }

  const usesSecrets =
    Object.values(manifest.configSchema).some((f) => f.type === "secret") ||
    manifest.proxyRules.some((r) => r.auth === "secret");

  return {
    manifest,
    resolvedSourceType,
    resolvedUrl,
    alreadyInstalled: Boolean(existing),
    isBuiltinConflict: existing?.source === "builtin",
    permissions: {
      renderer: manifest.renderer,
      executesJavaScript: manifest.renderer === "module",
      proxyDomains: Array.from(domains),
      usesSecrets,
      proxyRules: manifest.proxyRules,
    },
  };
}

/**
 * Flow 1: Install or update a custom widget from a .zip package buffer.
 */
export function installWidgetFromZip(
  db: DatabaseSync,
  widgetsDir: string,
  zipBuffer: Buffer,
  source: WidgetSource = "zip",
  sourceUrl: string | null = null,
): WidgetRegistryEntry {
  const rawEntries = readZipEntries(zipBuffer);
  const entries = normalizeZipEntries(rawEntries);
  const manifest = parseManifestFromEntries(entries);

  const normalizedManifest: WidgetManifest = {
    ...manifest,
    entry: manifest.renderer === "module" ? (manifest.entry ?? "index.js") : manifest.entry,
  };

  const entrySet = entries.filter((e) => e.name !== "widget.json");
  entrySet.unshift({
    name: "widget.json",
    content: Buffer.from(`${JSON.stringify(normalizedManifest, null, 2)}\n`, "utf8"),
  });

  writeWidgetFilesToDisk(widgetsDir, normalizedManifest.id, entrySet);
  return upsertCustomWidgetRegistry(db, normalizedManifest, source, sourceUrl);
}

async function fetchBufferWithLimit(
  url: string,
  maxBytes: number,
  fetcher: typeof fetch,
): Promise<Buffer> {
  validateProxyUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetcher(url, {
      redirect: "follow",
      headers: { "User-Agent": "Blomboard/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Remote server returned HTTP ${res.status} for ${url}.`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new Error(`Remote resource exceeds size limit (${Math.round(maxBytes / 1024)} KB).`);
    }
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

function resolveCandidateManifestUrls(rawUrl: string): Array<{ url: string; type: "manifest" | "zip" }> {
  const parsed = validateProxyUrl(rawUrl);
  const lowerPath = parsed.pathname.toLowerCase();

  if (lowerPath.endsWith(".zip")) {
    return [{ url: parsed.toString(), type: "zip" }];
  }
  if (lowerPath.endsWith(".json")) {
    return [{ url: parsed.toString(), type: "manifest" }];
  }

  // GitHub repo or tree URL -> raw.githubusercontent.com candidates
  if (parsed.hostname === "github.com" || parsed.hostname === "www.github.com") {
    const segs = parsed.pathname.split("/").filter(Boolean);
    if (segs.length >= 2) {
      const owner = segs[0]!;
      const repo = segs[1]!.replace(/\.git$/i, "");
      if (segs[2] === "blob" && segs.length >= 5) {
        const branch = segs[3]!;
        const rest = segs.slice(4).join("/");
        return [
          {
            url: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest}`,
            type: rest.toLowerCase().endsWith(".zip") ? "zip" : "manifest",
          },
        ];
      }
      if (segs[2] === "tree" && segs.length >= 4) {
        const branch = segs[3]!;
        const subPath = segs.slice(4).join("/");
        const prefix = subPath ? `${subPath}/` : "";
        return [
          {
            url: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${prefix}widget.json`,
            type: "manifest",
          },
        ];
      }
      return [
        {
          url: `https://raw.githubusercontent.com/${owner}/${repo}/main/widget.json`,
          type: "manifest",
        },
        {
          url: `https://raw.githubusercontent.com/${owner}/${repo}/master/widget.json`,
          type: "manifest",
        },
      ];
    }
  }

  // Generic directory URL -> append widget.json
  const base = parsed.toString().replace(/\/+$/, "");
  return [{ url: `${base}/widget.json`, type: "manifest" }];
}

/**
 * Flow 2 (Step 1): Inspect a GitHub/manifest/zip URL and return a Permission Review Summary without installing.
 */
export async function previewWidgetFromUrl(
  db: DatabaseSync,
  rawUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<WidgetPermissionReview> {
  const candidates = resolveCandidateManifestUrls(rawUrl);
  let lastError: Error | null = null;

  for (const candidate of candidates) {
    try {
      if (candidate.type === "zip") {
        const zipBuf = await fetchBufferWithLimit(candidate.url, MAX_REMOTE_ZIP_BYTES, fetcher);
        const entries = normalizeZipEntries(readZipEntries(zipBuf));
        const manifest = parseManifestFromEntries(entries);
        return buildPermissionReview(db, manifest, "zip", candidate.url);
      }

      const manifestBuf = await fetchBufferWithLimit(candidate.url, MAX_REMOTE_TEXT_BYTES, fetcher);
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(manifestBuf.toString("utf8"));
      } catch {
        throw new Error("Remote widget.json is not valid JSON.");
      }
      const parsed = WidgetManifestSchema.safeParse(rawJson);
      if (!parsed.success) {
        throw new Error(`Invalid widget.json: ${parsed.error.issues[0]?.message ?? "validation failed"}`);
      }
      return buildPermissionReview(db, parsed.data, "manifest", candidate.url);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error("Could not fetch widget manifest from the provided URL.");
}

/**
 * Flow 2 (Step 2): Download and install widget after Admin approves permissions.
 */
export async function installWidgetFromUrl(
  db: DatabaseSync,
  widgetsDir: string,
  rawUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<WidgetRegistryEntry> {
  const review = await previewWidgetFromUrl(db, rawUrl, fetcher);
  if (review.isBuiltinConflict) {
    throw new Error(`Cannot overwrite built-in widget '${review.manifest.id}'.`);
  }

  if (review.resolvedSourceType === "zip") {
    const zipBuf = await fetchBufferWithLimit(review.resolvedUrl, MAX_REMOTE_ZIP_BYTES, fetcher);
    return installWidgetFromZip(db, widgetsDir, zipBuf, "url", rawUrl);
  }

  const manifest = review.manifest;
  const manifestUrl = new URL(review.resolvedUrl);
  const files: Array<{ name: string; content: Buffer | string }> = [
    { name: "widget.json", content: `${JSON.stringify(manifest, null, 2)}\n` },
  ];

  if (manifest.renderer === "module") {
    const entryRel = sanitizeArchiveEntryPath(manifest.entry ?? "index.js");
    const entryUrl = new URL(entryRel, manifestUrl).toString();
    const entryBuf = await fetchBufferWithLimit(entryUrl, MAX_REMOTE_TEXT_BYTES, fetcher);
    files.push({ name: entryRel, content: entryBuf });
  }

  if (manifest.styles) {
    const styleRel = sanitizeArchiveEntryPath(manifest.styles);
    const styleUrl = new URL(styleRel, manifestUrl).toString();
    const styleBuf = await fetchBufferWithLimit(styleUrl, MAX_REMOTE_TEXT_BYTES, fetcher);
    files.push({ name: styleRel, content: styleBuf });
  }

  writeWidgetFilesToDisk(widgetsDir, manifest.id, files);
  return upsertCustomWidgetRegistry(db, manifest, "url", rawUrl);
}

/**
 * Flow 3: Save a No-Code Declarative API widget package.
 */
export function saveNoCodeWidget(
  db: DatabaseSync,
  widgetsDir: string,
  input: CreateNoCodeWidgetRequest,
): WidgetRegistryEntry {
  validateProxyUrl(input.targetUrl);

  const authMode = input.authMode ?? "none";
  const usesSecret = authMode !== "none";
  const configSchema: WidgetManifest["configSchema"] = {};
  if (usesSecret) {
    configSchema.apiKey = {
      type: "secret",
      label: "API Key / Token",
      placeholder: authMode === "bearer" ? "Bearer token" : "API key",
      default: "",
    };
  }

  const manifest = WidgetManifestSchema.parse({
    id: input.id,
    name: input.name,
    version: "1.0.0",
    author: "local",
    description: input.description ?? "",
    category: "custom",
    renderer: "declarative",
    defaultSize: {
      w: input.defaultW ?? 4,
      h: input.defaultH ?? 3,
      minW: 2,
      minH: 2,
    },
    supportsFrameless: true,
    configSchema,
    proxyRules: [
      {
        id: input.declarative.ruleId || "fetch",
        method: "GET",
        url: input.targetUrl,
        auth: usesSecret ? "secret" : "none",
        ...(authMode === "header" && input.authHeader ? { authHeader: input.authHeader } : {}),
        ...(authMode === "query" && input.authQueryParam
          ? { authQueryParam: input.authQueryParam }
          : {}),
        allowedQueryParams: [],
        binary: false,
        cacheTtlSeconds: input.cacheTtlSeconds ?? 60,
      },
    ],
    declarative: input.declarative,
  });

  writeWidgetFilesToDisk(widgetsDir, manifest.id, [
    { name: "widget.json", content: `${JSON.stringify(manifest, null, 2)}\n` },
  ]);

  return upsertCustomWidgetRegistry(db, manifest, "nocode", null);
}

/**
 * Flow 4: Read, Save, Fork, Export .zip, and Uninstall custom widgets.
 */
export function readWidgetFiles(
  db: DatabaseSync,
  widgetsDir: string,
  widgetId: string,
): WidgetFilesPayload | null {
  const entry = getWidgetRegistryEntry(db, widgetId);
  if (!entry) return null;

  const manifestJson = `${JSON.stringify(entry.manifest, null, 2)}\n`;
  let entryCode = "";
  let styleCss = "";

  const packageDir =
    entry.source === "builtin"
      ? findBuiltinPackageWidget(widgetId)?.dir ?? null
      : path.resolve(widgetsDir, widgetId);

  if (packageDir && existsSync(packageDir)) {
    const entryFile = entry.manifest.entry ?? "index.js";
    try {
      const safeEntry = sanitizeArchiveEntryPath(entryFile);
      const entryPath = path.resolve(packageDir, safeEntry);
      if (entryPath.startsWith(`${packageDir}${path.sep}`) && existsSync(entryPath)) {
        entryCode = readFileSync(entryPath, "utf8");
      }
    } catch {
      entryCode = "";
    }

    const styleFile = entry.manifest.styles ?? "style.css";
    try {
      const safeStyle = sanitizeArchiveEntryPath(styleFile);
      const stylePath = path.resolve(packageDir, safeStyle);
      if (stylePath.startsWith(`${packageDir}${path.sep}`) && existsSync(stylePath)) {
        styleCss = readFileSync(stylePath, "utf8");
      }
    } catch {
      styleCss = "";
    }
  }

  return {
    id: entry.id,
    source: entry.source,
    manifest: entry.manifest,
    manifestJson,
    entryCode,
    styleCss,
  };
}

export function saveWidgetFilesFromEditor(
  db: DatabaseSync,
  widgetsDir: string,
  input: SaveWidgetFilesRequest,
  sourceOverride?: WidgetSource,
): WidgetRegistryEntry {
  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(input.manifestJson);
  } catch {
    throw new Error("widget.json is not valid JSON.");
  }

  const parsed = WidgetManifestSchema.safeParse(rawManifest);
  if (!parsed.success) {
    throw new Error(`Invalid widget.json: ${parsed.error.issues[0]?.message ?? "validation failed"}`);
  }

  const manifest = parsed.data;
  const existing = getWidgetRegistryEntry(db, manifest.id);
  if (existing && existing.source === "builtin") {
    throw new Error(`Cannot modify built-in widget '${manifest.id}'. Fork it with a new ID instead.`);
  }

  const files: Array<{ name: string; content: Buffer | string }> = [];
  const styleText = (input.styleCss ?? "").trim();
  const normalizedManifest: WidgetManifest = {
    ...manifest,
    entry: manifest.renderer === "module" ? (manifest.entry ?? "index.js") : manifest.entry,
    styles: styleText ? (manifest.styles ?? "style.css") : undefined,
  };

  const managedNames = new Set<string>(["widget.json"]);
  if (normalizedManifest.renderer === "module") {
    managedNames.add(sanitizeArchiveEntryPath(normalizedManifest.entry ?? "index.js"));
  }
  if (existing?.manifest.entry) {
    try {
      managedNames.add(sanitizeArchiveEntryPath(existing.manifest.entry));
    } catch {
      // ignore
    }
  }
  if (normalizedManifest.styles) {
    managedNames.add(sanitizeArchiveEntryPath(normalizedManifest.styles));
  }
  if (existing?.manifest.styles) {
    try {
      managedNames.add(sanitizeArchiveEntryPath(existing.manifest.styles));
    } catch {
      // ignore
    }
  }

  // Preserve extra sibling assets/modules (e.g. lib/*.js, assets/*.svg) from multi-file .zip widgets
  const existingDir = path.resolve(widgetsDir, normalizedManifest.id);
  if (existsSync(existingDir)) {
    for (const extra of collectFilesRecursive(existingDir)) {
      if (!managedNames.has(extra.name)) {
        files.push(extra);
      }
    }
  }

  files.push({
    name: "widget.json",
    content: `${JSON.stringify(normalizedManifest, null, 2)}\n`,
  });

  if (normalizedManifest.renderer === "module") {
    const entryName = sanitizeArchiveEntryPath(normalizedManifest.entry ?? "index.js");
    files.push({ name: entryName, content: input.entryCode ?? "" });
  }

  if (normalizedManifest.styles && styleText) {
    const styleName = sanitizeArchiveEntryPath(normalizedManifest.styles);
    files.push({ name: styleName, content: input.styleCss ?? "" });
  }

  writeWidgetFilesToDisk(widgetsDir, normalizedManifest.id, files);
  const source: WidgetSource = sourceOverride ?? existing?.source ?? "editor";
  return upsertCustomWidgetRegistry(db, normalizedManifest, source, existing?.sourceUrl ?? null);
}

export function forkWidget(
  db: DatabaseSync,
  widgetsDir: string,
  sourceId: string,
  newId: string,
  newName: string,
): WidgetRegistryEntry {
  assertValidWidgetId(newId);
  const source = getWidgetRegistryEntry(db, sourceId);
  if (!source) {
    throw new Error(`Source widget '${sourceId}' not found.`);
  }
  const targetExisting = getWidgetRegistryEntry(db, newId);
  if (targetExisting) {
    throw new Error(`Widget ID '${newId}' already exists.`);
  }

  const files = readWidgetFiles(db, widgetsDir, sourceId);
  const builtinPkg = source.source === "builtin" ? findBuiltinPackageWidget(sourceId) : null;
  const forkedManifest: WidgetManifest = {
    ...source.manifest,
    id: newId,
    name: newName,
    category: "custom",
    author: "local",
    renderer:
      source.source === "builtin" && !builtinPkg ? "module" : source.manifest.renderer,
    entry:
      source.source === "builtin" && !builtinPkg ? "index.js" : source.manifest.entry,
  };

  const defaultForkCode = `export function mount(container, sdk) {
  const body = document.createElement("div");
  body.appendChild(
    sdk.ui.EmptyState({
      title: sdk.title(),
      description: "Forked from ${source.id}. Edit index.js in the Code Editor to customize.",
    }),
  );

  container.replaceChildren(
    sdk.ui.WidgetShell({
      title: sdk.title(),
      frameless: sdk.frameless(),
      content: body,
    }),
  );
}
`;

  // Copy extra sibling files (helper modules, local assets) when forking a multi-file custom or packaged built-in widget
  const sourceDir =
    source.source === "builtin"
      ? builtinPkg?.dir ?? null
      : path.resolve(widgetsDir, sourceId);
  if (sourceDir && existsSync(sourceDir)) {
    const skipped = new Set<string>(["widget.json"]);
    if (source.manifest.entry) skipped.add(sanitizeArchiveEntryPath(source.manifest.entry));
    if (source.manifest.styles) skipped.add(sanitizeArchiveEntryPath(source.manifest.styles));
    const extras = collectFilesRecursive(sourceDir).filter((f) => !skipped.has(f.name));
    if (extras.length > 0) {
      writeWidgetFilesToDisk(widgetsDir, newId, extras);
    }
  }

  return saveWidgetFilesFromEditor(
    db,
    widgetsDir,
    {
      manifestJson: JSON.stringify(forkedManifest, null, 2),
      entryCode: files?.entryCode || defaultForkCode,
      styleCss: files?.styleCss || "",
    },
    source.manifest.renderer === "declarative" ? "nocode" : "editor",
  );
}

function collectFilesRecursive(dir: string, relBase = ""): Array<{ name: string; content: Buffer }> {
  if (!existsSync(dir)) return [];
  const results: Array<{ name: string; content: Buffer }> = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = relBase ? `${relBase}/${name}` : name;
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectFilesRecursive(full, rel));
    } else if (st.isFile()) {
      results.push({ name: rel, content: readFileSync(full) });
    }
  }
  return results;
}

export function exportWidgetAsZip(
  db: DatabaseSync,
  widgetsDir: string,
  widgetId: string,
): { filename: string; buffer: Buffer } | null {
  const entry = getWidgetRegistryEntry(db, widgetId);
  if (!entry || entry.source === "builtin") return null;

  const dir = path.resolve(widgetsDir, widgetId);
  const files = collectFilesRecursive(dir);
  if (files.length === 0) {
    files.push({
      name: "widget.json",
      content: Buffer.from(`${JSON.stringify(entry.manifest, null, 2)}\n`, "utf8"),
    });
  }

  return {
    filename: `${widgetId}.zip`,
    buffer: createZipBuffer(files),
  };
}

export function uninstallCustomWidget(
  db: DatabaseSync,
  widgetsDir: string,
  widgetId: string,
): boolean {
  const entry = getWidgetRegistryEntry(db, widgetId);
  if (!entry) return false;
  if (entry.source === "builtin") {
    throw new Error("Built-in widgets cannot be uninstalled; disable them instead.");
  }

  const targetDir = path.resolve(widgetsDir, widgetId);
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }

  db.prepare("DELETE FROM widgets_registry WHERE id = ?").run(widgetId);
  return true;
}
