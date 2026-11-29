import type { WidgetConfigField } from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, Match, onCleanup, Show, Switch, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useBoard } from "../../stores/boardStore";
import { useStartpage } from "../../stores/startpageStore";
import { CustomSelect } from "../ui/CustomSelect";
import { Dialog } from "../ui/Dialog";

const SECRET_SENTINEL = "__SECRET_SET__";

export const WidgetSettingsModal: Component = () => {
  const board = useBoard();
  const startpage = useStartpage();

  const activeInstance = createMemo(() =>
    board.state.instances.find((i) => i.id === board.state.editingInstanceId) ?? null,
  );

  const manifest = createMemo(() => {
    const inst = activeInstance();
    return inst ? board.getRegistryEntry(inst.widgetId)?.manifest : undefined;
  });

  const [titleOverride, setTitleOverride] = createSignal("");
  const [frameless, setFrameless] = createSignal(false);
  const [adminOnly, setAdminOnly] = createSignal(false);
  const [configDraft, setConfigDraft] = createSignal<Record<string, unknown>>({});
  const [secretSetFlags, setSecretSetFlags] = createSignal<Record<string, boolean>>({});
  const [clearSecretFlags, setClearSecretFlags] = createSignal<Record<string, boolean>>({});
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [newCategoryName, setNewCategoryName] = createSignal("");
  const [catBusy, setCatBusy] = createSignal(false);
  const [audioUploadingKey, setAudioUploadingKey] = createSignal<string | null>(null);
  const [audioTestingKey, setAudioTestingKey] = createSignal<string | null>(null);
  const [hasUnsavedAudioUpload, setHasUnsavedAudioUpload] = createSignal(false);

  let previewAudioEl: HTMLAudioElement | null = null;
  let previewAudioCtx: AudioContext | null = null;

  function stopPreviewAudio(): void {
    if (previewAudioEl) {
      previewAudioEl.pause();
      previewAudioEl.currentTime = 0;
      previewAudioEl = null;
    }
    if (previewAudioCtx && typeof previewAudioCtx.close === "function") {
      void previewAudioCtx.close().catch(() => {});
      previewAudioCtx = null;
    }
    setAudioTestingKey(null);
  }

  onCleanup(() => {
    stopPreviewAudio();
  });

  function resolveLiveVolume(): number {
    const raw = configDraft().soundVolume;
    const defaultVol = manifest()?.configSchema?.soundVolume?.default;
    const num = Number(raw ?? defaultVol ?? 60);
    if (!Number.isFinite(num)) return 0.6;
    return Math.max(0, Math.min(1, num / 100));
  }

  async function handleAudioUpload(key: string, file: File): Promise<void> {
    setAudioUploadingKey(key);
    setError(null);
    stopPreviewAudio();
    try {
      const res = await api.uploadWidgetAudio(file);
      setConfigValue(key, res.audioPath);
      setHasUnsavedAudioUpload(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload audio file.");
    } finally {
      setAudioUploadingKey(null);
    }
  }

  async function handleTestAudio(key: string): Promise<void> {
    stopPreviewAudio();
    setError(null);
    const volume = resolveLiveVolume();
    if (volume <= 0) {
      setError("Volume is set to 0%. Increase volume above 0% to hear the sound.");
      return;
    }

    const rawUrl = configDraft()[key];
    const audioUrl =
      typeof rawUrl === "string" && rawUrl.startsWith("/api/uploads/audio-") ? rawUrl : "";

    setAudioTestingKey(key);
    if (audioUrl) {
      try {
        const audio = new Audio(audioUrl);
        audio.volume = volume;
        previewAudioEl = audio;
        audio.onended = () => {
          if (previewAudioEl === audio) {
            previewAudioEl = null;
            setAudioTestingKey(null);
          }
        };
        audio.onerror = () => {
          if (previewAudioEl === audio) {
            previewAudioEl = null;
            setAudioTestingKey(null);
            setError("Browser could not decode or play this audio file.");
          }
        };
        await audio.play();
      } catch (err) {
        stopPreviewAudio();
        setError(err instanceof Error ? err.message : "Audio playback was blocked.");
      }
      return;
    }

    // Play built-in default chime scaled by volume
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) {
      setAudioTestingKey(null);
      setError("Web Audio API is not supported in this browser.");
      return;
    }
    try {
      const ctx = new AudioCtor();
      previewAudioCtx = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      const peakGain = Math.max(0.005, 0.25 * volume);
      gain.gain.setValueAtTime(peakGain, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        if (previewAudioCtx === ctx) {
          void ctx.close().catch(() => {});
          previewAudioCtx = null;
          setAudioTestingKey(null);
        }
      };
      osc.start();
      osc.stop(ctx.currentTime + 0.38);
    } catch (err) {
      stopPreviewAudio();
      setError(err instanceof Error ? err.message : "Could not play test chime.");
    }
  }

  function handleCloseModal(): void {
    stopPreviewAudio();
    if (hasUnsavedAudioUpload()) {
      setHasUnsavedAudioUpload(false);
      void api.cleanupOrphanAudio().catch(() => {});
    }
    board.closeInstanceSettings();
  }

  createEffect(
    () => activeInstance(),
    (inst) => {
      if (!inst) return;
      setTitleOverride(inst.titleOverride ?? "");
      setFrameless(inst.frameless);
      setAdminOnly(inst.adminOnly);

      const nextDraft: Record<string, unknown> = { ...inst.config };
      const flags: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(nextDraft)) {
        if (v === SECRET_SENTINEL) {
          flags[k] = true;
          nextDraft[k] = "";
        }
      }
      setSecretSetFlags(flags);
      setClearSecretFlags({});
      setConfigDraft(nextDraft);
      setNewCategoryName("");
      setHasUnsavedAudioUpload(false);
      stopPreviewAudio();
      setError(null);
    },
  );

  const configFields = createMemo<Array<[string, WidgetConfigField]>>(() => {
    const schema = manifest()?.configSchema;
    if (!schema) return [];
    return Object.entries(schema);
  });

  const searchEngineOptions = createMemo(() => [
    { value: "", label: "Use global default search engine" },
    ...startpage.state.searchEngines.map((e) => ({
      value: e.id,
      label: e.name,
      hint: e.bang ? `!${e.bang}` : undefined,
    })),
  ]);

  function setConfigValue(key: string, value: unknown): void {
    setConfigDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function handleAddCategory(): Promise<void> {
    const cleaned = newCategoryName().trim();
    if (!cleaned || catBusy()) return;
    setCatBusy(true);
    setError(null);
    try {
      await startpage.createCategory({ name: cleaned });
      setNewCategoryName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category.");
    } finally {
      setCatBusy(false);
    }
  }

  async function handleSave(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const inst = activeInstance();
    if (!inst) return;

    const payloadConfig: Record<string, unknown> = { ...configDraft() };
    const schema = manifest()?.configSchema ?? {};
    for (const [key, field] of Object.entries(schema)) {
      if (field.type !== "secret") continue;
      if (clearSecretFlags()[key]) {
        payloadConfig[key] = "";
      } else if (!payloadConfig[key] && secretSetFlags()[key]) {
        payloadConfig[key] = SECRET_SENTINEL;
      }
    }

    setSaving(true);
    setError(null);
    try {
      await board.updateInstance(inst.id, {
        titleOverride: titleOverride().trim() || null,
        frameless: frameless(),
        adminOnly: adminOnly(),
        config: payloadConfig,
      });
      setHasUnsavedAudioUpload(false);
      stopPreviewAudio();
      board.closeInstanceSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save widget settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={activeInstance() !== null}
      onClose={handleCloseModal}
      title={manifest()?.name ? `${manifest()!.name} settings` : "Widget settings"}
      size="md"
    >
      <Show when={activeInstance()}>
        <form onSubmit={(e) => void handleSave(e)} class="flex flex-col gap-4">
          <Show when={error()}>
            {(msg) => (
              <div role="alert" class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control">
                {msg()}
              </div>
            )}
          </Show>

          <div class="flex flex-col gap-1">
            <label for="ws-title" class="text-xs font-medium text-secondary">
              Custom title (optional)
            </label>
            <input
              id="ws-title"
              type="text"
              class="bb-input"
              maxlength={80}
              placeholder={manifest()?.name ?? "Widget title"}
              value={titleOverride()}
              onInput={(e) => setTitleOverride(e.currentTarget.value)}
            />
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 border border-line bg-canvas p-3 rounded-control">
            <Show when={manifest()?.supportsFrameless !== false}>
              <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
                <input
                  type="checkbox"
                  checked={frameless()}
                  onChange={(e) => setFrameless(e.currentTarget.checked)}
                />
                <span>Frameless (hide card border)</span>
              </label>
            </Show>
            <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
              <input
                type="checkbox"
                checked={adminOnly()}
                onChange={(e) => setAdminOnly(e.currentTarget.checked)}
              />
              <span>Admin-only visibility</span>
            </label>
          </div>

          {/* Omnibox per-widget search engine selector (lives in settings, not in-widget) */}
          <Show when={manifest()?.id === "core.omnibox"}>
            <div class="flex flex-col gap-1">
              <label for="ws-omnibox-engine" class="text-xs font-medium text-secondary">
                Default search engine
              </label>
              <CustomSelect
                id="ws-omnibox-engine"
                value={String(configDraft().defaultEngineId ?? "")}
                options={searchEngineOptions()}
                onChange={(val) => setConfigValue("defaultEngineId", val)}
              />
            </div>
          </Show>

          <Show when={configFields().length > 0}>
            <div class="border-t border-line pt-4 flex flex-col gap-3">
              <span class="text-xs font-medium text-secondary">Options</span>
              <For each={configFields()}>
                {([key, field]) => {
                  const val = () => configDraft()[key] ?? field.default ?? "";
                  return (
                    <div class="flex flex-col gap-1">
                      <Switch>
                        <Match when={field.type === "boolean"}>
                          <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(val())}
                              onChange={(e) => setConfigValue(key, e.currentTarget.checked)}
                            />
                            <span>{field.label}</span>
                          </label>
                        </Match>

                        <Match when={field.type === "select"}>
                          <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                            {field.label}
                          </label>
                          <CustomSelect
                            id={`cfg-${key}`}
                            value={String(val())}
                            options={(field.options ?? []).map((opt) =>
                              typeof opt === "string"
                                ? { value: opt, label: opt }
                                : { value: opt.value, label: opt.label },
                            )}
                            onChange={(nextVal) => setConfigValue(key, nextVal)}
                          />
                        </Match>

                        <Match when={field.type === "range"}>
                          <div class="flex items-center justify-between gap-2">
                            <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                              {field.label}
                            </label>
                            <span class="font-mono-bb text-xs text-main">
                              {Number(val() ?? field.default ?? 0)}
                              {field.label.includes("%") || key.toLowerCase().includes("volume")
                                ? "%"
                                : ""}
                            </span>
                          </div>
                          <input
                            id={`cfg-${key}`}
                            type="range"
                            class="bb-range"
                            min={field.min ?? 0}
                            max={field.max ?? 100}
                            step={field.step ?? 1}
                            value={Number(val() ?? field.default ?? 0)}
                            onInput={(e) => {
                              const parsed = Number(e.currentTarget.value);
                              if (!Number.isNaN(parsed)) {
                                setConfigValue(key, parsed);
                              }
                            }}
                          />
                        </Match>

                        <Match when={field.type === "audio"}>
                          <span class="text-xs font-medium text-secondary">{field.label}</span>
                          <div class="border border-line bg-canvas rounded-control p-2.5 flex flex-col gap-2">
                            <div class="flex items-center justify-between gap-2 text-xs">
                              <span class="text-main truncate">
                                {typeof val() === "string" && String(val()).startsWith("/api/uploads/audio-")
                                  ? `Custom sound (${String(val()).split("/").pop()})`
                                  : "Default built-in chime"}
                              </span>
                              <Show
                                when={
                                  typeof val() === "string" &&
                                  String(val()).startsWith("/api/uploads/audio-")
                                }
                              >
                                <button
                                  type="button"
                                  class="text-[11px] text-danger hover:underline shrink-0"
                                  onClick={() => {
                                    stopPreviewAudio();
                                    setConfigValue(key, "");
                                  }}
                                >
                                  Reset to default
                                </button>
                              </Show>
                            </div>
                            <div class="flex flex-wrap items-center gap-2">
                              <label class="bb-btn py-1 px-2.5 text-xs cursor-pointer">
                                {audioUploadingKey() === key ? "Uploading..." : "Upload sound"}
                                <input
                                  type="file"
                                  accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/flac,.mp3,.wav,.ogg,.m4a,.webm,.flac"
                                  class="hidden"
                                  disabled={audioUploadingKey() !== null}
                                  onChange={(e) => {
                                    const file = e.currentTarget.files?.[0];
                                    e.currentTarget.value = "";
                                    if (file) void handleAudioUpload(key, file);
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                class="bb-btn py-1 px-2.5 text-xs"
                                disabled={audioUploadingKey() !== null}
                                onClick={() => void handleTestAudio(key)}
                              >
                                {audioTestingKey() === key ? "Playing..." : "Test sound"}
                              </button>
                            </div>
                          </div>
                        </Match>

                        <Match when={field.type === "number"}>
                          <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                            {field.label}
                          </label>
                          <input
                            id={`cfg-${key}`}
                            type="number"
                            class="bb-input"
                            min={field.min}
                            max={field.max}
                            step={field.step ?? 1}
                            value={Number(val() || 0)}
                            onInput={(e) => {
                              const parsed = Number(e.currentTarget.value);
                              if (!Number.isNaN(parsed)) {
                                setConfigValue(key, parsed);
                              }
                            }}
                          />
                        </Match>

                        <Match when={field.type === "textarea"}>
                          <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                            {field.label}
                          </label>
                          <textarea
                            id={`cfg-${key}`}
                            rows={3}
                            class="bb-input font-mono-bb text-xs"
                            placeholder={field.placeholder}
                            value={String(val())}
                            onInput={(e) => setConfigValue(key, e.currentTarget.value)}
                          />
                        </Match>

                        <Match when={field.type === "color"}>
                          <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                            {field.label}
                          </label>
                          <input
                            id={`cfg-${key}`}
                            type="color"
                            class="h-8 w-16 border border-line bg-canvas cursor-pointer rounded-control"
                            value={String(val() || "#d4741a")}
                            onInput={(e) => setConfigValue(key, e.currentTarget.value)}
                          />
                        </Match>

                        <Match when={field.type === "secret"}>
                          <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                            {field.label}
                          </label>
                          <input
                            id={`cfg-${key}`}
                            type="password"
                            autocomplete="new-password"
                            class="bb-input font-mono-bb text-xs"
                            disabled={Boolean(clearSecretFlags()[key])}
                            placeholder={
                              secretSetFlags()[key]
                                ? "•••••••• (leave blank to keep saved)"
                                : field.placeholder
                            }
                            value={String(val())}
                            onInput={(e) => setConfigValue(key, e.currentTarget.value)}
                          />
                          <Show when={secretSetFlags()[key]}>
                            <label class="flex items-center gap-2 text-xs text-secondary mt-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(clearSecretFlags()[key])}
                                onChange={(e) =>
                                  setClearSecretFlags((prev) => ({
                                    ...prev,
                                    [key]: e.currentTarget.checked,
                                  }))
                                }
                              />
                              <span>Remove saved secret</span>
                            </label>
                          </Show>
                        </Match>

                        <Match when={field.type === "string" || field.type === "url"}>
                          <label for={`cfg-${key}`} class="text-xs font-medium text-secondary">
                            {field.label}
                          </label>
                          <input
                            id={`cfg-${key}`}
                            type={field.type === "url" ? "url" : "text"}
                            class="bb-input"
                            placeholder={field.placeholder}
                            value={String(val())}
                            onInput={(e) => setConfigValue(key, e.currentTarget.value)}
                          />
                        </Match>
                      </Switch>
                      <Show when={field.description}>
                        <span class="text-[11px] text-tertiary">{field.description}</span>
                      </Show>
                    </div>
                  );
                }}
              </For>
            </div>
          </Show>

          <Show when={manifest()?.id === "core.bookmarks"}>
            <div class="border-t border-line pt-4 flex flex-col gap-2.5">
              <span class="text-xs font-medium text-secondary">
                Categories ({startpage.state.categories.length})
              </span>
              <div class="flex items-center gap-2">
                <input
                  type="text"
                  class="bb-input py-1.5 text-xs flex-1"
                  placeholder="New category name..."
                  maxlength={60}
                  value={newCategoryName()}
                  onInput={(e) => setNewCategoryName(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddCategory();
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={catBusy() || !newCategoryName().trim()}
                  class="bb-btn py-1.5 px-3 text-xs"
                  onClick={() => void handleAddCategory()}
                >
                  Add
                </button>
              </div>
              <Show when={startpage.state.categories.length > 0}>
                <div class="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                  <For each={startpage.state.categories}>
                    {(cat) => (
                      <div class="flex items-center justify-between gap-2 border border-line bg-canvas px-2.5 py-1.5 rounded-control">
                        <span class="text-xs text-main truncate">
                          {cat.name}
                          <Show when={cat.isHidden}>
                            <span class="ml-1.5 text-[11px] text-tertiary">(hidden)</span>
                          </Show>
                        </span>
                        <div class="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            class="bb-btn py-0.5 px-2 text-[11px]"
                            onClick={() =>
                              void startpage.updateCategory(cat.id, { isHidden: !cat.isHidden })
                            }
                          >
                            {cat.isHidden ? "Show" : "Hide"}
                          </button>
                          <button
                            type="button"
                            class="bb-btn-ghost py-0.5 px-2 text-[11px] text-danger"
                            onClick={() => void startpage.deleteCategory(cat.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>

          <div class="flex items-center justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              class="bb-btn"
              onClick={handleCloseModal}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving()} class="bb-btn-primary">
              {saving() ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </Show>
    </Dialog>
  );
};
