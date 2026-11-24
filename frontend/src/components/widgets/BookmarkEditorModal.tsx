import { createEffect, createMemo, createSignal, For, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useStartpage } from "../../stores/startpageStore";
import { Dialog } from "../ui/Dialog";

export const BookmarkEditorModal: Component = () => {
  const startpage = useStartpage();

  const editingBookmark = createMemo(() => {
    const id = startpage.state.editingBookmarkId;
    return id ? startpage.state.bookmarks.find((b) => b.id === id) ?? null : null;
  });

  const [name, setName] = createSignal("");
  const [url, setUrl] = createSignal("");
  const [iconPath, setIconPath] = createSignal<string | null>(null);
  const [isFavorite, setIsFavorite] = createSignal(false);
  const [categoryIds, setCategoryIds] = createSignal<string[]>([]);
  const [newCategoryName, setNewCategoryName] = createSignal("");
  const [autoFetchOnCreate, setAutoFetchOnCreate] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [iconBusy, setIconBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  createEffect(
    () => ({
      open: startpage.state.bookmarkModalOpen,
      bm: editingBookmark(),
      defaultCat: startpage.state.defaultCategoryId,
    }),
    ({ open, bm, defaultCat }) => {
      if (!open) return;
      setError(null);
      setNewCategoryName("");
      if (bm) {
        setName(bm.name);
        setUrl(bm.url);
        setIconPath(bm.iconPath);
        setIsFavorite(bm.isFavorite);
        setCategoryIds([...bm.categoryIds]);
        setAutoFetchOnCreate(false);
      } else {
        setName("");
        setUrl("");
        setIconPath(null);
        setIsFavorite(false);
        setCategoryIds(defaultCat ? [defaultCat] : []);
        setAutoFetchOnCreate(true);
      }
    },
  );

  function toggleCategory(catId: string): void {
    setCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  }

  async function handleQuickAddCategory(): Promise<void> {
    const cleaned = newCategoryName().trim();
    if (!cleaned) return;
    setError(null);
    try {
      const created = await startpage.createCategory({ name: cleaned });
      setCategoryIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setNewCategoryName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category.");
    }
  }

  async function handleFetchFavicon(): Promise<void> {
    const rawUrl = url().trim();
    if (!rawUrl) {
      setError("Enter a URL first to fetch its favicon.");
      return;
    }
    setIconBusy(true);
    setError(null);
    try {
      const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const res = await api.fetchFavicon(normalized);
      setIconPath(res.iconPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not fetch favicon.");
    } finally {
      setIconBusy(false);
    }
  }

  async function handleUploadIcon(file: File | undefined): Promise<void> {
    if (!file) return;
    setIconBusy(true);
    setError(null);
    try {
      const res = await api.uploadBookmarkIcon(file);
      setIconPath(res.iconPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload icon.");
    } finally {
      setIconBusy(false);
    }
  }

  async function handleSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const rawUrl = url().trim();
    const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

    try {
      const bm = editingBookmark();
      if (bm) {
        await startpage.updateBookmark(bm.id, {
          name: name().trim(),
          url: normalizedUrl,
          iconPath: iconPath(),
          isFavorite: isFavorite(),
          categoryIds: categoryIds(),
        });
      } else {
        await startpage.createBookmark({
          name: name().trim(),
          url: normalizedUrl,
          iconPath: iconPath(),
          isFavorite: isFavorite(),
          categoryIds: categoryIds(),
          fetchFavicon: !iconPath() && autoFetchOnCreate(),
        });
      }
      startpage.closeBookmarkModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save bookmark.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(): Promise<void> {
    const bm = editingBookmark();
    if (!bm) return;
    setBusy(true);
    setError(null);
    try {
      await startpage.deleteBookmark(bm.id);
      startpage.closeBookmarkModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete bookmark.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={startpage.state.bookmarkModalOpen}
      onClose={() => startpage.closeBookmarkModal()}
      title={editingBookmark() ? "Edit bookmark" : "Add bookmark"}
      size="md"
    >
      <form onSubmit={(e) => void handleSubmit(e)} class="flex flex-col gap-4">
        <Show when={error()}>
          {(msg) => (
            <div role="alert" class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control">
              {msg()}
            </div>
          )}
        </Show>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="flex flex-col gap-1">
            <label for="bm-name" class="text-xs font-medium text-secondary">
              Name
            </label>
            <input
              id="bm-name"
              type="text"
              required
              maxlength={120}
              class="bb-input"
              placeholder="e.g. GitHub"
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
            />
          </div>

          <div class="flex flex-col gap-1">
            <label for="bm-url" class="text-xs font-medium text-secondary">
              URL
            </label>
            <input
              id="bm-url"
              type="text"
              required
              maxlength={2048}
              class="bb-input font-mono-bb text-xs"
              placeholder="https://github.com"
              value={url()}
              onInput={(e) => setUrl(e.currentTarget.value)}
            />
          </div>
        </div>

        {/* Icon controls */}
        <div class="flex flex-col gap-2 border border-line bg-canvas p-3 rounded-control">
          <span class="text-xs font-medium text-secondary">Icon</span>
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="w-8 h-8 border border-line bg-surface rounded-control flex items-center justify-center shrink-0 overflow-hidden">
              <Show
                when={iconPath()}
                fallback={
                  <span class="text-xs font-semibold text-tertiary">
                    {(name().trim().slice(0, 1) || "?").toUpperCase()}
                  </span>
                }
              >
                {(src) => <img src={src()} alt="" class="w-5 h-5 object-contain" />}
              </Show>
            </div>

            <button
              type="button"
              disabled={iconBusy()}
              class="bb-btn py-1.5 px-2.5 text-xs"
              onClick={() => void handleFetchFavicon()}
            >
              {iconBusy() ? "Fetching..." : "Fetch favicon"}
            </button>

            <label class="bb-btn py-1.5 px-2.5 text-xs cursor-pointer">
              Upload image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,image/svg+xml,.ico,.svg"
                class="sr-only"
                disabled={iconBusy()}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  void handleUploadIcon(file);
                  e.currentTarget.value = "";
                }}
              />
            </label>

            <Show when={iconPath()}>
              <button
                type="button"
                class="bb-btn-ghost py-1.5 px-2 text-xs text-danger"
                onClick={() => setIconPath(null)}
              >
                Clear
              </button>
            </Show>
          </div>

          <Show when={!editingBookmark() && !iconPath()}>
            <label class="flex items-center gap-2 text-xs text-secondary mt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={autoFetchOnCreate()}
                onChange={(e) => setAutoFetchOnCreate(e.currentTarget.checked)}
              />
              <span>Automatically fetch favicon on save</span>
            </label>
          </Show>
        </div>

        {/* Favorite & Categories */}
        <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
          <input
            type="checkbox"
            checked={isFavorite()}
            onChange={(e) => setIsFavorite(e.currentTarget.checked)}
          />
          <span>Pin to Favorites</span>
        </label>

        <div class="flex flex-col gap-2">
          <span class="text-xs font-medium text-secondary">Categories</span>
          <div class="flex flex-wrap gap-1.5">
            <For
              each={startpage.state.categories}
              fallback={<span class="text-xs text-tertiary">No categories yet.</span>}
            >
              {(cat) => {
                const checked = () => categoryIds().includes(cat.id);
                return (
                  <button
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    class={[
                      "border px-2.5 py-1 text-xs rounded-control transition-colors",
                      checked()
                        ? "border-primary bg-surface-light text-primary font-medium"
                        : "border-line bg-canvas text-secondary hover:text-main",
                    ]}
                  >
                    {cat.name}
                  </button>
                );
              }}
            </For>
          </div>

          <div class="flex items-center gap-2 mt-1">
            <input
              type="text"
              class="bb-input py-1.5 text-xs flex-1"
              placeholder="Create new category..."
              maxlength={60}
              value={newCategoryName()}
              onInput={(e) => setNewCategoryName(e.currentTarget.value)}
            />
            <button
              type="button"
              disabled={!newCategoryName().trim()}
              class="bb-btn py-1.5 px-3 text-xs"
              onClick={() => void handleQuickAddCategory()}
            >
              Add
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 border-t border-line pt-4">
          <Show when={editingBookmark()} fallback={<div />}>
            <button
              type="button"
              disabled={busy()}
              class="bb-btn-ghost text-danger px-2.5"
              onClick={() => void handleDelete()}
            >
              Delete
            </button>
          </Show>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="bb-btn"
              onClick={() => startpage.closeBookmarkModal()}
            >
              Cancel
            </button>
            <button type="submit" disabled={busy() || iconBusy()} class="bb-btn-primary">
              {busy() ? "Saving..." : editingBookmark() ? "Save" : "Add bookmark"}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};
