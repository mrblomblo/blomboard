import type {
  ActionItem,
  ActionRowOptions,
  BadgeOptions,
  DOMContent,
  EmptyStateOptions,
  ErrorStateOptions,
  ItemListOptions,
  MediaGridOptions,
  ProgressBarOptions,
  SearchBarOptions,
  SkeletonOptions,
  StatCardOptions,
  StatGridOptions,
  StatusDotOptions,
  WidgetShellOptions,
  WidgetUI,
} from "./types.js";

function sanitizeHref(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("#")
  ) {
    return trimmed;
  }
  return null;
}

function sanitizeImageSrc(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("data:image/")
  ) {
    return trimmed;
  }
  return null;
}

function appendContent(parent: HTMLElement, content: DOMContent): void {
  if (content === null || content === undefined) return;
  if (typeof content === "string") {
    parent.append(document.createTextNode(content));
    return;
  }
  if (Array.isArray(content)) {
    for (const item of content) {
      appendContent(parent, item);
    }
    return;
  }
  parent.append(content);
}

function createActionControl(item: ActionItem): HTMLElement {
  const variant = item.variant ?? "default";
  const cls =
    variant === "primary"
      ? "bb-ui-btn bb-ui-btn--primary"
      : variant === "danger"
        ? "bb-ui-btn bb-ui-btn--danger"
        : variant === "ghost"
          ? "bb-ui-btn bb-ui-btn--ghost"
          : "bb-ui-btn";

  const safeHref = sanitizeHref(item.href);
  if (safeHref && !item.disabled) {
    const link = document.createElement("a");
    link.className = cls;
    link.href = safeHref;
    if (item.newTab) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    link.textContent = item.label;
    if (item.onClick) {
      link.addEventListener("click", () => item.onClick?.());
    }
    return link;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = cls;
  button.textContent = item.label;
  button.disabled = Boolean(item.disabled);
  if (item.onClick) {
    button.addEventListener("click", () => item.onClick?.());
  }
  return button;
}

export function createWidgetUI(): WidgetUI {
  function Badge(options: BadgeOptions): HTMLElement {
    const el = document.createElement("span");
    el.className = `bb-ui-badge bb-ui-tone--${options.tone ?? "default"}`;
    el.textContent = options.text;
    return el;
  }

  function StatusDot(options: StatusDotOptions): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "bb-ui-status";

    const dot = document.createElement("span");
    dot.className = `bb-ui-status-dot bb-ui-status-dot--${options.status}`;
    dot.setAttribute("aria-hidden", "true");
    wrap.append(dot);

    if (options.label) {
      const label = document.createElement("span");
      label.className = "bb-ui-status-label";
      label.textContent = options.label;
      wrap.append(label);
    }

    if (options.detail) {
      const detail = document.createElement("span");
      detail.className = "bb-ui-status-detail";
      detail.textContent = options.detail;
      wrap.append(detail);
    }

    if (!options.label) {
      wrap.setAttribute("aria-label", `Status: ${options.status}`);
    }

    return wrap;
  }

  function WidgetShell(options: WidgetShellOptions): HTMLElement {
    const article = document.createElement("article");
    article.className = ["bb-widget-shell", options.className].filter(Boolean).join(" ");
    article.dataset.frameless = options.frameless ? "true" : "false";

    const hasHeader =
      !options.frameless &&
      (Boolean(options.title) ||
        Boolean(options.subtitle) ||
        Boolean(options.badge) ||
        Boolean(options.onRefresh) ||
        Boolean(options.headerActions?.length));

    if (hasHeader) {
      const header = document.createElement("header");
      header.className = "bb-widget-header";

      const titleGroup = document.createElement("div");
      titleGroup.className = "bb-widget-title-group";

      if (options.title) {
        const heading = document.createElement("h2");
        heading.className = "bb-widget-title";
        heading.textContent = options.title;
        titleGroup.append(heading);
      }

      if (options.subtitle) {
        const sub = document.createElement("span");
        sub.className = "bb-widget-subtitle";
        sub.textContent = options.subtitle;
        titleGroup.append(sub);
      }

      header.append(titleGroup);

      const controls = document.createElement("div");
      controls.className = "bb-widget-header-actions";

      if (options.badge) {
        controls.append(
          typeof options.badge === "string" ? Badge({ text: options.badge }) : options.badge,
        );
      }

      if (options.headerActions) {
        for (const actionEl of options.headerActions) {
          controls.append(actionEl);
        }
      }

      if (options.onRefresh) {
        const refreshBtn = document.createElement("button");
        refreshBtn.type = "button";
        refreshBtn.className = "bb-ui-icon-btn";
        refreshBtn.title = "Refresh widget";
        refreshBtn.setAttribute("aria-label", "Refresh widget");
        refreshBtn.textContent = "↻";
        refreshBtn.addEventListener("click", () => options.onRefresh?.());
        controls.append(refreshBtn);
      }

      if (controls.childElementCount > 0) {
        header.append(controls);
      }

      article.append(header);
    }

    const body = document.createElement("div");
    body.className = "bb-widget-body";
    appendContent(body, options.content);
    article.append(body);

    if (options.footer !== undefined && options.footer !== null) {
      const footer = document.createElement("footer");
      footer.className = "bb-widget-footer";
      appendContent(footer, options.footer);
      article.append(footer);
    }

    return article;
  }

  function StatCard(options: StatCardOptions): HTMLElement {
    const inner = document.createElement("div");
    inner.className = `bb-ui-stat-card bb-ui-tone--${options.tone ?? "default"}`;

    const label = document.createElement("span");
    label.className = "bb-ui-stat-label";
    label.textContent = options.label;
    inner.append(label);

    const value = document.createElement("strong");
    value.className = "bb-ui-stat-value";
    value.textContent = String(options.value);
    inner.append(value);

    if (options.sublabel) {
      const sub = document.createElement("span");
      sub.className = "bb-ui-stat-sublabel";
      sub.textContent = options.sublabel;
      inner.append(sub);
    }

    const safeHref = sanitizeHref(options.href);
    if (safeHref) {
      const link = document.createElement("a");
      link.className = "bb-ui-stat-link";
      link.href = safeHref;
      if (options.newTab) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      link.append(inner);
      return link;
    }

    return inner;
  }

  function StatGrid(options: StatGridOptions): HTMLElement {
    const grid = document.createElement("div");
    grid.className = "bb-ui-stat-grid";
    if (options.columns && options.columns !== "auto") {
      grid.dataset.cols = String(options.columns);
    }
    for (const item of options.items) {
      grid.append(StatCard(item));
    }
    return grid;
  }

  function ItemList(options: ItemListOptions): HTMLElement {
    if (options.items.length === 0) {
      return EmptyState({ title: options.emptyText ?? "No items to display" });
    }

    const list = document.createElement("ul");
    list.className = options.compact ? "bb-ui-item-list bb-ui-item-list--compact" : "bb-ui-item-list";

    for (const entry of options.items) {
      const li = document.createElement("li");
      li.className = "bb-ui-item-list-entry";

      const safeHref = sanitizeHref(entry.href);
      let row: HTMLElement;
      if (safeHref) {
        const a = document.createElement("a");
        a.href = safeHref;
        if (entry.newTab) {
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        }
        if (entry.onClick) {
          a.addEventListener("click", () => entry.onClick?.());
        }
        row = a;
      } else if (entry.onClick) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.addEventListener("click", () => entry.onClick?.());
        row = btn;
      } else {
        row = document.createElement("div");
      }

      row.className = "bb-ui-item-row";

      if (entry.status) {
        row.append(StatusDot({ status: entry.status }));
      }

      const safeIcon = sanitizeImageSrc(entry.iconUrl);
      if (safeIcon) {
        const img = document.createElement("img");
        img.className = "bb-ui-item-icon";
        img.src = safeIcon;
        img.alt = "";
        img.loading = "lazy";
        row.append(img);
      }

      const main = document.createElement("div");
      main.className = "bb-ui-item-main";

      const title = document.createElement("span");
      title.className = "bb-ui-item-title";
      title.textContent = entry.title;
      main.append(title);

      if (entry.subtitle) {
        const subtitle = document.createElement("span");
        subtitle.className = "bb-ui-item-subtitle";
        subtitle.textContent = entry.subtitle;
        main.append(subtitle);
      }

      row.append(main);

      if (entry.meta || entry.badge) {
        const aside = document.createElement("div");
        aside.className = "bb-ui-item-aside";
        if (entry.badge) {
          aside.append(Badge({ text: entry.badge, tone: entry.badgeTone }));
        }
        if (entry.meta) {
          const meta = document.createElement("span");
          meta.className = "bb-ui-item-meta";
          meta.textContent = entry.meta;
          aside.append(meta);
        }
        row.append(aside);
      }

      li.append(row);
      list.append(li);
    }

    return list;
  }

  function MediaGrid(options: MediaGridOptions): HTMLElement {
    if (options.items.length === 0) {
      return EmptyState({ title: options.emptyText ?? "No media items" });
    }

    const grid = document.createElement("div");
    grid.className = "bb-ui-media-grid";
    if (options.minItemWidthPx) {
      grid.style.setProperty("--bb-media-min", `${options.minItemWidthPx}px`);
    }

    for (const item of options.items) {
      const safeSrc = sanitizeImageSrc(item.src);
      const safeHref = sanitizeHref(item.href);

      const tile = document.createElement("figure");
      tile.className = item.blurred ? "bb-ui-media-tile is-blurred" : "bb-ui-media-tile";

      const mediaWrapper = safeHref ? document.createElement("a") : document.createElement("div");
      mediaWrapper.className = "bb-ui-media-frame";
      if (safeHref && mediaWrapper instanceof HTMLAnchorElement) {
        mediaWrapper.href = safeHref;
        if (item.newTab) {
          mediaWrapper.target = "_blank";
          mediaWrapper.rel = "noopener noreferrer";
        }
      }

      if (safeSrc) {
        const img = document.createElement("img");
        img.className = "bb-ui-media-img";
        img.src = safeSrc;
        img.alt = item.alt;
        img.loading = "lazy";
        if (options.aspectRatio) {
          img.style.aspectRatio = options.aspectRatio;
        }
        mediaWrapper.append(img);
      } else {
        const placeholder = document.createElement("div");
        placeholder.className = "bb-ui-media-placeholder";
        if (options.aspectRatio) {
          placeholder.style.aspectRatio = options.aspectRatio;
        }
        placeholder.textContent = item.alt;
        mediaWrapper.append(placeholder);
      }

      if (item.badge) {
        const badgeWrap = document.createElement("span");
        badgeWrap.className = "bb-ui-media-badge";
        badgeWrap.textContent = item.badge;
        mediaWrapper.append(badgeWrap);
      }

      if (item.caption) {
        const caption = document.createElement("figcaption");
        caption.className = "bb-ui-media-caption";
        caption.textContent = item.caption;
        mediaWrapper.append(caption);
      }

      tile.append(mediaWrapper);
      grid.append(tile);
    }

    return grid;
  }

  function ProgressBar(options: ProgressBarOptions): HTMLElement {
    const max = Math.max(1, options.max ?? 100);
    const clamped = Math.max(0, Math.min(options.value, max));
    const pct = Math.round((clamped / max) * 1000) / 10;

    const wrap = document.createElement("div");
    wrap.className = `bb-ui-progress-wrap bb-ui-tone--${options.tone ?? "primary"}`;

    if (options.label || options.valueText) {
      const top = document.createElement("div");
      top.className = "bb-ui-progress-header";

      const label = document.createElement("span");
      label.className = "bb-ui-progress-label";
      label.textContent = options.label ?? "";
      top.append(label);

      if (options.valueText) {
        const val = document.createElement("span");
        val.className = "bb-ui-progress-value";
        val.textContent = options.valueText;
        top.append(val);
      }
      wrap.append(top);
    }

    const track = document.createElement("div");
    track.className = "bb-ui-progress-track";
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", String(max));
    track.setAttribute("aria-valuenow", String(clamped));
    if (options.label) {
      track.setAttribute("aria-label", options.label);
    }

    const fill = document.createElement("div");
    fill.className = "bb-ui-progress-fill";
    fill.style.inlineSize = `${pct}%`;
    track.append(fill);
    wrap.append(track);

    return wrap;
  }

  function SearchBar(options: SearchBarOptions): HTMLFormElement {
    const form = document.createElement("form");
    form.className = "bb-ui-searchbar";

    const input = document.createElement("input");
    input.type = "search";
    input.className = "bb-ui-search-input";
    input.placeholder = options.placeholder ?? "Search...";
    input.value = options.value ?? "";
    input.setAttribute("aria-label", options.ariaLabel ?? options.placeholder ?? "Search");

    if (options.onInput) {
      input.addEventListener("input", () => options.onInput?.(input.value));
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      options.onSubmit?.(input.value);
    });

    form.append(input);

    if (options.submitLabel) {
      const btn = document.createElement("button");
      btn.type = "submit";
      btn.className = "bb-ui-btn bb-ui-btn--primary";
      btn.textContent = options.submitLabel;
      form.append(btn);
    }

    return form;
  }

  function ActionRow(options: ActionRowOptions): HTMLElement {
    const row = document.createElement("div");
    row.className = `bb-ui-action-row bb-ui-align--${options.align ?? "start"}`;
    for (const action of options.actions) {
      row.append(createActionControl(action));
    }
    return row;
  }

  function Skeleton(options: SkeletonOptions = {}): HTMLElement {
    const wrap = document.createElement("div");
    const variant = options.variant ?? "lines";
    wrap.className = `bb-ui-skeleton bb-ui-skeleton--${variant}`;
    wrap.setAttribute("aria-busy", "true");
    wrap.setAttribute("aria-label", "Loading");

    const count = options.lines ?? (variant === "grid" ? 6 : 3);
    for (let i = 0; i < count; i++) {
      const bar = document.createElement("div");
      bar.className = "bb-ui-skeleton-block";
      wrap.append(bar);
    }
    return wrap;
  }

  function EmptyState(options: EmptyStateOptions): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "bb-ui-empty";

    const title = document.createElement("p");
    title.className = "bb-ui-empty-title";
    title.textContent = options.title;
    wrap.append(title);

    if (options.description) {
      const desc = document.createElement("p");
      desc.className = "bb-ui-empty-desc";
      desc.textContent = options.description;
      wrap.append(desc);
    }

    if (options.action) {
      wrap.append(createActionControl(options.action));
    }

    return wrap;
  }

  function ErrorState(options: ErrorStateOptions): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "bb-ui-error";
    wrap.setAttribute("role", "alert");

    const title = document.createElement("p");
    title.className = "bb-ui-error-title";
    title.textContent = options.title ?? "Widget error";
    wrap.append(title);

    const msg = document.createElement("p");
    msg.className = "bb-ui-error-msg";
    msg.textContent = options.message;
    wrap.append(msg);

    if (options.onRetry) {
      wrap.append(
        createActionControl({
          label: options.retryLabel ?? "Retry",
          variant: "default",
          onClick: options.onRetry,
        }),
      );
    }

    return wrap;
  }

  return {
    WidgetShell,
    StatCard,
    StatGrid,
    ItemList,
    MediaGrid,
    ProgressBar,
    StatusDot,
    SearchBar,
    ActionRow,
    Badge,
    Skeleton,
    EmptyState,
    ErrorState,
  };
}
