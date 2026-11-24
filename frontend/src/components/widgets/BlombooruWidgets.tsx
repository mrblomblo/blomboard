import { createEffect, createSignal, For, Show, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import type { CoreWidgetProps } from "./ClockWidget";

interface BlombooruMediaItem {
  id: number;
  filename?: string;
  file_type?: string;
  rating?: string;
  width?: number | null;
  height?: number | null;
}

interface BlombooruMediaListResponse {
  items?: BlombooruMediaItem[];
  total?: number;
  page?: number;
  pages?: number;
}

interface BlombooruInstanceInfo {
  app_name?: string;
  app_version?: string;
  auth_required?: boolean;
  access_level?: string;
}

interface BlombooruAlbumStats {
  total_albums?: number;
  root_albums?: number;
  total_media_in_albums?: number;
}

async function readBlombooruError(res: Response): Promise<string> {
  const errData = (await res.json().catch(() => null)) as {
    detail?: string;
    error?: string;
  } | null;
  const raw = errData?.detail ?? errData?.error;
  if (res.status === 401) {
    return raw
      ? `${raw}. Add a read API key in widget settings.`
      : "Authentication required. Add a read API key in widget settings.";
  }
  return raw ?? `Blombooru returned HTTP ${res.status}`;
}

export const BlombooruFeedWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  const [items, setItems] = createSignal<BlombooruMediaItem[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const cfg = () => props.instance.config;
  const baseUrl = () => {
    const raw = cfg().baseUrl;
    return typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  };
  const tags = () => {
    const raw = cfg().tags;
    return typeof raw === "string" ? raw.trim() : "";
  };
  const rating = () => {
    const raw = cfg().rating;
    return raw === "safe" || raw === "questionable" || raw === "explicit" ? raw : "all";
  };
  const limit = () => {
    const raw = cfg().limit;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 1 && n <= 24 ? Math.round(n) : 6;
  };
  const order = () => (cfg().order === "random" ? "random" : "recent");
  const blurExplicit = () => cfg().blurExplicit !== false;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;

  async function loadMedia(): Promise<void> {
    if (!baseUrl()) return;
    setLoading(true);
    setError(null);
    try {
      const useSearch = tags().length > 0 || order() === "random";
      const params = new URLSearchParams({
        page: "1",
        limit: String(limit()),
      });
      if (rating() !== "all") {
        params.set("rating", rating());
      }

      let ruleId: "search" | "media";
      if (useSearch) {
        ruleId = "search";
        let q = tags();
        if (order() === "random" && !/\b(?:order|sort):/i.test(q)) {
          const seed = Math.floor(Math.random() * 1_000_000_000);
          q = q ? `${q} order:random:${seed}` : `order:random:${seed}`;
        }
        params.set("q", q);
      } else {
        ruleId = "media";
        params.set("sort", "uploaded_at");
        params.set("order", "desc");
      }

      const res = await fetch(
        `/api/widgets/instances/${encodeURIComponent(props.instance.id)}/proxy/${ruleId}?${params.toString()}`,
        { credentials: "include" },
      );
      if (!res.ok) {
        throw new Error(await readBlombooruError(res));
      }

      const data = (await res.json()) as BlombooruMediaListResponse;
      const list = Array.isArray(data?.items) ? data.items : [];
      setItems(list.slice(0, limit()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load media.");
    } finally {
      setLoading(false);
    }
  }

  createEffect(
    () => ({
      id: props.instance.id,
      base: baseUrl(),
      t: tags(),
      r: rating(),
      l: limit(),
      o: order(),
    }),
    ({ base }) => {
      if (base) {
        void loadMedia();
      } else {
        setItems([]);
        setError(null);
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
          <div class="bb-widget-header-actions">
            <Show when={baseUrl()}>
              <button
                type="button"
                class="bb-ui-icon-btn"
                title="Refresh media"
                aria-label="Refresh media"
                onClick={() => void loadMedia()}
              >
                ↻
              </button>
            </Show>
          </div>
        </header>
      </Show>

      <div class="bb-widget-body">
        <Show
          when={baseUrl()}
          fallback={
            <div class="bb-ui-empty">
              <p class="bb-ui-empty-title">Configure Blombooru</p>
              <p class="bb-ui-empty-desc">Set your Blombooru instance URL in widget settings.</p>
              <Show when={app.state.auth?.authenticated}>
                <button
                  type="button"
                  class="bb-btn-primary mt-1"
                  onClick={() => board.openInstanceSettings(props.instance.id)}
                >
                  Open settings
                </button>
              </Show>
            </div>
          }
        >
          <Show when={error()}>
            {(msg) => (
              <div class="bb-ui-error" role="alert">
                <p class="bb-ui-error-title">Blombooru error</p>
                <p class="bb-ui-error-msg">{msg()}</p>
                <button type="button" class="bb-ui-btn" onClick={() => void loadMedia()}>
                  Retry
                </button>
              </div>
            )}
          </Show>

          <Show when={loading() && items().length === 0 && !error()}>
            <div class="bb-ui-skeleton bb-ui-skeleton--grid" aria-busy="true">
              <For each={Array.from({ length: Math.min(6, limit()) })}>
                {() => <div class="bb-ui-skeleton-block" />}
              </For>
            </div>
          </Show>

          <Show when={!error() && items().length > 0}>
            <div class="bb-ui-media-grid" style={{ "--bb-media-min": "88px" }}>
              <For each={items()}>
                {(item) => {
                  const thumbSrc = () =>
                    `/api/widgets/instances/${encodeURIComponent(props.instance.id)}/proxy/thumbnail?__path=${encodeURIComponent(`${item.id}/thumbnail`)}`;
                  const isBlurred = () => {
                    const r = (item.rating ?? "").toLowerCase();
                    return blurExplicit() && (r === "explicit" || r === "questionable");
                  };
                  const badgeText = () => {
                    if (item.file_type === "video") return "VID";
                    if (item.file_type === "gif") return "GIF";
                    return null;
                  };
                  return (
                    <figure class={["bb-ui-media-tile", { "is-blurred": isBlurred() }]}>
                      <a
                        class="bb-ui-media-frame"
                        href={`${baseUrl()}/media/${item.id}`}
                        title={item.filename ?? `Media #${item.id}`}
                      >
                        <img
                          class="bb-ui-media-img"
                          src={thumbSrc()}
                          alt={item.filename ?? `Media #${item.id}`}
                          loading="lazy"
                        />
                        <Show when={badgeText()}>
                          {(badge) => <span class="bb-ui-media-badge">{badge()}</span>}
                        </Show>
                      </a>
                    </figure>
                  );
                }}
              </For>
            </div>
          </Show>

          <Show when={!loading() && !error() && items().length === 0}>
            <div class="bb-ui-empty">
              <p class="bb-ui-empty-title">No media found</p>
              <p class="bb-ui-empty-desc">Try adjusting the search query or rating filter in widget settings.</p>
            </div>
          </Show>
        </Show>
      </div>
    </article>
  );
};

export const BlombooruStatsWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  const [mediaCount, setMediaCount] = createSignal<string>("--");
  const [albumCount, setAlbumCount] = createSignal<string>("--");
  const [versionLabel, setVersionLabel] = createSignal<string>("");
  const [searchTerm, setSearchTerm] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);

  const cfg = () => props.instance.config;
  const baseUrl = () => {
    const raw = cfg().baseUrl;
    return typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  };
  const showQuickSearch = () => cfg().showQuickSearch !== false;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;

  async function loadStats(): Promise<void> {
    if (!baseUrl()) return;
    setError(null);
    try {
      const prefix = `/api/widgets/instances/${encodeURIComponent(props.instance.id)}/proxy`;
      const [infoRes, mediaRes, albumsRes] = await Promise.all([
        fetch(`${prefix}/info`, { credentials: "include" }),
        fetch(`${prefix}/media?limit=1&page=1`, { credentials: "include" }),
        fetch(`${prefix}/albums`, { credentials: "include" }),
      ]);

      if (infoRes.ok) {
        const info = (await infoRes.json()) as BlombooruInstanceInfo;
        setVersionLabel(info.app_version ? `v${info.app_version}` : "");
      }

      if (!mediaRes.ok) {
        throw new Error(await readBlombooruError(mediaRes));
      }

      const mediaData = (await mediaRes.json()) as BlombooruMediaListResponse;
      if (typeof mediaData?.total === "number") {
        setMediaCount(mediaData.total.toLocaleString());
      } else {
        setMediaCount("0");
      }

      if (albumsRes.ok) {
        const albumsData = (await albumsRes.json()) as BlombooruAlbumStats;
        if (typeof albumsData?.total_albums === "number") {
          setAlbumCount(albumsData.total_albums.toLocaleString());
        } else {
          setAlbumCount("--");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach Blombooru.");
    }
  }

  createEffect(
    () => ({ id: props.instance.id, base: baseUrl() }),
    ({ base }) => {
      if (base) {
        void loadStats();
      } else {
        setMediaCount("--");
        setAlbumCount("--");
        setVersionLabel("");
        setError(null);
      }
    },
  );

  function handleSearch(e: SubmitEvent): void {
    e.preventDefault();
    if (!baseUrl()) return;
    const q = searchTerm().trim();
    const url = q ? `${baseUrl()}/?q=${encodeURIComponent(q)}` : `${baseUrl()}/`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
            <Show when={versionLabel()}>
              <span class="bb-widget-subtitle">{versionLabel()}</span>
            </Show>
          </div>
          <Show when={baseUrl()}>
            <button
              type="button"
              class="bb-ui-icon-btn"
              onClick={() => void loadStats()}
              title="Refresh"
              aria-label="Refresh Blombooru stats"
            >
              ↻
            </button>
          </Show>
        </header>
      </Show>

      <div class="bb-widget-body flex flex-col gap-3">
        <Show
          when={baseUrl()}
          fallback={
            <div class="bb-ui-empty">
              <p class="bb-ui-empty-title">Configure Blombooru</p>
              <Show when={app.state.auth?.authenticated}>
                <button
                  type="button"
                  class="bb-btn-primary mt-1"
                  onClick={() => board.openInstanceSettings(props.instance.id)}
                >
                  Open settings
                </button>
              </Show>
            </div>
          }
        >
          <Show when={error()}>
            {(msg) => (
              <div class="bb-ui-error" role="alert">
                <p class="bb-ui-error-title">Blombooru error</p>
                <p class="bb-ui-error-msg">{msg()}</p>
              </div>
            )}
          </Show>

          <div class="bb-ui-stat-grid" data-cols="2">
            <a class="bb-ui-stat-link" href={`${baseUrl()}/`} target="_blank" rel="noopener noreferrer">
              <div class="bb-ui-stat-card bb-ui-tone--primary">
                <span class="bb-ui-stat-label">Media</span>
                <strong class="bb-ui-stat-value">{mediaCount()}</strong>
              </div>
            </a>
            <a class="bb-ui-stat-link" href={`${baseUrl()}/albums`} target="_blank" rel="noopener noreferrer">
              <div class="bb-ui-stat-card">
                <span class="bb-ui-stat-label">Albums</span>
                <strong class="bb-ui-stat-value">{albumCount()}</strong>
              </div>
            </a>
          </div>

          <Show when={showQuickSearch()}>
            <form onSubmit={handleSearch} class="bb-ui-searchbar">
              <input
                type="search"
                class="bb-ui-search-input"
                placeholder="Search Blombooru tags..."
                value={searchTerm()}
                onInput={(e) => setSearchTerm(e.currentTarget.value)}
              />
              <button type="submit" class="bb-ui-btn bb-ui-btn--primary">
                Search
              </button>
            </form>
          </Show>
        </Show>
      </div>
    </article>
  );
};
