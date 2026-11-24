import crypto from "node:crypto";
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

const MAX_ICON_BYTES = 512 * 1024; // 512 KB
const FETCH_TIMEOUT_MS = 4000;
const ICON_PREFIX = "icon-";

const BLOCKED_METADATA_HOSTS = new Set([
  "169.254.169.254",
  "metadata.google.internal",
  "fd00:ec2::254",
]);

/**
 * Strips executable scripts, event handlers, foreignObject, embedded frames, and unsafe URIs from SVG markup.
 */
export function sanitizeSvg(rawSvg: string): string | null {
  const trimmed = rawSvg.trim();
  if (!/<svg\b/i.test(trimmed)) return null;

  let clean = trimmed
    // Remove XML processing instructions / DOCTYPE / comments
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<\?[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    // Remove dangerous container elements with their contents
    .replace(/<(script|foreignObject|iframe|object|embed|applet|meta|link|base)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|foreignObject|iframe|object|embed|applet|meta|link|base)\b[^>]*\/?>/gi, "")
    // Remove inline event handlers (onload, onclick, etc.)
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    // Remove javascript: or vbscript: or data: (except data:image/png|jpeg|webp) in href / xlink:href / src
    .replace(
      /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpeg|webp)))[^"]*"|'\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpeg|webp)))[^']*')/gi,
      "",
    )
    // Remove external <use> references (keep only local #fragment refs)
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"https?:[^"]*"|'https?:[^']*')/gi, "")
    // Strip CSS expression() / url(javascript:...) inside <style> or style=""
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript):[^)]*\)/gi, "");

  if (!/<svg\b/i.test(clean) || !/<\/svg>/i.test(clean)) {
    return null;
  }

  return clean;
}

export interface ValidatedIcon {
  ext: string;
  buffer: Buffer;
}

export function validateAndPrepareIcon(
  rawBuffer: Buffer,
  mimeType = "",
  originalName = "",
): ValidatedIcon {
  if (rawBuffer.length === 0) {
    throw new Error("Uploaded icon file is empty.");
  }
  if (rawBuffer.length > MAX_ICON_BYTES) {
    throw new Error("Icon file exceeds the 512 KB size limit.");
  }

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    rawBuffer.length >= 8 &&
    rawBuffer[0] === 0x89 &&
    rawBuffer[1] === 0x50 &&
    rawBuffer[2] === 0x4e &&
    rawBuffer[3] === 0x47
  ) {
    return { ext: "png", buffer: rawBuffer };
  }

  // JPEG magic bytes: FF D8 FF
  if (rawBuffer.length >= 3 && rawBuffer[0] === 0xff && rawBuffer[1] === 0xd8 && rawBuffer[2] === 0xff) {
    return { ext: "jpg", buffer: rawBuffer };
  }

  // WebP magic bytes: RIFF....WEBP
  if (
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    rawBuffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", buffer: rawBuffer };
  }

  // GIF magic bytes: GIF87a or GIF89a
  if (rawBuffer.length >= 6 && rawBuffer.subarray(0, 3).toString("ascii") === "GIF") {
    return { ext: "gif", buffer: rawBuffer };
  }

  // ICO magic bytes: 00 00 01 00
  if (
    rawBuffer.length >= 4 &&
    rawBuffer[0] === 0x00 &&
    rawBuffer[1] === 0x00 &&
    rawBuffer[2] === 0x01 &&
    rawBuffer[3] === 0x00
  ) {
    return { ext: "ico", buffer: rawBuffer };
  }

  // SVG check
  const looksLikeSvg =
    mimeType.toLowerCase().includes("svg") ||
    originalName.toLowerCase().endsWith(".svg") ||
    rawBuffer.subarray(0, 512).toString("utf8").includes("<svg");

  if (looksLikeSvg) {
    const sanitized = sanitizeSvg(rawBuffer.toString("utf8"));
    if (!sanitized) {
      throw new Error("Invalid or unsafe SVG icon.");
    }
    return { ext: "svg", buffer: Buffer.from(sanitized, "utf8") };
  }

  throw new Error("Unsupported icon format. Upload PNG, JPG, WebP, GIF, ICO, or SVG.");
}

export function saveIconBuffer(
  uploadsDir: string,
  rawBuffer: Buffer,
  mimeType = "",
  originalName = "",
): string {
  const prepared = validateAndPrepareIcon(rawBuffer, mimeType, originalName);
  mkdirSync(uploadsDir, { recursive: true });
  const hash = crypto.createHash("sha256").update(prepared.buffer).digest("hex").slice(0, 16);
  const filename = `${ICON_PREFIX}${hash}.${prepared.ext}`;
  const fullPath = path.join(uploadsDir, filename);
  if (!existsSync(fullPath)) {
    writeFileSync(fullPath, prepared.buffer);
  }
  return `/api/uploads/${filename}`;
}

