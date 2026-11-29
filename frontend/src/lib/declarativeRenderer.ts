import { extractJsonPath, formatExtractedValue } from "@blomboard/shared";
import type { WidgetCleanup, WidgetSDK } from "@blomboard/widget-sdk";

function safeHttpHref(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return undefined;
}

/**
 * Zero-JavaScript renderer for No-Code Custom API widgets (renderer: "declarative").
 * Fetches JSON through the Hono declarative proxy and maps fields to @blomboard/widget-sdk UI primitives.
 */
export function mountDeclarativeWidget(
  container: HTMLElement,
  sdk: WidgetSDK,
): WidgetCleanup {
  const spec = sdk.manifest.declarative;
  if (!spec) {
    container.replaceChildren(
      sdk.ui.WidgetShell({
        title: sdk.title(),
        frameless: sdk.frameless(),
        content: sdk.ui.ErrorState({
          title: "Missing declarative spec",
          message: "This declarative widget does not define a 'declarative' configuration block.",
        }),
      }),
    );
    return () => {};
  }

  let destroyed = false;
  let timerId: number | undefined;
  let loading = true;
  let errorMsg: string | null = null;
  let payload: unknown = null;

  function renderContent(): HTMLElement {
    if (errorMsg) {
      return sdk.ui.ErrorState({
        title: "Fetch failed",
        message: errorMsg,
        retryLabel: "Retry",
        onRetry: () => void fetchData(),
      });
    }

    if (loading && payload === null) {
      return sdk.ui.Skeleton({
        variant: spec!.template === "media-grid" ? "grid" : "lines",
        lines: spec!.template === "media-grid" ? 6 : 3,
      });
    }

    if (payload === null || payload === undefined) {
      return sdk.ui.EmptyState({
        title: sdk.title(),
        description: spec!.emptyMessage,
      });
    }

    if (spec!.template === "stat-grid") {
      if (spec!.fields.length === 0) {
        return sdk.ui.EmptyState({
          title: "No fields mapped",
          description: "Edit this widget in the No-Code Builder to add JSON path fields.",
        });
      }
      const items = spec!.fields.map((field) => {
        const val = extractJsonPath(payload, field.path);
        return {
          label: field.label,
          value: formatExtractedValue(val, field.suffix ?? ""),
          tone: field.tone ?? "default",
        };
      });
      return sdk.ui.StatGrid({
        columns: items.length <= 2 ? 2 : "auto",
        items,
      });
    }

    if (spec!.template === "key-value") {
      if (spec!.fields.length === 0) {
        return sdk.ui.EmptyState({
          title: "No fields mapped",
          description: "Edit this widget in the No-Code Builder to add key-value JSON paths.",
        });
      }
      return sdk.ui.ItemList({
        compact: true,
        items: spec!.fields.map((field) => {
          const val = extractJsonPath(payload, field.path);
          return {
            title: field.label,
            meta: formatExtractedValue(val, field.suffix ?? ""),
          };
        }),
      });
    }

    // item-list or media-grid
    const extracted = spec!.itemsPath ? extractJsonPath(payload, spec!.itemsPath) : payload;
    const rows = Array.isArray(extracted) ? extracted.slice(0, spec!.maxItems) : [];

    if (rows.length === 0) {
      return sdk.ui.EmptyState({
        title: sdk.title(),
        description: spec!.emptyMessage,
      });
    }

    if (spec!.template === "media-grid") {
      return sdk.ui.MediaGrid({
        minItemWidthPx: 88,
        items: rows
          .map((row, idx) => {
            const titleVal = spec!.titlePath ? extractJsonPath(row, spec!.titlePath) : undefined;
            const imgVal = spec!.imagePath ? extractJsonPath(row, spec!.imagePath) : undefined;
            const linkVal = spec!.linkPath ? extractJsonPath(row, spec!.linkPath) : undefined;
            const badgeVal = spec!.badgePath ? extractJsonPath(row, spec!.badgePath) : undefined;
            const label =
              titleVal !== undefined && titleVal !== null
                ? formatExtractedValue(titleVal)
                : `Item ${idx + 1}`;
            const src = typeof imgVal === "string" ? imgVal.trim() : "";
            return {
              src,
              alt: label,
              caption: label,
              href: safeHttpHref(linkVal),
              badge:
                badgeVal !== undefined && badgeVal !== null && String(badgeVal).trim()
                  ? formatExtractedValue(badgeVal)
                  : undefined,
            };
          })
          .filter((item) => item.src.length > 0),
      });
    }

    // item-list
    return sdk.ui.ItemList({
      compact: true,
      items: rows.map((row, idx) => {
        const titleVal = spec!.titlePath ? extractJsonPath(row, spec!.titlePath) : row;
        const subtitleVal = spec!.subtitlePath ? extractJsonPath(row, spec!.subtitlePath) : undefined;
        const metaVal = spec!.metaPath ? extractJsonPath(row, spec!.metaPath) : undefined;
        const linkVal = spec!.linkPath ? extractJsonPath(row, spec!.linkPath) : undefined;
        const badgeVal = spec!.badgePath ? extractJsonPath(row, spec!.badgePath) : undefined;
        const imgVal = spec!.imagePath ? extractJsonPath(row, spec!.imagePath) : undefined;
        return {
          title:
            titleVal !== undefined && titleVal !== null
              ? formatExtractedValue(titleVal)
              : `Item ${idx + 1}`,
          subtitle:
            subtitleVal !== undefined && subtitleVal !== null && String(subtitleVal).trim()
              ? formatExtractedValue(subtitleVal)
              : undefined,
          meta:
            metaVal !== undefined && metaVal !== null && String(metaVal).trim()
              ? formatExtractedValue(metaVal)
              : undefined,
          href: safeHttpHref(linkVal),
          iconUrl: typeof imgVal === "string" && /^https?:\/\//i.test(imgVal) ? imgVal : undefined,
          badge:
            badgeVal !== undefined && badgeVal !== null && String(badgeVal).trim()
              ? formatExtractedValue(badgeVal)
              : undefined,
        };
      }),
    });
  }

  function render(): void {
    if (destroyed) return;
    const shell = sdk.ui.WidgetShell({
      title: sdk.title(),
      frameless: sdk.frameless(),
      onRefresh: () => void fetchData(),
      content: renderContent(),
    });
    container.replaceChildren(shell);
  }

  async function fetchData(): Promise<void> {
    if (destroyed) return;
    loading = true;
    errorMsg = null;
    render();
    try {
      const res = await sdk.proxyFetch(spec!.ruleId);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string; detail?: string } | null;
        throw new Error(errBody?.error ?? errBody?.detail ?? `Upstream returned HTTP ${res.status}`);
      }
      payload = await res.json();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "Failed to load data.";
    } finally {
      loading = false;
      render();
    }
  }

  void fetchData();
  if (spec.refreshSeconds > 0) {
    timerId = window.setInterval(() => void fetchData(), Math.max(10, spec.refreshSeconds) * 1000);
  }

  return () => {
    destroyed = true;
    window.clearInterval(timerId);
  };
}
