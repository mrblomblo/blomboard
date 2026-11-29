/**
 * Safe dot-and-bracket JSONPath extractor supporting:
 * - Object keys: "data.user.name"
 * - Array indices: "items[0].title" or "items.0.title"
 * - Leading "$." prefix: "$.stats.count"
 * - ".length" on arrays or strings: "items.length"
 */
export function extractJsonPath(source: unknown, rawPath: string): unknown {
  const cleaned = rawPath.trim().replace(/^\$\.?/, "");
  if (!cleaned) return source;

  const tokens: string[] = [];
  const tokenRegex = /[^.[\]]+|\[(\d+|"[^"]*"|'[^']*')\]/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(cleaned)) !== null) {
    if (match[1] !== undefined) {
      const inner = match[1];
      if (
        (inner.startsWith('"') && inner.endsWith('"')) ||
        (inner.startsWith("'") && inner.endsWith("'"))
      ) {
        tokens.push(inner.slice(1, -1));
      } else {
        tokens.push(inner);
      }
    } else if (match[0]) {
      tokens.push(match[0]);
    }
  }

  let cursor: unknown = source;
  for (const token of tokens) {
    if (cursor === null || cursor === undefined) return undefined;

    if (Array.isArray(cursor)) {
      if (token === "length") {
        cursor = cursor.length;
        continue;
      }
      const idx = Number(token);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        return undefined;
      }
      cursor = cursor[idx];
      continue;
    }

    if (typeof cursor === "string") {
      if (token === "length") {
        cursor = cursor.length;
        continue;
      }
      return undefined;
    }

    if (typeof cursor === "object") {
      const record = cursor as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, token)) {
        return undefined;
      }
      cursor = record[token];
      continue;
    }

    return undefined;
  }

  return cursor;
}

export function formatExtractedValue(value: unknown, suffix = ""): string {
  if (value === null || value === undefined) return "N/A";
  if (typeof value === "number") {
    const formatted = Number.isInteger(value)
      ? value.toLocaleString()
      : (Math.round(value * 100) / 100).toLocaleString();
    return suffix ? `${formatted}${suffix}` : formatted;
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "string") {
    return suffix ? `${value}${suffix}` : value;
  }
  if (Array.isArray(value)) {
    const text = `${value.length} items`;
    return suffix ? `${text}${suffix}` : text;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
