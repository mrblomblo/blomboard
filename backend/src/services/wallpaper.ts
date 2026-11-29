import crypto from "node:crypto";
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024; // 8 MB
const WALLPAPER_PREFIX = "wallpaper-";
const WALLPAPER_FILENAME_RE = /^wallpaper-[a-f0-9]{16}\.(?:png|jpg|webp|gif)$/;
const WALLPAPER_REF_RE = /\/api\/uploads\/(wallpaper-[a-f0-9]{16}\.(?:png|jpg|webp|gif))/g;

export interface ValidatedWallpaper {
  ext: "png" | "jpg" | "webp" | "gif";
  buffer: Buffer;
}

/**
 * Validates wallpaper image bytes using binary magic-byte signatures only (PNG, JPG, WebP, GIF).
 */
export function validateAndPrepareWallpaper(rawBuffer: Buffer): ValidatedWallpaper {
  if (rawBuffer.length === 0) {
    throw new Error("Uploaded wallpaper image is empty.");
  }
  if (rawBuffer.length > MAX_WALLPAPER_BYTES) {
    throw new Error("Wallpaper image exceeds the 8 MB size limit.");
  }

  // PNG: 89 50 4E 47
  if (
    rawBuffer.length >= 8 &&
    rawBuffer[0] === 0x89 &&
    rawBuffer[1] === 0x50 &&
    rawBuffer[2] === 0x4e &&
    rawBuffer[3] === 0x47
  ) {
    return { ext: "png", buffer: rawBuffer };
  }

  // JPEG: FF D8 FF
  if (
    rawBuffer.length >= 3 &&
    rawBuffer[0] === 0xff &&
    rawBuffer[1] === 0xd8 &&
    rawBuffer[2] === 0xff
  ) {
    return { ext: "jpg", buffer: rawBuffer };
  }

  // WebP: RIFF....WEBP
  if (
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    rawBuffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", buffer: rawBuffer };
  }

  // GIF: GIF87a / GIF89a
  if (rawBuffer.length >= 6 && rawBuffer.subarray(0, 3).toString("ascii") === "GIF") {
    return { ext: "gif", buffer: rawBuffer };
  }

  throw new Error("Unsupported wallpaper format. Upload PNG, JPG, WebP, or GIF.");
}

export function saveWallpaperBuffer(
  uploadsDir: string,
  rawBuffer: Buffer,
): { wallpaperPath: string; filename: string; bytes: number } {
  const prepared = validateAndPrepareWallpaper(rawBuffer);
  mkdirSync(uploadsDir, { recursive: true });
  const hash = crypto.createHash("sha256").update(prepared.buffer).digest("hex").slice(0, 16);
  const filename = `${WALLPAPER_PREFIX}${hash}.${prepared.ext}`;
  const fullPath = path.join(uploadsDir, filename);
  if (!existsSync(fullPath)) {
    writeFileSync(fullPath, prepared.buffer);
  }
  return {
    wallpaperPath: `/api/uploads/${filename}`,
    filename,
    bytes: prepared.buffer.length,
  };
}

export function cleanupOrphanWallpapers(
  db: DatabaseSync,
  uploadsDir: string,
  options: { minAgeMs?: number } = {},
): number {
  if (!existsSync(uploadsDir)) return 0;

  const referenced = new Set<string>();
  const rows = db
    .prepare("SELECT value_json FROM settings WHERE key = 'general'")
    .all() as Array<{ value_json: string }>;
  for (const row of rows) {
    if (!row.value_json) continue;
    WALLPAPER_REF_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WALLPAPER_REF_RE.exec(row.value_json)) !== null) {
      if (match[1]) referenced.add(match[1]);
    }
  }

  const minAgeMs = options.minAgeMs ?? 0;
  const now = Date.now();
  let deleted = 0;

  for (const entry of readdirSync(uploadsDir)) {
    if (!WALLPAPER_FILENAME_RE.test(entry)) continue;
    if (referenced.has(entry)) continue;

    const fullPath = path.join(uploadsDir, entry);
    if (minAgeMs > 0) {
      try {
        const st = statSync(fullPath);
        if (now - st.mtimeMs < minAgeMs) continue;
      } catch {
        continue;
      }
    }

    try {
      unlinkSync(fullPath);
      deleted += 1;
    } catch {
      // Ignore individual unlink failures
    }
  }

  return deleted;
}
