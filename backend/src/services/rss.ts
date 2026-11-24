import type { RssFeedItem } from "@blomboard/shared";

function stripCdata(raw: string): string {
  return raw.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1");
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp < 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x10ffff ? String.fromCodePoint(cp) : "";
    });
}

function extractTagText(block: string, tagName: string): string | null {
  const regex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = block.match(regex);
  if (!match) return null;
  const cleaned = decodeXmlEntities(stripCdata(match[1]!.trim()).replace(/<[^>]+>/g, "")).trim();
  return cleaned || null;
}

function extractAtomLink(block: string): string | null {
  // Prefer rel="alternate" link, else first <link href="...">
  const linkTags = block.match(/<link\b[^>]*\/?>/gi) ?? [];
  let fallback: string | null = null;
  for (const tag of linkTags) {
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const href = decodeXmlEntities((hrefMatch?.[1] ?? hrefMatch?.[2] ?? "").trim());
    if (!href) continue;
    if (/\brel\s*=\s*(?:"alternate"|'alternate')/i.test(tag)) {
      return href;
    }
    if (!fallback) fallback = href;
  }
  return fallback;
}

function safeHttpLink(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function parseTimestamp(raw: string | null): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Parses both RSS 2.0 (<item>) and Atom (<entry>) XML feeds cleanly with zero native dependencies.
 */
export function parseRssOrAtomXml(xml: string, fallbackSource: string): RssFeedItem[] {
  const items: RssFeedItem[] = [];

  const isAtom = /<feed\b/i.test(xml) && /<entry\b/i.test(xml);

  if (isAtom) {
    const feedTitle = extractTagText(xml.split(/<entry\b/i)[0] ?? "", "title") ?? fallbackSource;
    const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
    let match: RegExpExecArray | null;
    while ((match = entryRegex.exec(xml)) !== null) {
      const block = match[1]!;
      const title = extractTagText(block, "title");
      const link = safeHttpLink(extractAtomLink(block));
      if (!title || !link) continue;
      const publishedAt =
        parseTimestamp(extractTagText(block, "published")) ??
        parseTimestamp(extractTagText(block, "updated"));
      items.push({ title, link, source: feedTitle, publishedAt });
    }
    return items;
  }

  // RSS 2.0 / RSS 1.0
  const channelHeader = xml.split(/<item\b/i)[0] ?? "";
  const feedTitle = extractTagText(channelHeader, "title") ?? fallbackSource;
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1]!;
    const title = extractTagText(block, "title");
    const link = safeHttpLink(extractTagText(block, "link") ?? extractAtomLink(block));
    if (!title || !link) continue;
    const publishedAt =
      parseTimestamp(extractTagText(block, "pubDate")) ??
      parseTimestamp(extractTagText(block, "dc:date")) ??
      parseTimestamp(extractTagText(block, "updated"));
    items.push({ title, link, source: feedTitle, publishedAt });
  }

  return items;
}
