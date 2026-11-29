import crypto from "node:crypto";
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB
const AUDIO_PREFIX = "audio-";
const AUDIO_FILENAME_RE = /^audio-[a-f0-9]{16}\.(?:mp3|wav|ogg|m4a|webm|flac)$/;
const AUDIO_REF_RE = /\/api\/uploads\/(audio-[a-f0-9]{16}\.(?:mp3|wav|ogg|m4a|webm|flac))/g;

const ALLOWED_MP4_BRANDS = new Set([
  "M4A ",
  "M4B ",
  "mp42",
  "isom",
  "iso2",
  "dash",
  "MP4 ",
  "M4P ",
]);

export interface ValidatedAudio {
  ext: "mp3" | "wav" | "ogg" | "m4a" | "webm" | "flac";
  mimeType: string;
  buffer: Buffer;
}

function isValidMp3FrameSync(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  // Check frame sync (11 set bits: 0xFF followed by 0xE0 mask), valid MPEG version (!= 01), valid Layer (!= 00), valid bitrate (!= 1111), valid sample rate (!= 11)
  if (buf[0] !== 0xff || (buf[1]! & 0xe0) !== 0xe0) return false;
  const versionBits = (buf[1]! >> 3) & 0x03;
  const layerBits = (buf[1]! >> 1) & 0x03;
  const bitrateBits = (buf[2]! >> 4) & 0x0f;
  const sampleRateBits = (buf[2]! >> 2) & 0x03;
  return versionBits !== 1 && layerBits !== 0 && bitrateBits !== 0x0f && sampleRateBits !== 0x03;
}

/**
 * Strictly validates uploaded audio bytes via binary magic-byte signatures and size bounds.
 * Never trusts client-supplied file extensions or Content-Type headers.
 */
export function validateAndPrepareAudio(rawBuffer: Buffer): ValidatedAudio {
  if (rawBuffer.length === 0) {
    throw new Error("Uploaded audio file is empty.");
  }
  if (rawBuffer.length > MAX_AUDIO_BYTES) {
    throw new Error("Audio file exceeds the 2 MB size limit.");
  }

  // WAV: RIFF....WAVE
  if (
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    rawBuffer.subarray(8, 12).toString("ascii") === "WAVE"
  ) {
    return { ext: "wav", mimeType: "audio/wav", buffer: rawBuffer };
  }

  // OGG (Vorbis / Opus): OggS
  if (rawBuffer.length >= 4 && rawBuffer.subarray(0, 4).toString("ascii") === "OggS") {
    return { ext: "ogg", mimeType: "audio/ogg", buffer: rawBuffer };
  }

  // FLAC: fLaC
  if (rawBuffer.length >= 4 && rawBuffer.subarray(0, 4).toString("ascii") === "fLaC") {
    return { ext: "flac", mimeType: "audio/flac", buffer: rawBuffer };
  }

  // MP3: ID3 tag header or raw MPEG audio frame sync
  if (
    (rawBuffer.length >= 3 && rawBuffer.subarray(0, 3).toString("ascii") === "ID3") ||
    isValidMp3FrameSync(rawBuffer)
  ) {
    return { ext: "mp3", mimeType: "audio/mpeg", buffer: rawBuffer };
  }

  // M4A / MP4 audio: ISO BMFF ftyp box at offset 4
  if (
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(4, 8).toString("ascii") === "ftyp" &&
    ALLOWED_MP4_BRANDS.has(rawBuffer.subarray(8, 12).toString("ascii"))
  ) {
    return { ext: "m4a", mimeType: "audio/mp4", buffer: rawBuffer };
  }

  // WebM / Matroska audio: EBML header 1A 45 DF A3
  if (
    rawBuffer.length >= 4 &&
    rawBuffer[0] === 0x1a &&
    rawBuffer[1] === 0x45 &&
    rawBuffer[2] === 0xdf &&
    rawBuffer[3] === 0xa3
  ) {
    return { ext: "webm", mimeType: "audio/webm", buffer: rawBuffer };
  }

  throw new Error("Unsupported audio format. Upload MP3, WAV, OGG, M4A, WebM, or FLAC.");
}

export function saveAudioBuffer(
  uploadsDir: string,
  rawBuffer: Buffer,
): { audioPath: string; filename: string; bytes: number; mimeType: string } {
  const prepared = validateAndPrepareAudio(rawBuffer);
  mkdirSync(uploadsDir, { recursive: true });
  const hash = crypto.createHash("sha256").update(prepared.buffer).digest("hex").slice(0, 16);
  const filename = `${AUDIO_PREFIX}${hash}.${prepared.ext}`;
  const fullPath = path.join(uploadsDir, filename);
  if (!existsSync(fullPath)) {
    writeFileSync(fullPath, prepared.buffer);
  }
  return {
    audioPath: `/api/uploads/${filename}`,
    filename,
    bytes: prepared.buffer.length,
    mimeType: prepared.mimeType,
  };
}

function collectReferencedAudioFiles(db: DatabaseSync): Set<string> {
  const referenced = new Set<string>();

  const scanText = (text: string) => {
    AUDIO_REF_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = AUDIO_REF_RE.exec(text)) !== null) {
      if (match[1]) referenced.add(match[1]);
    }
  };

  const instances = db
    .prepare("SELECT config_json FROM widget_instances")
    .all() as Array<{ config_json: string }>;
  for (const row of instances) {
    if (row.config_json) scanText(row.config_json);
  }

  // Preserve audio referenced by saved custom layout presets so restoring a preset never breaks its sound
  try {
    const presets = db
      .prepare("SELECT snapshot_json FROM custom_presets")
      .all() as Array<{ snapshot_json: string }>;
    for (const row of presets) {
      if (row.snapshot_json) scanText(row.snapshot_json);
    }
  } catch {
    // Ignore if custom_presets table does not exist in older schemas
  }

  return referenced;
}

export interface CleanupAudioOptions {
  /** Skip files modified more recently than this grace window (ms) to avoid racing unsaved modal drafts. */
  minAgeMs?: number;
}

/**
 * Deletes uploaded audio-* files in uploadsDir that are no longer referenced by any widget instance or saved layout preset.
 */
export function cleanupOrphanAudioUploads(
  db: DatabaseSync,
  uploadsDir: string,
  options: CleanupAudioOptions = {},
): number {
  if (!existsSync(uploadsDir)) return 0;

  const referenced = collectReferencedAudioFiles(db);
  const minAgeMs = options.minAgeMs ?? 0;
  const now = Date.now();
  let deleted = 0;

  for (const entry of readdirSync(uploadsDir)) {
    if (!AUDIO_FILENAME_RE.test(entry)) continue;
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
