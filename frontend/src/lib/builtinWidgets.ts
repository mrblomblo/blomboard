import type { WidgetModule, WidgetSDK } from "@blomboard/widget-sdk";

function createClockModule(): WidgetModule {
  return {
    mount(container, sdk) {
      const cfg = sdk.config();
      const use24h = cfg.use24h !== false;
      const showSeconds = cfg.showSeconds !== false;
      const showDate = cfg.showDate !== false;
      const greeting = typeof cfg.greeting === "string" ? cfg.greeting.trim() : "";
      const timezone = typeof cfg.timezone === "string" ? cfg.timezone.trim() : "";
      const align =
        cfg.align === "left" || cfg.align === "right" || cfg.align === "center"
          ? cfg.align
          : "center";

      const wrap = document.createElement("div");
      wrap.style.display = "flex";
      wrap.style.flexDirection = "column";
      wrap.style.justifyContent = "center";
      wrap.style.blockSize = "100%";
      wrap.style.textAlign = align;
      wrap.style.alignItems =
        align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";

      if (greeting) {
        const greetEl = document.createElement("div");
        greetEl.className = "text-xs text-secondary";
        greetEl.style.marginBottom = "0.25rem";
        greetEl.textContent = greeting;
        wrap.append(greetEl);
      }

      const timeEl = document.createElement("div");
      timeEl.className = "font-mono-bb text-main tabular-nums";
      timeEl.style.fontSize = "clamp(1.75rem, 11cqi, 3.75rem)";
      timeEl.style.fontWeight = "500";
      timeEl.style.lineHeight = "1.05";
      timeEl.style.letterSpacing = "-0.02em";
      wrap.append(timeEl);

      const dateEl = document.createElement("div");
      dateEl.className = "text-xs text-secondary";
      dateEl.style.marginTop = "0.35rem";
      if (showDate) {
        wrap.append(dateEl);
      }

      const renderTime = () => {
        const now = new Date();
        const tzOpts = timezone ? { timeZone: timezone } : {};
        try {
          timeEl.textContent = now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            ...(showSeconds ? { second: "2-digit" } : {}),
            hour12: !use24h,
            ...tzOpts,
          });
          if (showDate) {
            dateEl.textContent = now.toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
              ...tzOpts,
            });
          }
        } catch {
          timeEl.textContent = now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            ...(showSeconds ? { second: "2-digit" } : {}),
            hour12: !use24h,
          });
          if (showDate) {
            dateEl.textContent = `Invalid timezone: ${timezone}`;
          }
        }
      };

      renderTime();
      const timer = window.setInterval(renderTime, 1000);

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          frameless: sdk.frameless(),
          content: wrap,
        }),
      );

      return () => {
        window.clearInterval(timer);
      };
    },
  };
}

