import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipEntryInput {
  name: string;
  content: Buffer | string;
}

export interface ZipEntryOutput {
  name: string;
  content: Buffer;
}

export interface ReadZipOptions {
  maxArchiveBytes?: number;
  maxEntries?: number;
  maxEntryBytes?: number;
  maxTotalBytes?: number;
}

const EOCD_SIG = 0x06054b50;
const CDH_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

/**
 * Validates and normalizes a relative archive path, blocking zip-slip traversal and unsafe characters.
 */
export function sanitizeArchiveEntryPath(rawName: string): string {
  if (!rawName || rawName.includes("\0")) {
    throw new Error("Invalid archive entry path.");
  }

  const normalized = rawName.replaceAll("\\", "/");
  if (
    normalized.startsWith("/") ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.includes("//")
  ) {
    throw new Error(`Unsafe archive path '${rawName}'.`);
  }

  const parts = normalized.split("/").filter((part) => part.length > 0);
  if (parts.length === 0) return "";

  for (const part of parts) {
    if (part === "." || part === "..") {
      throw new Error(`Archive path traversal blocked: '${rawName}'.`);
    }
  }

  return parts.join("/");
}

/**
 * Parses a PKZIP archive buffer (Store & Deflate) with zip-slip and zip-bomb guards.
 */
export function readZipEntries(
  buffer: Buffer,
  options: ReadZipOptions = {},
): ZipEntryOutput[] {
  const maxArchiveBytes = options.maxArchiveBytes ?? 5 * 1024 * 1024;
  const maxEntries = options.maxEntries ?? 100;
  const maxEntryBytes = options.maxEntryBytes ?? 2 * 1024 * 1024;
  const maxTotalBytes = options.maxTotalBytes ?? 10 * 1024 * 1024;

  if (buffer.length < 22) {
    throw new Error("Invalid ZIP file: archive is too small.");
  }
  if (buffer.length > maxArchiveBytes) {
    throw new Error(`ZIP archive exceeds maximum allowed size (${Math.round(maxArchiveBytes / 1024 / 1024)} MB).`);
  }

  // Locate End of Central Directory (EOCD) scanning backwards up to 64KB comment window
  const minEocdOffset = Math.max(0, buffer.length - 22 - 65535);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minEocdOffset; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP file: End of Central Directory record not found.");
  }

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (entryCount > maxEntries) {
    throw new Error(`ZIP archive contains too many entries (max ${maxEntries}).`);
  }
  if (cdOffset + cdSize > buffer.length) {
    throw new Error("Corrupted ZIP archive: central directory out of bounds.");
  }

  const entries: ZipEntryOutput[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < entryCount; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CDH_SIG) {
      throw new Error("Corrupted ZIP archive: invalid central directory header.");
    }

    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const lfhOffset = buffer.readUInt32LE(cursor + 42);

    const rawName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directories and macOS resource fork metadata
    if (rawName.endsWith("/") || rawName.startsWith("__MACOSX/")) {
      continue;
    }

    const safeName = sanitizeArchiveEntryPath(rawName);
    if (!safeName) continue;

    if (uncompressedSize > maxEntryBytes) {
      throw new Error(
        `ZIP entry '${safeName}' exceeds per-file size limit (${Math.max(1, Math.round(maxEntryBytes / 1024 / 1024))} MB).`,
      );
    }

    if (lfhOffset + 30 > buffer.length || buffer.readUInt32LE(lfhOffset) !== LFH_SIG) {
      throw new Error(`Corrupted ZIP archive: invalid local header for '${safeName}'.`);
    }

    const lfhNameLen = buffer.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buffer.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new Error(`Corrupted ZIP archive: data out of bounds for '${safeName}'.`);
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let content: Buffer;
    if (method === 0) {
      content = Buffer.from(compressedSlice);
    } else if (method === 8) {
      content = inflateRawSync(compressedSlice, { maxOutputLength: maxEntryBytes });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for '${safeName}'.`);
    }

    totalUncompressed += content.length;
    if (totalUncompressed > maxTotalBytes) {
      throw new Error("ZIP archive exceeds maximum uncompressed size limit.");
    }

    const actualCrc = crc32(content) >>> 0;
    if (expectedCrc !== 0 && actualCrc !== expectedCrc) {
      throw new Error(`CRC checksum mismatch for '${safeName}'.`);
    }

    entries.push({ name: safeName, content });
  }

  return entries;
}

/**
 * Builds a standard PKZIP archive buffer (Deflate compressed) from in-memory files.
 */
export function createZipBuffer(files: readonly ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const safeName = sanitizeArchiveEntryPath(file.name);
    if (!safeName) continue;

    const nameBuf = Buffer.from(safeName, "utf8");
    const rawBuf = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, "utf8");
    const compressedBuf = deflateRawSync(rawBuf, { level: 6 });
    const useDeflate = compressedBuf.length < rawBuf.length;
    const bodyBuf = useDeflate ? compressedBuf : rawBuf;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(rawBuf) >>> 0;

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(LFH_SIG, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10); // mod time
    lfh.writeUInt16LE(0, 12); // mod date
    lfh.writeUInt32LE(checksum, 14);
    lfh.writeUInt32LE(bodyBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len

    localParts.push(lfh, nameBuf, bodyBuf);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(CDH_SIG, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(checksum, 16);
    cdh.writeUInt32LE(bodyBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + bodyBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(centralParts.length / 2, 8);
  eocd.writeUInt16LE(centralParts.length / 2, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}
