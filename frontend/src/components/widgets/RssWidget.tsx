import type { RssFeedItem } from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import type { CoreWidgetProps } from "./ClockWidget";

function formatFeedAge(ts: number | null): string {
  if (!ts) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export const RssWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  const [items, setItems] = createSignal<RssFeedItem[]>([]);
  const [feedErrors, setFeedErrors] = createSignal<string[]>([]);
  const [loading, setLoading] = createSignal(false);

  const cfg = () => props.instance.config;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;
  const limit = () => {
    const raw = cfg().limit;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 1 && n <= 30 ? n : 8;
  };

  const feeds = createMemo(() => {
    const raw = cfg().feedsText;
    if (typeof raw !== "string") return [];
    return raw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l));
  });

  async function loadFeeds(): Promise<void> {
    const list = feeds();
    if (list.length === 0) return;
    setLoading(true);
    setFeedErrors([]);
    try {
      const res = await api.fetchRss(list, limit());
      setItems(res.items);
      setFeedErrors(res.errors);
    } catch (err) {
      setFeedErrors([err instanceof Error ? err.message : "Failed to fetch RSS feeds."]);
    } finally {
      setLoading(false);
    }
  }

  createEffect(
    () => ({ key: JSON.stringify(feeds()), l: limit() }),
    () => {
      if (feeds().length > 0) void loadFeeds();
      else {
        setItems([]);
        setFeedErrors([]);
      }
    },
  );

  return (
    <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
          </div>
          <Show when={feeds().length > 0}>
            <button type="button" class="bb-ui-icon-btn" onClick={() => void loadFeeds()} title="Refresh feeds">
              ↻
            </button>
          </Show>
        </header>
      </Show>

      <div class="bb-widget-body flex flex-col gap-2">
        <Show
          when={feeds().length > 0}
          fallback={
            <div class="bb-ui-empty">
              <p class="bb-ui-empty-title">No feeds configured</p>
              <p class="bb-ui-empty-desc">Add RSS or Atom feed URLs in widget options.</p>
              <Show when={app.state.auth?.authenticated}>
                <button
                  type="button"
                  class="bb-btn-primary mt-1"
                  onClick={() => board.openInstanceSettings(props.instance.id)}
                >
                  Add feeds
                </button>
              </Show>
            </div>
          }
        >
          <Show when={feedErrors().length > 0 && items().length === 0}>
            <div class="bb-ui-error" role="alert">
              <p class="bb-ui-error-title">Feed error</p>
              <p class="bb-ui-error-msg">{feedErrors()[0]}</p>
              <button type="button" class="bb-ui-btn" onClick={() => void loadFeeds()}>
                Retry
              </button>
            </div>
          </Show>

          <Show when={loading() && items().length === 0}>
            <div class="bb-ui-skeleton" aria-busy="true">
              <div class="bb-ui-skeleton-block" />
              <div class="bb-ui-skeleton-block" />
              <div class="bb-ui-skeleton-block" />
            </div>
          </Show>

          <Show when={items().length > 0}>
            <ul class="bb-ui-item-list bb-ui-item-list--compact">
              <For each={items()}>
                {(item) => (
                  <li class="bb-ui-item-list-entry">
                    <a
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="bb-ui-item-row"
                    >
                      <div class="bb-ui-item-main">
                        <span class="bb-ui-item-title">{item.title}</span>
                        <span class="bb-ui-item-subtitle">{item.source}</span>
                      </div>
                      <Show when={item.publishedAt}>
                        <div class="bb-ui-item-aside">
                          <span class="bb-ui-item-meta">{formatFeedAge(item.publishedAt)}</span>
                        </div>
                      </Show>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
    </article>
  );
};
