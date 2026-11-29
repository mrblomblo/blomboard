import type { WidgetRegistryEntry } from "@blomboard/shared";
import type { WidgetCleanup, WidgetModule, WidgetSDK } from "@blomboard/widget-sdk";

export interface PreviewConsoleEntry {
  level: "log" | "warn" | "error";
  message: string;
  timestamp: number;
}

const SUPPORTS_AT_SCOPE =
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("selector(:scope)");

function buildScopedCss(scopeAttr: string, rawCss: string): string {
  const trimmed = rawCss.trim();
  if (!trimmed) return "";
  if (SUPPORTS_AT_SCOPE) {
    return `@scope ([data-bb-widget-scope="${scopeAttr}"]) {\n${trimmed}\n}`;
  }
  // Fallback for older browsers without @scope: wrap via nesting or direct selector scoping
  return `[data-bb-widget-scope="${scopeAttr}"] {\n${trimmed}\n}`;
}

function injectScopedStyle(scopeId: string, rawCss: string): HTMLStyleElement | null {
  const scoped = buildScopedCss(scopeId, rawCss);
  if (!scoped) return null;
  const style = document.createElement("style");
  style.dataset.bbWidgetStyle = scopeId;
  style.textContent = scoped;
  document.head.appendChild(style);
  return style;
}

export async function mountCustomModuleWidget(
  container: HTMLElement,
  entry: WidgetRegistryEntry,
  sdk: WidgetSDK,
): Promise<WidgetCleanup> {
  const scopeId = `${sdk.instanceId}-${entry.installedAt}`;
  container.dataset.bbWidgetScope = scopeId;

  let styleEl: HTMLStyleElement | null = null;
  let innerCleanup: WidgetCleanup | void;
  let disposed = false;

  // Load optional custom stylesheet with scoping
  if (entry.manifest.styles) {
    try {
      const styleUrl = `/api/widgets/assets/${encodeURIComponent(entry.id)}/${entry.manifest.styles}?v=${entry.installedAt}`;
      const res = await fetch(styleUrl, { credentials: "include" });
      if (res.ok && !disposed) {
        const cssText = await res.text();
        styleEl = injectScopedStyle(scopeId, cssText);
      }
    } catch {
      // Non-fatal if optional stylesheet fails to load
    }
  }

  if (disposed) {
    styleEl?.remove();
    return () => {};
  }

  const entryFile = entry.manifest.entry ?? "index.js";
  const moduleUrl = `/api/widgets/assets/${encodeURIComponent(entry.id)}/${entryFile}?v=${entry.installedAt}`;
  const mod = (await import(/* @vite-ignore */ moduleUrl)) as Partial<WidgetModule>;

  if (typeof mod.mount !== "function") {
    styleEl?.remove();
    throw new Error(`Widget module '${entryFile}' must export a mount(container, sdk) function.`);
  }

  if (!disposed) {
    innerCleanup = await mod.mount(container, sdk);
  }

  return () => {
    disposed = true;
    try {
      innerCleanup?.();
    } catch {
      // Ignore widget cleanup errors
    }
    styleEl?.remove();
    delete container.dataset.bbWidgetScope;
  };
}

type PreviewLoggerFn = (level: "log" | "warn" | "error", args: unknown[]) => void;

declare global {
  interface Window {
    __BB_PREVIEW_LOGGERS__?: Map<string, PreviewLoggerFn>;
  }
}

function formatLogArgs(args: unknown[]): string {
  return args
    .map((a) => {
      if (typeof a === "string") return a;
      if (a instanceof Error) return a.message;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(" ");
}

function rewriteRelativeImportsForBlob(jsCode: string, assetBaseUrl?: string): string {
  if (!assetBaseUrl) return jsCode;
  const base = assetBaseUrl.endsWith("/") ? assetBaseUrl : `${assetBaseUrl}/`;
  const resolveRel = (specifier: string) => {
    try {
      return new URL(specifier, `${window.location.origin}${base}`).toString();
    } catch {
      return specifier;
    }
  };
  return jsCode
    .replace(
      /(\b(?:import|export)\b[^"'`]*?\bfrom\s*)(["'])(\.{1,2}\/[^"']+)\2/g,
      (_m, prefix: string, quote: string, spec: string) =>
        `${prefix}${quote}${resolveRel(spec)}${quote}`,
    )
    .replace(
      /(\bimport\s*\(\s*)(["'])(\.{1,2}\/[^"']+)\2(\s*\))/g,
      (_m, open: string, quote: string, spec: string, close: string) =>
        `${open}${quote}${resolveRel(spec)}${quote}${close}`,
    );
}

/**
 * Compiles and mounts inline ESM code + CSS in the In-Browser Code Editor Live Preview,
 * capturing console output and runtime errors cleanly.
 */
export async function mountInlinePreviewWidget(
  container: HTMLElement,
  jsCode: string,
  cssCode: string,
  sdk: WidgetSDK,
  onLog: (entry: PreviewConsoleEntry) => void,
  assetBaseUrl?: string,
): Promise<WidgetCleanup> {
  const previewId = `preview-${crypto.randomUUID().slice(0, 8)}`;
  container.dataset.bbWidgetScope = previewId;

  const styleEl = injectScopedStyle(previewId, cssCode);

  if (!window.__BB_PREVIEW_LOGGERS__) {
    window.__BB_PREVIEW_LOGGERS__ = new Map();
  }
  window.__BB_PREVIEW_LOGGERS__.set(previewId, (level, args) => {
    onLog({
      level,
      message: formatLogArgs(args),
      timestamp: Date.now(),
    });
  });

  // Shadow console inside the preview module so console.log/warn/error appear in the editor drawer
  const preamble = `const console = {
  log: (...a) => window.__BB_PREVIEW_LOGGERS__?.get(${JSON.stringify(previewId)})?.("log", a),
  info: (...a) => window.__BB_PREVIEW_LOGGERS__?.get(${JSON.stringify(previewId)})?.("log", a),
  warn: (...a) => window.__BB_PREVIEW_LOGGERS__?.get(${JSON.stringify(previewId)})?.("warn", a),
  error: (...a) => window.__BB_PREVIEW_LOGGERS__?.get(${JSON.stringify(previewId)})?.("error", a),
};\n`;

  const transformedCode = rewriteRelativeImportsForBlob(jsCode, assetBaseUrl);
  const blob = new Blob([preamble, transformedCode], { type: "text/javascript" });
  const blobUrl = URL.createObjectURL(blob);

  let innerCleanup: WidgetCleanup | void;
  try {
    const mod = (await import(/* @vite-ignore */ blobUrl)) as Partial<WidgetModule>;
    if (typeof mod.mount !== "function") {
      throw new Error("index.js must export a mount(container, sdk) function.");
    }
    innerCleanup = await mod.mount(container, sdk);
  } catch (err) {
    styleEl?.remove();
    window.__BB_PREVIEW_LOGGERS__?.delete(previewId);
    URL.revokeObjectURL(blobUrl);
    throw err;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }

  return () => {
    try {
      innerCleanup?.();
    } catch {
      // Ignore cleanup errors
    }
    styleEl?.remove();
    window.__BB_PREVIEW_LOGGERS__?.delete(previewId);
    delete container.dataset.bbWidgetScope;
  };
}
