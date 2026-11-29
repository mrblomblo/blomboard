import type { WallpaperType } from "@blomboard/shared";
import { createEffect, createSignal, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useApp } from "../../stores/appStore";

export const AppearanceExtrasSection: Component = () => {
  const app = useApp();

  // Wallpaper state
  const [wpType, setWpType] = createSignal<WallpaperType>(app.state.settings.wallpaper.type);
  const [wpValue, setWpValue] = createSignal(app.state.settings.wallpaper.value);
  const [wpBlur, setWpBlur] = createSignal(app.state.settings.wallpaper.blurPx);
  const [wpDim, setWpDim] = createSignal(Math.round(app.state.settings.wallpaper.dimOpacity * 100));
  const [wpUploading, setWpUploading] = createSignal(false);
  const [wpSaving, setWpSaving] = createSignal(false);

  // Custom CSS state
  const [cssDraft, setCssDraft] = createSignal(app.state.settings.customCss);
  const [cssSaving, setCssSaving] = createSignal(false);

  const [error, setError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);

  createEffect(
    () => app.state.settings.wallpaper,
    (wp) => {
      setWpType(wp.type);
      setWpValue(wp.value);
      setWpBlur(wp.blurPx);
      setWpDim(Math.round(wp.dimOpacity * 100));
    },
  );

  createEffect(
    () => app.state.settings.customCss,
    (css) => {
      setCssDraft(css);
    },
  );

  async function handleWallpaperUpload(file: File): Promise<void> {
    setWpUploading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadWallpaper(file);
      setWpType("upload");
      setWpValue(res.wallpaperPath);
      await app.updateSettings({
        wallpaper: {
          type: "upload",
          value: res.wallpaperPath,
          blurPx: wpBlur(),
          dimOpacity: wpDim() / 100,
        },
      });
      setNotice("Wallpaper uploaded and applied.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload wallpaper.");
    } finally {
      setWpUploading(false);
    }
  }

  async function handleSaveWallpaper(): Promise<void> {
    setWpSaving(true);
    setError(null);
    setNotice(null);
    try {
      const type = wpType();
      const val = type === "none" ? "" : wpValue().trim();
      if (type === "url" && val && !/^https?:\/\//i.test(val)) {
        setError("Wallpaper URL must start with http:// or https://.");
        return;
      }
      await app.updateSettings({
        wallpaper: {
          type: val ? type : "none",
          value: val,
          blurPx: wpBlur(),
          dimOpacity: wpDim() / 100,
        },
      });
      setNotice("Wallpaper settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save wallpaper.");
    } finally {
      setWpSaving(false);
    }
  }

  async function handleClearWallpaper(): Promise<void> {
    setWpSaving(true);
    setError(null);
    setNotice(null);
    try {
      await app.updateSettings({
        wallpaper: {
          type: "none",
          value: "",
          blurPx: 0,
          dimOpacity: 0.35,
        },
      });
      setNotice("Wallpaper removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear wallpaper.");
    } finally {
      setWpSaving(false);
    }
  }

  async function handleSaveCss(): Promise<void> {
    setCssSaving(true);
    setError(null);
    setNotice(null);
    try {
      await app.updateSettings({ customCss: cssDraft() });
      setNotice("Custom CSS applied.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save Custom CSS.");
    } finally {
      setCssSaving(false);
    }
  }

  function handleCssKeyDown(e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }): void {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const val = cssDraft();
      setCssDraft(`${val.slice(0, start)}  ${val.slice(end)}`);
      queueMicrotask(() => {
        el.selectionStart = start + 2;
        el.selectionEnd = start + 2;
      });
    }
  }

  return (
    <div class="flex flex-col gap-5 border-t border-line pt-5">
      <Show when={error()}>
        {(msg) => (
          <div
            role="alert"
            class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control"
          >
            {msg()}
          </div>
        )}
      </Show>

      <Show when={notice()}>
        {(msg) => (
          <div
            role="status"
            class="border border-primary border-l-2 bg-canvas px-3 py-2 text-xs text-main rounded-control"
          >
            {msg()}
          </div>
        )}
      </Show>

      {/* Wallpaper Section */}
      <div class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-xs font-medium text-secondary block">Wallpaper</span>
            <span class="text-[11px] text-tertiary">
              Upload a local image or link an image URL to display behind your board.
            </span>
          </div>
          <Show when={app.state.settings.wallpaper.type !== "none"}>
            <button
              type="button"
              disabled={wpSaving()}
              class="bb-btn py-1 px-2.5 text-xs text-danger"
              onClick={() => void handleClearWallpaper()}
            >
              Remove wallpaper
            </button>
          </Show>
        </div>

        <div class="flex flex-wrap gap-1.5">
          {(
            [
              { id: "none", label: "None" },
              { id: "upload", label: "Upload image" },
              { id: "url", label: "Image URL" },
            ] as const
          ).map((mode) => (
            <button
              type="button"
              class={[
                "bb-btn py-1 px-2.5 text-xs",
                wpType() === mode.id ? "border-primary text-primary bg-surface-light" : "",
              ]}
              onClick={() => {
                setWpType(mode.id);
                if (mode.id === "none") {
                  setWpValue("");
                } else if (mode.id === "url" && !/^https?:\/\//i.test(wpValue())) {
                  setWpValue("");
                }
              }}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <Show when={wpType() === "upload"}>
          <div class="border border-line bg-canvas rounded-control p-3 flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-secondary min-w-0 truncate">
              {wpValue().startsWith("/api/uploads/wallpaper-")
                ? `Uploaded: ${wpValue().split("/").pop()}`
                : "PNG, JPG, WebP, or GIF (max 8 MB)"}
            </div>
            <label class="bb-btn-primary py-1.5 px-3 text-xs cursor-pointer shrink-0">
              {wpUploading() ? "Uploading..." : "Choose image"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                class="hidden"
                disabled={wpUploading()}
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (f) void handleWallpaperUpload(f);
                }}
              />
            </label>
          </div>
        </Show>

        <Show when={wpType() === "url"}>
          <input
            type="url"
            class="bb-input font-mono-bb text-xs"
            placeholder="https://example.com/wallpaper.jpg"
            value={wpValue()}
            onInput={(e) => setWpValue(e.currentTarget.value)}
          />
        </Show>

        <Show when={wpType() !== "none"}>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-line bg-canvas rounded-control p-3">
            <div class="flex flex-col gap-1">
              <div class="flex items-center justify-between text-xs">
                <span class="text-secondary">Blur</span>
                <span class="font-mono-bb text-main">{wpBlur()}px</span>
              </div>
              <input
                type="range"
                class="bb-range"
                min={0}
                max={24}
                step={1}
                value={wpBlur()}
                onInput={(e) => setWpBlur(Number(e.currentTarget.value))}
              />
            </div>

            <div class="flex flex-col gap-1">
              <div class="flex items-center justify-between text-xs">
                <span class="text-secondary">Dimming overlay</span>
                <span class="font-mono-bb text-main">{wpDim()}%</span>
              </div>
              <input
                type="range"
                class="bb-range"
                min={0}
                max={85}
                step={5}
                value={wpDim()}
                onInput={(e) => setWpDim(Number(e.currentTarget.value))}
              />
            </div>
          </div>
        </Show>

        <div class="flex justify-end">
          <button
            type="button"
            disabled={wpSaving() || wpUploading()}
            class="bb-btn-primary py-1.5 px-3.5 text-xs"
            onClick={() => void handleSaveWallpaper()}
          >
            {wpSaving() ? "Saving..." : "Save wallpaper"}
          </button>
        </div>
      </div>

      {/* Custom CSS Section */}
      <div class="flex flex-col gap-2 border-t border-line pt-5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <span class="text-xs font-medium text-secondary block">Custom CSS</span>
            <span class="text-[11px] text-tertiary">
              Injected into a dedicated style element for personal dashboard tweaks.
            </span>
          </div>
          <Show when={cssDraft().trim().length > 0}>
            <button
              type="button"
              disabled={cssSaving()}
              class="bb-btn py-1 px-2.5 text-xs text-danger"
              onClick={() => {
                setCssDraft("");
                void app.updateSettings({ customCss: "" }).then(() => {
                  setNotice("Custom CSS cleared.");
                });
              }}
            >
              Clear
            </button>
          </Show>
        </div>
        <textarea
          rows={5}
          spellcheck={false}
          class="bb-input font-mono-bb text-xs leading-relaxed"
          placeholder="/* Example: subtle frosted glass widgets over a wallpaper */&#10;.bb-widget-shell[data-frameless='false'] {&#10;  backdrop-filter: blur(10px);&#10;}"
          value={cssDraft()}
          onInput={(e) => setCssDraft(e.currentTarget.value)}
          onKeyDown={handleCssKeyDown}
        />
        <div class="flex justify-end">
          <button
            type="button"
            disabled={cssSaving()}
            class="bb-btn-primary py-1.5 px-3.5 text-xs"
            onClick={() => void handleSaveCss()}
          >
            {cssSaving() ? "Saving..." : "Apply Custom CSS"}
          </button>
        </div>
      </div>
    </div>
  );
};