function isAllowedFetchUrl(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host)) return false;
  return true;
}

async function fetchWithTimeout(
  url: string,
  fetcher: typeof fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Blomboard/1.0 (+https://github.com/blomblo/blomboard)",
        Accept: "image/*, text/html;q=0.8, */*;q=0.5",
      },
    });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractIconLinksFromHtml(html: string, baseUrl: URL): string[] {
  const scored: Array<{ url: string; score: number }> = [];
  const linkRegex = /<link\b([^>]+)>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const attrs = match[1]!;
    if (!/\brel\s*=\s*(?:"[^"]*icon[^"]*"|'[^']*icon[^']*'|[^\s>]*icon[^\s>]*)/i.test(attrs)) {
      continue;
    }
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
    if (!rawHref) continue;
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (!isAllowedFetchUrl(resolved)) continue;

      let score = 10;
      const lowerHref = resolved.pathname.toLowerCase();
      if (lowerHref.endsWith(".svg") || /image\/svg\+xml/i.test(attrs)) {
        score = 1000;
      } else {
        const sizeMatch = attrs.match(/\bsizes\s*=\s*["']?(\d+)x(\d+)/i);
        if (sizeMatch) {
          score = Number(sizeMatch[1]) || 32;
        } else if (/apple-touch-icon/i.test(attrs)) {
          score = 180;
        } else if (lowerHref.endsWith(".png") || lowerHref.endsWith(".webp")) {
          score = 64;
        }
      }
      scored.push({ url: resolved.toString(), score });
    } catch {
      // Ignore malformed href
    }
  }
  return scored.sort((a, b) => b.score - a.score).map((item) => item.url);
}

export async function fetchAndCacheFavicon(
  uploadsDir: string,
  pageUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(pageUrl);
  } catch {
    return null;
  }

  if (!isAllowedFetchUrl(parsed)) {
    return null;
  }

  const candidateUrls: string[] = [];

  // 1. Prefer high-res/SVG site <link rel="icon"> or apple-touch-icon discovered from HTML
  const htmlRes = await fetchWithTimeout(parsed.origin, fetcher, 2500);
  if (htmlRes) {
    const ct = htmlRes.headers.get("content-type") ?? "";
    if (ct.includes("text/html")) {
      try {
        const htmlText = (await htmlRes.text()).slice(0, 64 * 1024);
        candidateUrls.push(...extractIconLinksFromHtml(htmlText, parsed));
      } catch {
        // Ignore HTML read failure
      }
    }
  }

  // 2. Fallback to DuckDuckGo icon API for public hostnames
  const isLocalHost =
    parsed.hostname === "localhost" ||
    /^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname);

  if (!isLocalHost) {
    candidateUrls.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(parsed.hostname)}.ico`);
  }

  // 3. Fallback to /favicon.ico on origin
  candidateUrls.push(new URL("/favicon.ico", parsed.origin).toString());

  const seen = new Set<string>();
  for (const candidate of candidateUrls) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);

    const res = await fetchWithTimeout(candidate, fetcher);
    if (!res) continue;

    try {
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      const mime = res.headers.get("content-type") ?? "";
      return saveIconBuffer(uploadsDir, buf, mime, candidate);
    } catch {
      // Try next candidate
    }
  }

  return null;
}

/**
 * Deletes uploaded/cached icon-* files in uploadsDir that are no longer referenced by any bookmark.
 */
export function cleanupOrphanUploads(db: DatabaseSync, uploadsDir: string): number {
  if (!existsSync(uploadsDir)) return 0;

  const rows = db
    .prepare("SELECT icon_path FROM bookmarks WHERE icon_path IS NOT NULL")
    .all() as Array<{ icon_path: string }>;

  const referenced = new Set<string>();
  for (const row of rows) {
    const base = path.basename(row.icon_path);
    if (base) referenced.add(base);
  }

  let deleted = 0;
  for (const entry of readdirSync(uploadsDir)) {
    if (!entry.startsWith(ICON_PREFIX)) continue;
    if (referenced.has(entry)) continue;
    try {
      unlinkSync(path.join(uploadsDir, entry));
      deleted += 1;
    } catch {
      // Ignore individual unlink failures
    }
  }

  return deleted;
}
