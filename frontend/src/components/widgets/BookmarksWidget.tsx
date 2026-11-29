import type { Bookmark, Category } from "@blomboard/shared";
import { createMemo, createSignal, For, onSettled, Show, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { useStartpage } from "../../stores/startpageStore";
import type { CoreWidgetProps } from "./ClockWidget";

interface CategorySection {
  id: string;
  name: string;
  isSpecial: boolean;
  isHidden: boolean;
  showHeader: boolean;
  bookmarks: Bookmark[];
}

export const BookmarksWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const startpage = useStartpage();

  const [localFavoritesOnly, setLocalFavoritesOnly] = createSignal<boolean | null>(null);
  const [showHidden, setShowHidden] = createSignal(false);
  const [draggingBookmarkId, setDraggingBookmarkId] = createSignal<string | null>(null);
  const [draggingCategoryId, setDraggingCategoryId] = createSignal<string | null>(null);

  onSettled(() => {
    const onToggleFavorites = () => {
      setLocalFavoritesOnly((prev) => !(prev ?? Boolean(props.instance.config.favoritesOnly)));
    };
    window.addEventListener("blomboard:toggle-favorites", onToggleFavorites);
    return () => window.removeEventListener("blomboard:toggle-favorites", onToggleFavorites);
  });

  const cfg = () => props.instance.config;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;
  const isAdmin = () => Boolean(app.state.auth?.authenticated);
  const favoritesOnly = () => localFavoritesOnly() ?? Boolean(cfg().favoritesOnly);
  const viewMode = (): "row" | "icon" => (cfg().viewMode === "icon" ? "icon" : "row");
  const rowHeight = () => {
    const raw = cfg().rowHeight;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 26 && n <= 64 ? n : 36;
  };
  const iconColumns = () => {
    const raw = cfg().iconColumns;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 1 && n <= 12 ? Math.round(n) : 4;
  };
  const showIconTitle = () => cfg().showIconTitle !== false;
  const showFavicons = () => cfg().showFavicons !== false;
  const sortMode = () => app.state.settings.bookmarkSortMode;
  const canDrag = () => isAdmin() && sortMode() === "manual";

  const columnsClass = () => {
    const cols = cfg().columns;
    if (cols === "1") return "grid-cols-1";
    if (cols === "2") return "grid-cols-1 sm:grid-cols-2";
    if (cols === "3") return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
    if (cols === "4") return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4";
    return "bb-bm-categories-auto";
  };

  function sortBookmarksList(list: readonly Bookmark[]): Bookmark[] {
    const copy = [...list];
    if (sortMode() === "alphabetical") {
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    }
    return copy.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  function sortCategoriesList(list: readonly Category[]): Category[] {
    const copy = [...list];
    if (sortMode() === "alphabetical") {
      return copy.sort((a, b) => a.name.localeCompare(b.name));
    }
    return copy.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  const sections = createMemo<CategorySection[]>(() => {
    const allBookmarks = sortBookmarksList(startpage.state.bookmarks);
    const allCategories = sortCategoriesList(startpage.state.categories);
    const favOnly = favoritesOnly();

    if (favOnly) {
      const favs = allBookmarks.filter((b) => b.isFavorite);
      return favs.length > 0
        ? [
            {
              id: "__favorites__",
              name: "Favorites",
              isSpecial: true,
              isHidden: false,
              showHeader: true,
              bookmarks: favs,
            },
          ]
        : [];
    }

    const out: CategorySection[] = [];

    const favs = allBookmarks.filter((b) => b.isFavorite);
    if (favs.length > 0) {
      out.push({
        id: "__favorites__",
        name: "Favorites",
        isSpecial: true,
        isHidden: false,
        showHeader: true,
        bookmarks: favs,
      });
    }

    for (const cat of allCategories) {
      if (cat.isHidden && !showHidden()) continue;
      const items = allBookmarks.filter((b) => b.categoryIds.includes(cat.id));
      if (items.length === 0 && !isAdmin()) continue;
      out.push({
        id: cat.id,
        name: cat.name,
        isSpecial: false,
        isHidden: cat.isHidden,
        showHeader: true,
        bookmarks: items,
      });
    }

    const uncategorized = allBookmarks.filter((b) => b.categoryIds.length === 0);
    if (uncategorized.length > 0) {
      const hasCategoriesOrFavorites = allCategories.length > 0 || favs.length > 0;
      out.push({
        id: "__uncategorized__",
        name: allCategories.length > 0 ? "Uncategorized" : "Bookmarks",
        isSpecial: true,
        isHidden: false,
        showHeader: hasCategoriesOrFavorites,
        bookmarks: uncategorized,
      });
    }

    return out;
  });

  const hiddenCategoryCount = createMemo(
    () => startpage.state.categories.filter((c) => c.isHidden).length,
  );

  async function handleDropBookmark(targetId: string): Promise<void> {
    const sourceId = draggingBookmarkId();
    setDraggingBookmarkId(null);
    if (!sourceId || sourceId === targetId) return;

    const current = sortBookmarksList(startpage.state.bookmarks).map((b) => b.id);
    const fromIdx = current.indexOf(sourceId);
    const toIdx = current.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const next = [...current];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved!);
    await startpage.reorderBookmarks(next);
  }

  async function handleDropCategory(targetCatId: string): Promise<void> {
    const sourceCatId = draggingCategoryId();
    setDraggingCategoryId(null);
    if (!sourceCatId || sourceCatId === targetCatId) return;

    const current = sortCategoriesList(startpage.state.categories).map((c) => c.id);
    const fromIdx = current.indexOf(sourceCatId);
    const toIdx = current.indexOf(targetCatId);
    if (fromIdx < 0 || toIdx < 0) return;

    const next = [...current];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved!);
    await startpage.reorderCategories(next);
  }

  async function toggleSortMode(): Promise<void> {
    const next = sortMode() === "manual" ? "alphabetical" : "manual";
    await app.updateSettings({ bookmarkSortMode: next });
  }

  return (
    <article
      class="bb-widget-shell"
      data-frameless={frameless() ? "true" : "false"}
      style={{
        "--bm-row-height": `${rowHeight()}px`,
        "--bm-icon-cols": String(iconColumns()),
      }}
    >
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
          </div>
          <div class="bb-widget-header-actions">
            <Show when={startpage.state.bookmarks.length > 0 || isAdmin()}>
              <button
                type="button"
                class={["bb-filter-chip py-0.5 px-2", { "is-active": favoritesOnly() }]}
                title={favoritesOnly() ? "Show all bookmarks" : "Show favorites only"}
                onClick={() =>
                  setLocalFavoritesOnly((prev) => !(prev ?? Boolean(cfg().favoritesOnly)))
                }
              >
                ★ Favorites{favoritesOnly() ? " only" : ""}
              </button>
            </Show>

            <Show when={hiddenCategoryCount() > 0}>
              <button
                type="button"
                class={["bb-filter-chip py-0.5 px-2", { "is-active": showHidden() }]}
                onClick={() => setShowHidden((v) => !v)}
              >
                {showHidden() ? "Hide hidden" : `Hidden (${hiddenCategoryCount()})`}
              </button>
            </Show>

            <Show when={isAdmin()}>
              <button
                type="button"
                class="bb-filter-chip py-0.5 px-2"
                title="Switch between manual drag-and-drop and alphabetical sorting"
                onClick={() => void toggleSortMode()}
              >
                Sort: {sortMode() === "manual" ? "Manual" : "A-Z"}
              </button>
              <button
                type="button"
                class="bb-ui-icon-btn text-sm font-semibold"
                title="Add bookmark"
                aria-label="Add bookmark"
                onClick={() => startpage.openCreateBookmark()}
              >
                +
              </button>
            </Show>
          </div>
        </header>
      </Show>

      <div
        class={[
          "bb-widget-body flex flex-col gap-3",
          { "sm:overflow-hidden": viewMode() === "icon" },
        ]}
      >
        {/* Frameless filter & admin bar (framed widgets keep these controls in the header) */}
        <Show when={frameless() && (startpage.state.bookmarks.length > 0 || isAdmin())}>
          <div class="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                class={["bb-filter-chip", { "is-active": favoritesOnly() }]}
                onClick={() =>
                  setLocalFavoritesOnly((prev) => !(prev ?? Boolean(cfg().favoritesOnly)))
                }
              >
                ★ Favorites{favoritesOnly() ? " only" : ""}
              </button>

              <Show when={hiddenCategoryCount() > 0}>
                <button
                  type="button"
                  class={["bb-filter-chip", { "is-active": showHidden() }]}
                  onClick={() => setShowHidden((v) => !v)}
                >
                  {showHidden() ? "Hide hidden" : `Show hidden (${hiddenCategoryCount()})`}
                </button>
              </Show>

              <Show when={isAdmin()}>
                <button
                  type="button"
                  class="bb-filter-chip"
                  title="Switch between manual drag-and-drop and alphabetical sorting"
                  onClick={() => void toggleSortMode()}
                >
                  Sort: {sortMode() === "manual" ? "Manual" : "A-Z"}
                </button>
              </Show>
            </div>

            <Show when={isAdmin()}>
              <button
                type="button"
                class="bb-filter-chip is-active px-2 font-semibold"
                title="Add bookmark"
                aria-label="Add bookmark"
                onClick={() => startpage.openCreateBookmark()}
              >
                +
              </button>
            </Show>
          </div>
        </Show>

        {/* Categories Grid */}
        <Show
          when={sections().length > 0}
          fallback={
            <div class="bb-ui-empty">
              <p class="bb-ui-empty-title">
                {favoritesOnly() ? "No favorite bookmarks yet" : "No bookmarks yet"}
              </p>
              <p class="bb-ui-empty-desc">
                {favoritesOnly()
                  ? "Star a bookmark to pin it to Favorites, or show all bookmarks."
                  : "Add bookmarks manually or import an HTML file from your browser in Settings."}
              </p>
              <Show when={isAdmin() && !favoritesOnly()}>
                <button
                  type="button"
                  class="bb-btn-primary mt-1"
                  onClick={() => startpage.openCreateBookmark()}
                >
                  Add first bookmark
                </button>
              </Show>
            </div>
          }
        >
          <div
            class={[
              "grid gap-3",
              columnsClass(),
              { "flex-1 min-h-0 bb-bm-categories--icon": viewMode() === "icon" },
            ]}
          >
            <For each={sections()}>
              {(section) => {
                const iconRows = () =>
                  Math.max(1, Math.ceil(section.bookmarks.length / iconColumns()));
                return (
                  <section
                    class={[
                      "flex flex-col gap-2 min-w-0",
                      {
                        "opacity-65": section.isHidden,
                        "min-h-0 h-full": viewMode() === "icon",
                      },
                    ]}
                    draggable={canDrag() && !section.isSpecial ? "true" : "false"}
                    onDragStart={(e) => {
                      if (!canDrag() || section.isSpecial) return;
                      if ((e.target as HTMLElement)?.closest("[data-bookmark-item]")) return;
                      setDraggingCategoryId(section.id);
                      e.dataTransfer?.setData("text/plain", `cat:${section.id}`);
                    }}
                    onDragOver={(e) => {
                      if (draggingCategoryId() && !section.isSpecial) {
                        e.preventDefault();
                      }
                    }}
                    onDrop={(e) => {
                      if (draggingCategoryId() && !section.isSpecial) {
                        e.preventDefault();
                        void handleDropCategory(section.id);
                      }
                    }}
                    onDragEnd={() => setDraggingCategoryId(null)}
                  >
                    <Show when={section.showHeader}>
                      <div class="flex items-center justify-between gap-2 pb-1 border-b border-line shrink-0">
                        <h3
                          class={[
                            "text-xs font-semibold text-secondary truncate",
                            { "cursor-grab": canDrag() && !section.isSpecial },
                          ]}
                        >
                          {section.name}
                          <Show when={section.isHidden}>
                            <span class="ml-1.5 text-[10px] text-tertiary font-normal">(hidden)</span>
                          </Show>
                        </h3>
                        <Show when={isAdmin() && !section.isSpecial}>
                          <div class="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              class="text-[11px] text-tertiary hover:text-main px-1"
                              title={section.isHidden ? "Show category" : "Hide category"}
                              onClick={() =>
                                void startpage.updateCategory(section.id, {
                                  isHidden: !section.isHidden,
                                })
                              }
                            >
                              {section.isHidden ? "Show" : "Hide"}
                            </button>
                            <button
                              type="button"
                              class="text-[11px] text-tertiary hover:text-primary px-1"
                              title={`Add bookmark to ${section.name}`}
                              onClick={() => startpage.openCreateBookmark(section.id)}
                            >
                              +
                            </button>
                          </div>
                        </Show>
                      </div>
                    </Show>

                    <Show
                      when={viewMode() === "icon"}
                      fallback={
                        <ul class="flex flex-col gap-1.5 list-none m-0 p-0">
                          <For
                            each={section.bookmarks}
                            fallback={<li class="text-[11px] text-tertiary py-1">Empty category</li>}
                          >
                            {(bm) => (
                              <li
                                data-bookmark-item={bm.id}
                                draggable={canDrag() ? "true" : "false"}
                                onDragStart={(e) => {
                                  if (!canDrag()) return;
                                  e.stopPropagation();
                                  setDraggingBookmarkId(bm.id);
                                  e.dataTransfer?.setData("text/plain", `bm:${bm.id}`);
                                }}
                                onDragOver={(e) => {
                                  if (draggingBookmarkId()) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                  }
                                }}
                                onDrop={(e) => {
                                  if (draggingBookmarkId()) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    void handleDropBookmark(bm.id);
                                  }
                                }}
                                onDragEnd={() => setDraggingBookmarkId(null)}
                                class="group relative flex items-center min-w-0"
                              >
                                <a
                                  href={bm.url}
                                  class={[
                                    "bb-bm-card flex-1",
                                    {
                                      "bb-bm-card--framed": !frameless(),
                                      "opacity-50": draggingBookmarkId() === bm.id,
                                    },
                                  ]}
                                >
                                  <Show when={showFavicons()}>
                                    <Show
                                      when={bm.iconPath}
                                      fallback={
                                        <span class="bb-bm-monogram shrink-0">
                                          {bm.name.slice(0, 1).toUpperCase()}
                                        </span>
                                      }
                                    >
                                      {(src) => (
                                        <img
                                          src={src()}
                                          alt=""
                                          loading="lazy"
                                          class="w-4 h-4 object-contain shrink-0 rounded-sm-bb"
                                        />
                                      )}
                                    </Show>
                                  </Show>
                                  <span class="truncate text-xs font-medium text-main flex-1">
                                    {bm.name}
                                  </span>
                                  <Show when={bm.isFavorite && section.id !== "__favorites__"}>
                                    <span class="text-[11px] text-primary shrink-0" title="Favorite">
                                      ★
                                    </span>
                                  </Show>
                                </a>

                                <Show when={isAdmin()}>
                                  <button
                                    type="button"
                                    aria-label={`Edit ${bm.name}`}
                                    title="Edit bookmark"
                                    class="bb-bm-edit-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                    onClick={() => startpage.openEditBookmark(bm.id)}
                                  >
                                    Edit
                                  </button>
                                </Show>
                              </li>
                            )}
                          </For>
                        </ul>
                      }
                    >
                      <div class="bb-bm-icon-viewport">
                        <ul
                          class="bb-bm-icon-grid list-none m-0 p-0"
                          style={{ "--bm-icon-rows": String(iconRows()) }}
                        >
                          <For
                            each={section.bookmarks}
                            fallback={<li class="text-[11px] text-tertiary py-1">Empty category</li>}
                          >
                            {(bm) => (
                              <li
                                data-bookmark-item={bm.id}
                                draggable={canDrag() ? "true" : "false"}
                                onDragStart={(e) => {
                                  if (!canDrag()) return;
                                  e.stopPropagation();
                                  setDraggingBookmarkId(bm.id);
                                  e.dataTransfer?.setData("text/plain", `bm:${bm.id}`);
                                }}
                                onDragOver={(e) => {
                                  if (draggingBookmarkId()) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                  }
                                }}
                                onDrop={(e) => {
                                  if (draggingBookmarkId()) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    void handleDropBookmark(bm.id);
                                  }
                                }}
                                onDragEnd={() => setDraggingBookmarkId(null)}
                                class="group relative flex items-stretch min-w-0 min-h-0 h-full"
                              >
                                <a
                                  href={bm.url}
                                  title={bm.name}
                                  aria-label={bm.name}
                                  class={[
                                    "bb-bm-tile",
                                    {
                                      "bb-bm-tile--framed": !frameless(),
                                      "opacity-50": draggingBookmarkId() === bm.id,
                                    },
                                  ]}
                                >
                                  <div class="bb-bm-tile-icon-wrap">
                                    <Show
                                      when={bm.iconPath}
                                      fallback={
                                        <span class="bb-bm-tile-monogram">
                                          {bm.name.slice(0, 1).toUpperCase()}
                                        </span>
                                      }
                                    >
                                      {(src) => (
                                        <img
                                          src={src()}
                                          alt=""
                                          loading="lazy"
                                          class="bb-bm-tile-icon"
                                        />
                                      )}
                                    </Show>
                                  </div>
                                  <Show when={showIconTitle()}>
                                    <span class="bb-bm-tile-title">{bm.name}</span>
                                  </Show>
                                </a>

                                <Show when={isAdmin()}>
                                  <button
                                    type="button"
                                    aria-label={`Edit ${bm.name}`}
                                    title="Edit bookmark"
                                    class="bb-bm-edit-btn bb-bm-edit-btn--tile opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                                    onClick={() => startpage.openEditBookmark(bm.id)}
                                  >
                                    Edit
                                  </button>
                                </Show>
                              </li>
                            )}
                          </For>
                        </ul>
                      </div>
                    </Show>
                  </section>
                );
              }}
            </For>
          </div>
        </Show>
      </div>
    </article>
  );
};
