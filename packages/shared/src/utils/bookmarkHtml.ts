import type { Bookmark, Category } from "../schemas/bookmarks.js";

export interface ParsedHtmlBookmark {
  name: string;
  url: string;
  categoryName: string | null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : "";
    });
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const IGNORED_ROOT_FOLDERS = new Set([
  "bookmarks",
  "bookmarks bar",
  "bookmarks menu",
  "bookmarks toolbar",
  "other bookmarks",
  "favorites",
  "favorites bar",
]);

/**
 * Parses Netscape Bookmark HTML format exported by Firefox, Chrome, Edge, and Safari.
 */
export function parseNetscapeBookmarksHtml(html: string): ParsedHtmlBookmark[] {
  const results: ParsedHtmlBookmark[] = [];
  const folderStack: string[] = [];
  let pendingFolder: string | null = null;

  // Match folder headings, list open/close, and anchor tags in document order
  const tokenRegex =
    /<(H3)\b[^>]*>([\s\S]*?)<\/H3>|<(DL)\b[^>]*>|(<\/DL>)|<(A)\b([^>]*)>([\s\S]*?)<\/A>/gi;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(html)) !== null) {
    if (match[1]) {
      // <H3>Folder Name</H3>
      pendingFolder = decodeHtmlEntities(match[2]!.replace(/<[^>]+>/g, "").trim());
    } else if (match[3]) {
      // <DL>
      folderStack.push(pendingFolder ?? "");
      pendingFolder = null;
    } else if (match[4]) {
      // </DL>
      folderStack.pop();
      pendingFolder = null;
    } else if (match[5]) {
      // <A HREF="...">Title</A>
      const attrs = match[6] ?? "";
      const hrefMatch = attrs.match(/\bHREF\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawUrl = decodeHtmlEntities((hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim());
      if (!/^https?:\/\//i.test(rawUrl)) continue;

      const rawName = decodeHtmlEntities(match[7]!.replace(/<[^>]+>/g, "").trim());
      const name = rawName || rawUrl;

      // Pick the innermost meaningful folder name
      let categoryName: string | null = null;
      for (let i = folderStack.length - 1; i >= 0; i--) {
        const candidate = folderStack[i]!.trim();
        if (candidate && !IGNORED_ROOT_FOLDERS.has(candidate.toLowerCase())) {
          categoryName = candidate.slice(0, 60);
          break;
        }
      }

      results.push({ name: name.slice(0, 120), url: rawUrl.slice(0, 2048), categoryName });
    }
  }

  return results;
}

/**
 * Exports Blomboard bookmarks and categories as standard Netscape Bookmark HTML 1.0.
 */
export function exportNetscapeBookmarksHtml(
  bookmarks: readonly Bookmark[],
  categories: readonly Category[],
): string {
  const lines: string[] = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    "<!-- Exported from Blomboard -->",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Blomboard Bookmarks</TITLE>",
    "<H1>Bookmarks</H1>",
    "<DL><p>",
  ];

  const byCategory = new Map<string, Bookmark[]>();
  const uncategorized: Bookmark[] = [];

  for (const bm of bookmarks) {
    if (bm.categoryIds.length === 0) {
      uncategorized.push(bm);
    } else {
      for (const catId of bm.categoryIds) {
        const list = byCategory.get(catId) ?? [];
        list.push(bm);
        byCategory.set(catId, list);
      }
    }
  }

  for (const cat of categories) {
    const items = byCategory.get(cat.id);
    if (!items || items.length === 0) continue;
    lines.push(`    <DT><H3>${escapeHtml(cat.name)}</H3>`);
    lines.push("    <DL><p>");
    for (const bm of items) {
      const addDate = Math.floor((bm.createdAt || Date.now()) / 1000);
      lines.push(
        `        <DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${addDate}">${escapeHtml(bm.name)}</A>`,
      );
    }
    lines.push("    </DL><p>");
  }

  for (const bm of uncategorized) {
    const addDate = Math.floor((bm.createdAt || Date.now()) / 1000);
    lines.push(
      `    <DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${addDate}">${escapeHtml(bm.name)}</A>`,
    );
  }

  lines.push("</DL><p>");
  return lines.join("\n") + "\n";
}
