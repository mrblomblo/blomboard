import { WidgetManifestSchema, type WidgetManifest, type WidgetRegistryEntry } from "@blomboard/shared";
import { createWidgetUI, type WidgetCleanup, type WidgetSDK } from "@blomboard/widget-sdk";
import { createEffect, createSignal, For, onCleanup, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import { mountDeclarativeWidget } from "../../lib/declarativeRenderer";
import { mountInlinePreviewWidget, type PreviewConsoleEntry } from "../../lib/widgetRuntime";
import { CODE_EDITOR_TEMPLATES } from "../../lib/widgetTemplates";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import { CustomSelect } from "../ui/CustomSelect";
import { Dialog } from "../ui/Dialog";

export interface EditorFilesSeed {
  manifestJson: string;
  entryCode: string;
  styleCss: string;
}

export interface WidgetCodeEditorModalProps {
  open: boolean;
  seed: EditorFilesSeed | null;
  onClose: () => void;
  onSaved: (widget: WidgetRegistryEntry, widgets: WidgetRegistryEntry[]) => void;
}

type FileTab = "manifest" | "entry" | "style";

const PREVIEW_UI = createWidgetUI();

export const WidgetCodeEditorModal: Component<WidgetCodeEditorModalProps> = (props) => {
  const app = useApp();
  const board = useBoard();

  const [activeTab, setActiveTab] = createSignal<FileTab>("entry");
  const [templateId, setTemplateId] = createSignal<string>(CODE_EDITOR_TEMPLATES[0]!.id);
  const [manifestJson, setManifestJson] = createSignal(CODE_EDITOR_TEMPLATES[0]!.manifestJson);
  const [entryCode, setEntryCode] = createSignal(CODE_EDITOR_TEMPLATES[0]!.entryCode);
  const [styleCss, setStyleCss] = createSignal(CODE_EDITOR_TEMPLATES[0]!.styleCss);

  const [logs, setLogs] = createSignal<PreviewConsoleEntry[]>([]);
  const [previewError, setPreviewError] = createSignal<string | null>(null);
  const [saveError, setSaveError] = createSignal<string | null>(null);
  const [saveNotice, setSaveNotice] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [addingToBoard, setAddingToBoard] = createSignal(false);
  const [savedWidgetId, setSavedWidgetId] = createSignal<string | null>(null);

  let previewHost: HTMLDivElement | undefined;
  let activeCleanup: WidgetCleanup | null = null;
  const previewKv = new Map<string, unknown>();

  function disposePreview(): void {
    try {
      activeCleanup?.();
    } catch {
      // Ignore preview cleanup errors
    }
    activeCleanup = null;
  }

  onCleanup(() => {
    disposePreview();
  });

  function parsedManifest(): { manifest: WidgetManifest | null; error: string | null } {
    try {
      const raw = JSON.parse(manifestJson());
      const res = WidgetManifestSchema.safeParse(raw);
      if (!res.success) {
        const issue = res.error.issues[0];
        return {
          manifest: null,
          error: issue ? `${issue.path.join(".") || "manifest"}: ${issue.message}` : "Invalid widget.json",
        };
      }
      return { manifest: res.data, error: null };
    } catch (err) {
      return {
        manifest: null,
        error: err instanceof Error ? `widget.json parse error: ${err.message}` : "Invalid JSON",
      };
    }
  }

  function applyTemplate(id: string): void {
    const tpl = CODE_EDITOR_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    setTemplateId(tpl.id);
    setManifestJson(tpl.manifestJson);
    setEntryCode(tpl.entryCode);
    setStyleCss(tpl.styleCss);
    setSaveError(null);
    setSaveNotice(null);
    setSavedWidgetId(null);
    void runPreview();
  }

  async function runPreview(): Promise<void> {
    if (!previewHost) return;
    disposePreview();
    setPreviewError(null);
    setLogs([]);

    const { manifest, error } = parsedManifest();
    if (!manifest) {
      setPreviewError(error ?? "Invalid widget.json");
      previewHost.replaceChildren(
        PREVIEW_UI.WidgetShell({
          title: "Preview",
          content: PREVIEW_UI.ErrorState({
            title: "Invalid widget.json",
            message: error ?? "Fix manifest syntax before previewing.",
          }),
        }),
      );
      return;
    }

    const defaultConfig: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(manifest.configSchema)) {
      if (field.default !== undefined) {
        defaultConfig[key] = field.default;
      }
    }

    const previewSdk: WidgetSDK = {
      instanceId: "preview-sandbox",
      manifest,
      ui: PREVIEW_UI,
      title: () => manifest.name,
      frameless: () => false,
      config: () => ({ ...defaultConfig }),
      setConfig: async (patch) => {
        Object.assign(defaultConfig, patch);
        setLogs((prev) => [
          ...prev.slice(-49),
          {
            level: "log",
            message: `[preview] sdk.setConfig(${JSON.stringify(patch)})`,
            timestamp: Date.now(),
          },
        ]);
      },
      proxyFetch: async (ruleId, options) => {
        // If an instance of this widget is already on the board, forward through its live proxy
        const existingInst = board.state.instances.find((i) => i.widgetId === manifest.id);
        if (existingInst) {
          const rule = manifest.proxyRules.find((r) => r.id === ruleId);
          const method =
            options?.method ?? rule?.method ?? (options?.body !== undefined ? "POST" : "GET");
          const params = new URLSearchParams();
          if (options?.query) {
            for (const [k, v] of Object.entries(options.query)) {
              params.set(k, String(v));
            }
          }
          if (options?.pathSuffix) params.set("__path", options.pathSuffix);
          if (options?.bypassCache) params.set("__refresh", "1");
          const qs = params.toString();
          const hasBody = options?.body !== undefined && method !== "GET";
          return fetch(
            `/api/widgets/instances/${encodeURIComponent(existingInst.id)}/proxy/${encodeURIComponent(ruleId)}${qs ? `?${qs}` : ""}`,
            {
              method,
              credentials: "include",
              headers: {
                ...(hasBody ? { "Content-Type": "application/json" } : {}),
                ...options?.headers,
              },
              body: hasBody
                ? typeof options.body === "string"
                  ? options.body
                  : JSON.stringify(options.body)
                : undefined,
            },
          );
        }

        setLogs((prev) => [
          ...prev.slice(-49),
          {
            level: "warn",
            message: `[preview] proxyFetch("${ruleId}") requires saving and adding an instance to the board to use live proxy secrets.`,
            timestamp: Date.now(),
          },
        ]);
        return new Response(
          JSON.stringify({
            preview: true,
            ruleId,
            message: "Save and add widget to the board for live proxyFetch responses.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
      store: {
        async get<T = unknown>(key: string): Promise<T | null> {
          return (previewKv.get(key) as T | undefined) ?? null;
        },
        async set<T = unknown>(key: string, value: T): Promise<void> {
          previewKv.set(key, value);
        },
        async delete(key: string): Promise<void> {
          previewKv.delete(key);
        },
      },
      theme: () => app.activeTheme(),
      isAdmin: () => true,
      openSettings: () => {
        setLogs((prev) => [
          ...prev.slice(-49),
          {
            level: "log",
            message: "[preview] openSettings() invoked",
            timestamp: Date.now(),
          },
        ]);
      },
    };

    try {
      if (manifest.renderer === "declarative") {
        activeCleanup = mountDeclarativeWidget(previewHost, previewSdk);
      } else {
        const installedEntry = board.getRegistryEntry(manifest.id);
        const assetBaseUrl =
          installedEntry &&
          (installedEntry.source !== "builtin" || Boolean(installedEntry.manifest.entry))
            ? `/api/widgets/assets/${encodeURIComponent(manifest.id)}/`
            : undefined;
        activeCleanup = await mountInlinePreviewWidget(
          previewHost,
          entryCode(),
          styleCss(),
          previewSdk,
          (entry) => {
            setLogs((prev) => [...prev.slice(-49), entry]);
          },
          assetBaseUrl,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPreviewError(msg);
      setLogs((prev) => [
        ...prev.slice(-49),
        { level: "error", message: msg, timestamp: Date.now() },
      ]);
      previewHost.replaceChildren(
        PREVIEW_UI.WidgetShell({
          title: manifest.name,
          content: PREVIEW_UI.ErrorState({
            title: "Preview runtime error",
            message: msg,
          }),
        }),
      );
    }
  }

  createEffect(
    () => ({ open: props.open, seed: props.seed }),
    ({ open, seed }) => {
      if (!open) {
        disposePreview();
        return;
      }
      setSaveError(null);
      setSaveNotice(null);
      setPreviewError(null);
      setLogs([]);

      if (seed) {
        setManifestJson(seed.manifestJson);
        setEntryCode(seed.entryCode);
        setStyleCss(seed.styleCss);
        setActiveTab("entry");
        try {
          const parsed = JSON.parse(seed.manifestJson) as { id?: string };
          const exists = parsed.id ? board.getRegistryEntry(parsed.id) : undefined;
          setSavedWidgetId(exists && exists.source !== "builtin" ? exists.id : null);
        } catch {
          setSavedWidgetId(null);
        }
      } else {
        const first = CODE_EDITOR_TEMPLATES[0]!;
        setTemplateId(first.id);
        setManifestJson(first.manifestJson);
        setEntryCode(first.entryCode);
        setStyleCss(first.styleCss);
        setActiveTab("entry");
        setSavedWidgetId(null);
      }

      queueMicrotask(() => {
        void runPreview();
      });
    },
  );

  function handleCodeKeyDown(
    e: KeyboardEvent & { currentTarget: HTMLTextAreaElement },
    getter: () => string,
    setter: (next: string) => void,
  ): void {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const value = getter();
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      setter(next);
      queueMicrotask(() => {
        el.selectionStart = start + 2;
        el.selectionEnd = start + 2;
      });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void handleSave();
    }
  }

  async function handleSave(): Promise<void> {
    setSaveError(null);
    setSaveNotice(null);

    const { manifest, error } = parsedManifest();
    if (!manifest) {
      setSaveError(error ?? "Fix widget.json errors before saving.");
      setActiveTab("manifest");
      return;
    }

    setSaving(true);
    try {
      const res = await api.saveEditorWidget({
        manifestJson: manifestJson(),
        entryCode: entryCode(),
        styleCss: styleCss(),
      });
      setSavedWidgetId(res.widget.id);
      props.onSaved(res.widget, res.widgets);
      setSaveNotice(`Saved "${res.widget.manifest.name}" and hot-reloaded active instances.`);
      void runPreview();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save widget.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddToBoard(): Promise<void> {
    const id = savedWidgetId();
    if (!id) return;
    setAddingToBoard(true);
    setSaveError(null);
    try {
      await board.addWidget({ widgetId: id });
      setSaveNotice("Added widget instance to the board.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to add widget to board.");
    } finally {
      setAddingToBoard(false);
    }
  }

  const currentCodeValue = () =>
    activeTab() === "manifest"
      ? manifestJson()
      : activeTab() === "entry"
        ? entryCode()
        : styleCss();

  const setCurrentCodeValue = (val: string) => {
    if (activeTab() === "manifest") setManifestJson(val);
    else if (activeTab() === "entry") setEntryCode(val);
    else setStyleCss(val);
  };

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title="Widget Code Editor"
      subtitle="Write widget.json, index.js (ES module), and scoped style.css with live preview and hot-reload."
      size="xl"
      headerExtra={
        <div class="flex items-center gap-1.5">
          <Show when={savedWidgetId()}>
            {(id) => (
              <>
                <a
                  href={`/api/widgets/${encodeURIComponent(id())}/export`}
                  class="bb-btn py-1 px-2.5 text-xs no-underline"
                >
                  Export .zip
                </a>
                <button
                  type="button"
                  disabled={addingToBoard()}
                  class="bb-btn py-1 px-2.5 text-xs"
                  onClick={() => void handleAddToBoard()}
                >
                  {addingToBoard() ? "Adding..." : "Add to board"}
                </button>
              </>
            )}
          </Show>
          <button
            type="button"
            disabled={saving()}
            class="bb-btn-primary py-1 px-3 text-xs"
            onClick={() => void handleSave()}
          >
            {saving() ? "Saving..." : "Save & hot-reload"}
          </button>
        </div>
      }
    >
      <div class="flex flex-col gap-3">
        {/* Top bar: starter template switcher + file tabs */}
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1">
            {(
              [
                { id: "manifest", label: "widget.json" },
                { id: "entry", label: "index.js" },
                { id: "style", label: "style.css" },
              ] as const
            ).map((t) => (
              <button
                type="button"
                class={[
                  "bb-btn py-1 px-2.5 text-xs font-mono-bb",
                  activeTab() === t.id ? "border-primary text-primary bg-surface-light" : "",
                ]}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div class="flex items-center gap-2">
            <span class="text-[11px] text-tertiary">Starter:</span>
            <div class="w-44">
              <CustomSelect
                class="text-xs"
                ariaLabel="Starter template"
                value={templateId()}
                options={CODE_EDITOR_TEMPLATES.map((t) => ({
                  value: t.id,
                  label: t.label,
                }))}
                onChange={(val) => applyTemplate(val)}
              />
            </div>
            <button
              type="button"
              class="bb-btn py-1 px-2.5 text-xs"
              onClick={() => void runPreview()}
            >
              Run preview
            </button>
          </div>
        </div>

        <Show when={saveError()}>
          {(msg) => (
            <div
              role="alert"
              class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control"
            >
              {msg()}
            </div>
          )}
        </Show>

        <Show when={saveNotice()}>
          {(msg) => (
            <div
              role="status"
              class="border border-primary border-l-2 bg-canvas px-3 py-2 text-xs text-main rounded-control"
            >
              {msg()}
            </div>
          )}
        </Show>

        {/* Split pane: Code Editor (left) | Live Preview + Console (right) */}
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-[420px]">
          {/* Code pane */}
          <div class="lg:col-span-7 flex flex-col border border-line rounded-control bg-canvas overflow-hidden">
            <div class="flex items-center justify-between px-3 py-1.5 border-b border-line bg-surface-light text-[11px] text-secondary">
              <span class="font-mono-bb">
                {activeTab() === "manifest"
                  ? "widget.json"
                  : activeTab() === "entry"
                    ? "index.js"
                    : "style.css"}
              </span>
              <span class="text-tertiary">Tab indents, Ctrl+S saves</span>
            </div>
            <textarea
              class="flex-1 min-h-[380px] w-full resize-none bg-canvas text-main font-mono-bb text-xs leading-relaxed p-3 outline-none"
              spellcheck={false}
              value={currentCodeValue()}
              onInput={(e) => setCurrentCodeValue(e.currentTarget.value)}
              onKeyDown={(e) => handleCodeKeyDown(e, currentCodeValue, setCurrentCodeValue)}
            />
          </div>

          {/* Preview + Console pane */}
          <div class="lg:col-span-5 flex flex-col gap-3 min-w-0">
            <div class="flex flex-col border border-line rounded-control bg-canvas overflow-hidden flex-1 min-h-[250px]">
              <div class="flex items-center justify-between px-3 py-1.5 border-b border-line bg-surface-light text-[11px]">
                <span class="font-medium text-secondary">Live Preview</span>
                <Show
                  when={!previewError()}
                  fallback={<span class="text-danger">Error</span>}
                >
                  <span class="text-tertiary">Theme: {app.activeTheme().id}</span>
                </Show>
              </div>
              <div class="flex-1 p-3 flex flex-col min-h-0 overflow-auto">
                <div
                  ref={(el) => (previewHost = el)}
                  class="flex-1 min-w-0 min-h-[190px] flex flex-col"
                />
              </div>
            </div>

            {/* Console drawer */}
            <div class="flex flex-col border border-line rounded-control bg-canvas overflow-hidden h-[155px]">
              <div class="flex items-center justify-between px-3 py-1 border-b border-line bg-surface-light text-[11px]">
                <span class="font-medium text-secondary">
                  Console ({logs().length})
                </span>
                <button
                  type="button"
                  class="text-[11px] text-tertiary hover:text-main"
                  onClick={() => setLogs([])}
                >
                  Clear
                </button>
              </div>
              <div class="flex-1 overflow-y-auto p-2 font-mono-bb text-[11px] flex flex-col gap-1">
                <For
                  each={logs()}
                  fallback={
                    <p class="text-tertiary text-[11px] px-1">
                      Console output and runtime errors appear here.
                    </p>
                  }
                >
                  {(entry) => (
                    <div
                      class={[
                        "px-1.5 py-0.5 rounded-sm break-words",
                        entry.level === "error"
                          ? "text-danger bg-surface-light"
                          : entry.level === "warn"
                            ? "text-warning"
                            : "text-secondary",
                      ]}
                    >
                      <span class="opacity-60 mr-1.5">[{entry.level}]</span>
                      {entry.message}
                    </div>
                  )}
                </For>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
};