function createOmniboxPreviewModule(): WidgetModule {
  return {
    mount(container, sdk) {
      const cfg = sdk.config();
      const placeholder =
        typeof cfg.placeholder === "string" && cfg.placeholder.trim()
          ? cfg.placeholder
          : "Search, type a !bang, URL, math, or unit conversion...";
      const showHints = cfg.showBangsHint !== false;

      const body = document.createElement("div");
      body.style.display = "flex";
      body.style.flexDirection = "column";
      body.style.justifyContent = "center";
      body.style.gap = "0.55rem";
      body.style.blockSize = "100%";

      const bar = sdk.ui.SearchBar({
        placeholder,
        submitLabel: "Search",
        onSubmit: (raw) => {
          const trimmed = raw.trim();
          if (!trimmed) return;
          if (/^https?:\/\//i.test(trimmed)) {
            window.location.href = trimmed;
          } else {
            window.location.href = `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
          }
        },
      });
      body.append(bar);

      if (showHints) {
        const hints = document.createElement("div");
        hints.style.display = "flex";
        hints.style.flexWrap = "wrap";
        hints.style.gap = "0.35rem";
        hints.append(
          sdk.ui.Badge({ text: "!gh GitHub" }),
          sdk.ui.Badge({ text: "!yt YouTube" }),
          sdk.ui.Badge({ text: "!bb Blombooru" }),
        );
        body.append(hints);
      }

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          frameless: sdk.frameless(),
          content: body,
        }),
      );
    },
  };
}

function createBookmarksPreviewModule(): WidgetModule {
  return {
    mount(container, sdk) {
      const cfg = sdk.config();
      const compact = Boolean(cfg.compact);
      const favoritesOnly = Boolean(cfg.favoritesOnly);

      const content = sdk.ui.ItemList({
        compact,
        items: [
          {
            title: "Bookmarks",
            subtitle: favoritesOnly
              ? "Showing favorites only (full bookmark management arrives in Phase 3)"
              : "Full bookmark categories, favicons, and import/export arrive in Phase 3",
          },
          {
            title: "Customize layout",
            subtitle: "Press E or click Edit to move and resize widgets",
          },
        ],
      });

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          subtitle: favoritesOnly ? "Favorites" : undefined,
          frameless: sdk.frameless(),
          content,
        }),
      );
    },
  };
}

function createServiceWidgetPreview(
  sdk: WidgetSDK,
  opts: {
    serviceLabel: string;
    renderConfigured: (baseUrl: string) => HTMLElement;
  },
): HTMLElement {
  const cfg = sdk.config();
  const baseUrl = typeof cfg.baseUrl === "string" ? cfg.baseUrl.trim().replace(/\/+$/, "") : "";

  if (!baseUrl) {
    return sdk.ui.WidgetShell({
      title: sdk.title(),
      frameless: sdk.frameless(),
      content: sdk.ui.EmptyState({
        title: `Set your ${opts.serviceLabel} URL`,
        description: `Enter your ${opts.serviceLabel} instance URL in widget settings.`,
        action: sdk.isAdmin()
          ? {
              label: "Configure widget",
              variant: "primary",
              onClick: () => sdk.openSettings(),
            }
          : undefined,
      }),
    });
  }

  return sdk.ui.WidgetShell({
    title: sdk.title(),
    subtitle: baseUrl,
    frameless: sdk.frameless(),
    content: opts.renderConfigured(baseUrl),
    footer: sdk.ui.ActionRow({
      align: "between",
      actions: [{ label: `Open ${opts.serviceLabel}`, href: baseUrl, newTab: true, variant: "ghost" }],
    }),
  });
}

const BUILTIN_MODULES: Record<string, WidgetModule> = {
  "core.clock": createClockModule(),
  "core.omnibox": createOmniboxPreviewModule(),
  "core.bookmarks": createBookmarksPreviewModule(),

  "blom.booru.feed": {
    mount(container, sdk) {
      const cfg = sdk.config();
      const limit = typeof cfg.limit === "number" ? Math.min(6, Math.max(1, cfg.limit)) : 6;
      const tags = typeof cfg.tags === "string" && cfg.tags.trim() ? cfg.tags.trim() : "all posts";

      container.replaceChildren(
        createServiceWidgetPreview(sdk, {
          serviceLabel: "Blombooru",
          renderConfigured: () =>
            sdk.ui.MediaGrid({
              aspectRatio: "1/1",
              minItemWidthPx: 84,
              items: Array.from({ length: limit }, (_, idx) => ({
                src: "",
                alt: `#${idx + 1} (${tags})`,
              })),
            }),
        }),
      );
    },
  },

  "blom.booru.stats": {
    mount(container, sdk) {
      container.replaceChildren(
        createServiceWidgetPreview(sdk, {
          serviceLabel: "Blombooru",
          renderConfigured: () =>
            sdk.ui.StatGrid({
              items: [
                { label: "Posts", value: "--", sublabel: "Live proxy in Phase 4", tone: "primary" },
                { label: "Tags", value: "--" },
              ],
            }),
        }),
      );
    },
  },

  "blom.book.continue": {
    mount(container, sdk) {
      container.replaceChildren(
        createServiceWidgetPreview(sdk, {
          serviceLabel: "Blombook",
          renderConfigured: () => {
            const box = document.createElement("div");
            box.style.display = "flex";
            box.style.flexDirection = "column";
            box.style.gap = "0.65rem";
            box.append(
              sdk.ui.ProgressBar({
                label: "Live reading progress syncs in Phase 4",
                value: 64,
                valueText: "64%",
                tone: "primary",
              }),
            );
            return box;
          },
        }),
      );
    },
  },

  "blom.book.library": {
    mount(container, sdk) {
      container.replaceChildren(
        createServiceWidgetPreview(sdk, {
          serviceLabel: "Blombook",
          renderConfigured: () =>
            sdk.ui.StatGrid({
              items: [
                { label: "Reading", value: "--", tone: "primary" },
                { label: "Finished", value: "--", tone: "success" },
                { label: "Unread", value: "--" },
              ],
            }),
        }),
      );
    },
  },

  "blom.brain.ask": {
    mount(container, sdk) {
      container.replaceChildren(
        createServiceWidgetPreview(sdk, {
          serviceLabel: "Blombrain",
          renderConfigured: (baseUrl) =>
            sdk.ui.SearchBar({
              placeholder: "Ask Blombrain...",
              submitLabel: "Ask",
              onSubmit: (q) => {
                if (!q.trim()) return;
                window.open(
                  `${baseUrl}/?q=${encodeURIComponent(q.trim())}`,
                  "_blank",
                  "noopener,noreferrer",
                );
              },
            }),
        }),
      );
    },
  },

  "blom.brain.chats": {
    mount(container, sdk) {
      container.replaceChildren(
        createServiceWidgetPreview(sdk, {
          serviceLabel: "Blombrain",
          renderConfigured: () =>
            sdk.ui.EmptyState({
              title: "Blombrain configured",
              description: "Recent conversations sync in Phase 4.",
            }),
        }),
      );
    },
  },

  "util.health": {
    mount(container, sdk) {
      const cfg = sdk.config();
      const rawTargets = typeof cfg.targetsText === "string" ? cfg.targetsText.trim() : "";
      const parsed = rawTargets
        ? rawTargets
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              const [name, url] = line.split("|").map((p) => p.trim());
              return {
                title: name || url || "Target",
                subtitle: url || undefined,
                status: "unknown" as const,
                meta: "Pending",
                href: url,
                newTab: true,
              };
            })
        : [
            {
              title: "Blomboard API",
              subtitle: "/api/health",
              status: "up" as const,
              meta: "Online",
            },
          ];

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          frameless: sdk.frameless(),
          content: sdk.ui.ItemList({ items: parsed, compact: true }),
        }),
      );
    },
  },

  "util.notes": {
    mount(container, sdk) {
      const textarea = document.createElement("textarea");
      textarea.className = "bb-input";
      textarea.style.blockSize = "100%";
      textarea.style.minBlockSize = "96px";
      textarea.style.resize = "none";
      textarea.placeholder = sdk.isAdmin()
        ? "Write quick notes..."
        : "Sign in as admin to edit notes.";
      textarea.readOnly = !sdk.isAdmin();

      let saveTimer: number | undefined;
      let disposed = false;

      void sdk.store.get<string>("scratchpad").then((saved) => {
        if (!disposed && typeof saved === "string") {
          textarea.value = saved;
        }
      });

      const onInput = () => {
        if (!sdk.isAdmin()) return;
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          void sdk.store.set("scratchpad", textarea.value);
        }, 450);
      };

      textarea.addEventListener("input", onInput);

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          frameless: sdk.frameless(),
          content: textarea,
        }),
      );

      return () => {
        disposed = true;
        window.clearTimeout(saveTimer);
        textarea.removeEventListener("input", onInput);
      };
    },
  },

  "util.weather": {
    mount(container, sdk) {
      const cfg = sdk.config();
      const location =
        typeof cfg.location === "string" && cfg.location.trim() ? cfg.location.trim() : "Not set";
      const unitLabel = cfg.units === "fahrenheit" ? "°F" : "°C";

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          subtitle: location,
          frameless: sdk.frameless(),
          content: sdk.ui.StatGrid({
            items: [
              { label: "Location", value: location, tone: "primary" },
              { label: "Units", value: unitLabel, sublabel: "Live weather in Phase 4" },
            ],
          }),
        }),
      );
    },
  },

  "util.rss": {
    mount(container, sdk) {
      const cfg = sdk.config();
      const raw = typeof cfg.feedsText === "string" ? cfg.feedsText.trim() : "";
      const feeds = raw
        ? raw
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
        : [];

      container.replaceChildren(
        sdk.ui.WidgetShell({
          title: sdk.title(),
          subtitle: feeds.length > 0 ? `${feeds.length} feeds` : undefined,
          frameless: sdk.frameless(),
          content:
            feeds.length > 0
              ? sdk.ui.ItemList({
                  compact: true,
                  items: feeds.map((url) => ({
                    title: url,
                    subtitle: "Server-side feed parsing activates in Phase 4",
                    href: url,
                    newTab: true,
                  })),
                })
              : sdk.ui.EmptyState({
                  title: "No feeds configured",
                  description: "Add RSS or Atom feed URLs in widget settings.",
                  action: sdk.isAdmin()
                    ? {
                        label: "Add feeds",
                        variant: "primary",
                        onClick: () => sdk.openSettings(),
                      }
                    : undefined,
                }),
        }),
      );
    },
  },
};

export function resolveBuiltinWidgetModule(widgetId: string): WidgetModule | null {
  return BUILTIN_MODULES[widgetId] ?? null;
}
