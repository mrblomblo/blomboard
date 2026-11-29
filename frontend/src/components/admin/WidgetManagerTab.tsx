import {
  extractJsonPath,
  formatExtractedValue,
  type DeclarativeFieldMapping,
  type DeclarativeTemplate,
  type DeclarativeTone,
  type WidgetPermissionReview,
  type WidgetRegistryEntry,
} from "@blomboard/shared";
import { createMemo, createSignal, For, Match, Show, Switch, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useBoard } from "../../stores/boardStore";
import { CustomSelect } from "../ui/CustomSelect";
import { WidgetCodeEditorModal, type EditorFilesSeed } from "./WidgetCodeEditorModal";

type ManagerSubTab = "installed" | "zip" | "url" | "nocode";
type SourceFilter = "all" | "custom" | "builtin";
type AuthMode = "none" | "bearer" | "header" | "query";

interface FieldDraft {
  label: string;
  path: string;
  suffix: string;
  tone: DeclarativeTone;
}

const TEMPLATE_OPTIONS: Array<{ value: DeclarativeTemplate; label: string; description: string }> = [
  { value: "stat-grid", label: "Stat Grid", description: "Numeric or text KPI tiles" },
  { value: "key-value", label: "Key-Value List", description: "Compact label and value rows" },
  { value: "item-list", label: "Item List", description: "Array of rows with title, subtitle, and link" },
  { value: "media-grid", label: "Media Grid", description: "Responsive thumbnail image cards" },
];

const AUTH_OPTIONS: Array<{ value: AuthMode; label: string }> = [
  { value: "none", label: "No authentication" },
  { value: "bearer", label: "Bearer token (Authorization header)" },
  { value: "header", label: "Custom header (e.g. X-Api-Key)" },
  { value: "query", label: "Query parameter (e.g. api_key)" },
];

const TONE_OPTIONS: Array<{ value: DeclarativeTone; label: string }> = [
  { value: "default", label: "Default" },
  { value: "primary", label: "Primary" },
  { value: "success", label: "Success" },
  { value: "warning", label: "Warning" },
  { value: "danger", label: "Danger" },
];

export const WidgetManagerTab: Component = () => {
  const board = useBoard();

  const [subTab, setSubTab] = createSignal<ManagerSubTab>("installed");
  const [filter, setFilter] = createSignal<SourceFilter>("all");
  const [search, setSearch] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);

  // Installed actions
  const [confirmUninstallId, setConfirmUninstallId] = createSignal<string | null>(null);
  const [forkingId, setForkingId] = createSignal<string | null>(null);
  const [forkNewId, setForkNewId] = createSignal("");
  const [forkNewName, setForkNewName] = createSignal("");

  // Code Editor modal
  const [editorOpen, setEditorOpen] = createSignal(false);
  const [editorSeed, setEditorSeed] = createSignal<EditorFilesSeed | null>(null);

  // Flow 1: ZIP upload
  const [zipFile, setZipFile] = createSignal<File | null>(null);
  const [dragActive, setDragActive] = createSignal(false);

  // Flow 2: URL / GitHub install
  const [remoteUrl, setRemoteUrl] = createSignal("");
  const [urlReview, setUrlReview] = createSignal<WidgetPermissionReview | null>(null);

  // Flow 3: No-Code API Builder
  const [ncId, setNcId] = createSignal("custom.api-widget");
  const [ncName, setNcName] = createSignal("");
  const [ncDesc, setNcDesc] = createSignal("");
  const [ncTargetUrl, setNcTargetUrl] = createSignal("");
  const [ncAuthMode, setNcAuthMode] = createSignal<AuthMode>("none");
  const [ncAuthHeader, setNcAuthHeader] = createSignal("X-API-Key");
  const [ncAuthQueryParam, setNcAuthQueryParam] = createSignal("api_key");
  const [ncCacheTtl, setNcCacheTtl] = createSignal(60);
  const [ncRefreshSec, setNcRefreshSec] = createSignal(120);
  const [ncTemplate, setNcTemplate] = createSignal<DeclarativeTemplate>("stat-grid");
  const [ncFields, setNcFields] = createSignal<FieldDraft[]>([
    { label: "Metric 1", path: "", suffix: "", tone: "default" },
  ]);
  const [ncItemsPath, setNcItemsPath] = createSignal("");
  const [ncTitlePath, setNcTitlePath] = createSignal("title");
  const [ncSubtitlePath, setNcSubtitlePath] = createSignal("");
  const [ncMetaPath, setNcMetaPath] = createSignal("");
  const [ncImagePath, setNcImagePath] = createSignal("");
  const [ncLinkPath, setNcLinkPath] = createSignal("");
  const [ncBadgePath, setNcBadgePath] = createSignal("");
  const [ncMaxItems, setNcMaxItems] = createSignal(10);
  const [ncTestApiKey, setNcTestApiKey] = createSignal("");
  const [ncTestResult, setNcTestResult] = createSignal<unknown>(undefined);
  const [ncTestStatus, setNcTestStatus] = createSignal<number | null>(null);

  const filteredRegistry = createMemo(() => {
    const f = filter();
    const q = search().trim().toLowerCase();
    return board.state.registry.filter((entry) => {
      if (f === "custom" && entry.source === "builtin") return false;
      if (f === "builtin" && entry.source !== "builtin") return false;
      if (!q) return true;
      return (
        entry.manifest.name.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.manifest.description.toLowerCase().includes(q)
      );
    });
  });

  const customCount = createMemo(
    () => board.state.registry.filter((e) => e.source !== "builtin").length,
  );

  function clearFeedback(): void {
    setError(null);
    setNotice(null);
  }

  function openNewCodeEditor(): void {
    clearFeedback();
    setEditorSeed(null);
    setEditorOpen(true);
  }

  async function openEditWidget(entry: WidgetRegistryEntry): Promise<void> {
    clearFeedback();
    if (entry.source === "nocode" && entry.manifest.declarative) {
      const rule = entry.manifest.proxyRules[0];
      const spec = entry.manifest.declarative;
      setNcId(entry.id);
      setNcName(entry.manifest.name);
      setNcDesc(entry.manifest.description);
      setNcTargetUrl(rule?.url ?? "");
      if (rule?.auth === "secret") {
        if (rule.authHeader) {
          setNcAuthMode("header");
          setNcAuthHeader(rule.authHeader);
        } else if (rule.authQueryParam) {
          setNcAuthMode("query");
          setNcAuthQueryParam(rule.authQueryParam);
        } else {
          setNcAuthMode("bearer");
        }
      } else {
        setNcAuthMode("none");
      }
      setNcCacheTtl(rule?.cacheTtlSeconds ?? 60);
      setNcRefreshSec(spec.refreshSeconds ?? 120);
      setNcTemplate(spec.template);
      setNcFields(
        spec.fields.length > 0
          ? spec.fields.map((f) => ({
              label: f.label,
              path: f.path,
              suffix: f.suffix ?? "",
              tone: f.tone ?? "default",
            }))
          : [{ label: "Metric 1", path: "", suffix: "", tone: "default" }],
      );
      setNcItemsPath(spec.itemsPath ?? "");
      setNcTitlePath(spec.titlePath ?? "");
      setNcSubtitlePath(spec.subtitlePath ?? "");
      setNcMetaPath(spec.metaPath ?? "");
      setNcImagePath(spec.imagePath ?? "");
      setNcLinkPath(spec.linkPath ?? "");
      setNcBadgePath(spec.badgePath ?? "");
      setNcMaxItems(spec.maxItems ?? 10);
      setNcTestResult(undefined);
      setNcTestStatus(null);
      setSubTab("nocode");
      return;
    }

    setBusy(true);
    try {
      const files = await api.getWidgetFiles(entry.id);
      setEditorSeed({
        manifestJson: files.manifestJson,
        entryCode: files.entryCode,
        styleCss: files.styleCss,
      });
      setEditorOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load widget source files.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleEnabled(entry: WidgetRegistryEntry): Promise<void> {
    clearFeedback();
    setBusy(true);
    try {
      const res = await api.toggleWidgetEnabled(entry.id, !entry.enabled);
      board.setRegistry(res.widgets);
      setNotice(
        `${entry.manifest.name} is now ${!entry.enabled ? "enabled" : "disabled"}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle widget.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddToBoard(widgetId: string): Promise<void> {
    clearFeedback();
    setBusy(true);
    try {
      await board.addWidget({ widgetId });
      setNotice(`Added "${widgetId}" to the board.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add widget to board.");
    } finally {
      setBusy(false);
    }
  }

  function startFork(entry: WidgetRegistryEntry): void {
    clearFeedback();
    setConfirmUninstallId(null);
    setForkingId(entry.id);
    const suffix = entry.id.includes(".") ? entry.id.split(".").slice(1).join("-") : entry.id;
    setForkNewId(`custom.${suffix}-fork`);
    setForkNewName(`${entry.manifest.name} (Copy)`);
  }

  async function submitFork(sourceId: string): Promise<void> {
    clearFeedback();
    setBusy(true);
    try {
      const res = await api.forkWidget(sourceId, {
        newId: forkNewId().trim(),
        newName: forkNewName().trim(),
      });
      board.setRegistry(res.widgets);
      setForkingId(null);
      setNotice(`Forked into "${res.widget.manifest.name}" (${res.widget.id}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fork widget.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUninstall(id: string): Promise<void> {
    clearFeedback();
    setBusy(true);
    try {
      const res = await api.uninstallWidget(id);
      board.setRegistry(res.widgets);
      setConfirmUninstallId(null);
      setNotice(`Uninstalled widget "${id}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to uninstall widget.");
    } finally {
      setBusy(false);
    }
  }

  // Flow 1: ZIP Upload
  async function handleZipUpload(): Promise<void> {
    const file = zipFile();
    if (!file) {
      setError("Select a .zip widget package first.");
      return;
    }
    clearFeedback();
    setBusy(true);
    try {
      const res = await api.uploadWidgetZip(file);
      board.setRegistry(res.widgets);
      setZipFile(null);
      setNotice(
        `Installed "${res.widget.manifest.name}" (${res.widget.id}) and hot-reloaded any active instances.`,
      );
      setSubTab("installed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to install .zip package.");
    } finally {
      setBusy(false);
    }
  }

  // Flow 2: URL / GitHub Inspect & Confirm
  async function handlePreviewUrl(): Promise<void> {
    clearFeedback();
    setUrlReview(null);
    const url = remoteUrl().trim();
    if (!url) {
      setError("Enter a GitHub repository, manifest URL, or .zip URL.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.previewWidgetUrl(url);
      setUrlReview(res.review);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not inspect remote widget.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmUrlInstall(): Promise<void> {
    const review = urlReview();
    if (!review) return;
    clearFeedback();
    setBusy(true);
    try {
      const res = await api.confirmWidgetUrl(remoteUrl().trim());
      board.setRegistry(res.widgets);
      setUrlReview(null);
      setRemoteUrl("");
      setNotice(`Installed "${res.widget.manifest.name}" (${res.widget.id}).`);
      setSubTab("installed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to install remote widget.");
    } finally {
      setBusy(false);
    }
  }

  // Flow 3: No-Code Builder
  function updateFieldRow(index: number, patch: Partial<FieldDraft>): void {
    setNcFields((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  function addFieldRow(): void {
    setNcFields((prev) => [
      ...prev,
      { label: `Metric ${prev.length + 1}`, path: "", suffix: "", tone: "default" },
    ]);
  }

  function removeFieldRow(index: number): void {
    setNcFields((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleTestNoCode(): Promise<void> {
    clearFeedback();
    const url = ncTargetUrl().trim();
    if (!url) {
      setError("Enter a target API URL before testing.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.testNoCodeEndpoint({
        url,
        authMode: ncAuthMode(),
        authHeader: ncAuthMode() === "header" ? ncAuthHeader().trim() : "",
        authQueryParam: ncAuthMode() === "query" ? ncAuthQueryParam().trim() : "",
        apiKey: ncTestApiKey(),
      });
      setNcTestStatus(res.status);
      setNcTestResult(res.data);
      setNotice(`Endpoint responded with HTTP ${res.status}.`);
    } catch (err) {
      setNcTestResult(undefined);
      setNcTestStatus(null);
      setError(err instanceof Error ? err.message : "Endpoint test failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNoCode(): Promise<void> {
    clearFeedback();
    const template = ncTemplate();
    const isFieldMode = template === "stat-grid" || template === "key-value";

    const fields: DeclarativeFieldMapping[] = isFieldMode
      ? ncFields()
          .filter((f) => f.label.trim() && f.path.trim())
          .map((f) => ({
            label: f.label.trim(),
            path: f.path.trim(),
            suffix: f.suffix,
            tone: f.tone,
          }))
      : [];

    if (isFieldMode && fields.length === 0) {
      setError("Add at least one mapped JSON path field.");
      return;
    }

    setBusy(true);
    try {
      const res = await api.saveNoCodeWidget({
        id: ncId().trim(),
        name: ncName().trim(),
        description: ncDesc().trim(),
        targetUrl: ncTargetUrl().trim(),
        authMode: ncAuthMode(),
        authHeader: ncAuthMode() === "header" ? ncAuthHeader().trim() : "",
        authQueryParam: ncAuthMode() === "query" ? ncAuthQueryParam().trim() : "",
        cacheTtlSeconds: Math.max(0, Math.min(86400, Number(ncCacheTtl()) || 0)),
        defaultW: template === "media-grid" ? 6 : 4,
        defaultH: template === "stat-grid" ? 2 : 3,
        declarative: {
          template,
          ruleId: "primary",
          refreshSeconds: Math.max(0, Math.min(86400, Number(ncRefreshSec()) || 0)),
          fields,
          itemsPath: ncItemsPath().trim(),
          titlePath: ncTitlePath().trim(),
          subtitlePath: ncSubtitlePath().trim(),
          metaPath: ncMetaPath().trim(),
          imagePath: ncImagePath().trim(),
          linkPath: ncLinkPath().trim(),
          badgePath: ncBadgePath().trim(),
          maxItems: Math.max(1, Math.min(50, Number(ncMaxItems()) || 10)),
          emptyMessage: "No items returned by endpoint.",
        },
      });
      board.setRegistry(res.widgets);
      setNotice(
        `Saved No-Code widget "${res.widget.manifest.name}" (${res.widget.id}).${
          ncAuthMode() !== "none"
            ? " Add it to your board and set the API Key in its widget Options."
            : ""
        }`,
      );
      setSubTab("installed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save No-Code widget.");
    } finally {
      setBusy(false);
    }
  }

  const formattedTestJson = createMemo(() => {
    const data = ncTestResult();
    if (data === undefined) return "";
    try {
      return JSON.stringify(data, null, 2).slice(0, 6000);
    } catch {
      return String(data).slice(0, 6000);
    }
  });

  const liveExtractedPreview = createMemo(() => {
    const data = ncTestResult();
    if (data === undefined) return [];
    const template = ncTemplate();
    if (template === "stat-grid" || template === "key-value") {
      return ncFields()
        .filter((f) => f.label.trim() && f.path.trim())
        .map((f) => ({
          label: f.label.trim(),
          value: formatExtractedValue(extractJsonPath(data, f.path), f.suffix),
        }));
    }
    const items = ncItemsPath().trim() ? extractJsonPath(data, ncItemsPath()) : data;
    if (!Array.isArray(items)) return [];
    return items.slice(0, 4).map((row, idx) => ({
      label: `Row ${idx + 1}`,
      value: ncTitlePath().trim()
        ? formatExtractedValue(extractJsonPath(row, ncTitlePath()))
        : formatExtractedValue(row),
    }));
  });

  return (
    <div class="flex flex-col gap-4">
      {/* Header & Sub-tabs */}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1">
          {(
            [
              { id: "installed", label: `Installed (${board.state.registry.length})` },
              { id: "zip", label: "Upload .zip" },
              { id: "url", label: "Install from URL" },
              { id: "nocode", label: "No-Code API Builder" },
            ] as const
          ).map((t) => (
            <button
              type="button"
              class={[
                "bb-btn py-1.5 px-2.5 text-xs",
                subTab() === t.id ? "border-primary text-primary bg-surface-light" : "",
              ]}
              onClick={() => {
                setSubTab(t.id);
                clearFeedback();
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          class="bb-btn-primary py-1.5 px-3 text-xs"
          onClick={openNewCodeEditor}
        >
          Open Code Editor
        </button>
      </div>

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

      <Switch>
        {/* Installed Widgets Registry */}
        <Match when={subTab() === "installed"}>
          <div class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <input
                type="search"
                class="bb-input flex-1 min-w-[180px]"
                placeholder="Filter installed widgets..."
                value={search()}
                onInput={(e) => setSearch(e.currentTarget.value)}
              />
              <div class="flex items-center gap-1">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "custom", label: `Custom (${customCount()})` },
                    { id: "builtin", label: "Built-in" },
                  ] as const
                ).map((f) => (
                  <button
                    type="button"
                    class={[
                      "bb-btn py-1 px-2.5 text-xs",
                      filter() === f.id ? "border-primary text-primary bg-surface-light" : "",
                    ]}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
              <For
                each={filteredRegistry()}
                fallback={
                  <div class="border border-line bg-canvas rounded-control p-6 text-center text-xs text-secondary">
                    No widgets match your filter.
                  </div>
                }
              >
                {(entry) => (
                  <div class="border border-line bg-canvas rounded-control p-3 flex flex-col gap-2">
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-1.5">
                          <span class="text-xs font-semibold text-main">
                            {entry.manifest.name}
                          </span>
                          <span class="font-mono-bb text-[10px] text-tertiary">
                            {entry.id}
                          </span>
                          <span class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line bg-surface-light text-secondary">
                            {entry.source}
                          </span>
                          <span class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line text-tertiary">
                            {entry.manifest.renderer === "declarative" ? "no-js" : "esm"}
                          </span>
                          <Show when={!entry.enabled}>
                            <span class="text-[10px] px-1.5 py-0.5 rounded-sm border border-warning text-warning">
                              disabled
                            </span>
                          </Show>
                        </div>
                        <p class="text-[11px] text-secondary mt-0.5">
                          {entry.manifest.description}
                        </p>
                      </div>

                      <div class="flex flex-wrap items-center gap-1 shrink-0">
                        <Show when={entry.enabled}>
                          <button
                            type="button"
                            disabled={busy()}
                            class="bb-btn py-1 px-2 text-[11px]"
                            onClick={() => void handleAddToBoard(entry.id)}
                          >
                            + Board
                          </button>
                        </Show>
                        <Show when={entry.source !== "builtin"}>
                          <button
                            type="button"
                            disabled={busy()}
                            class="bb-btn py-1 px-2 text-[11px]"
                            onClick={() => void openEditWidget(entry)}
                          >
                            Edit
                          </button>
                        </Show>
                        <button
                          type="button"
                          disabled={busy()}
                          class="bb-btn py-1 px-2 text-[11px]"
                          onClick={() => startFork(entry)}
                        >
                          Fork
                        </button>
                        <Show when={entry.source !== "builtin"}>
                          <a
                            href={`/api/widgets/${encodeURIComponent(entry.id)}/export`}
                            class="bb-btn py-1 px-2 text-[11px] no-underline"
                          >
                            .zip
                          </a>
                        </Show>
                        <button
                          type="button"
                          disabled={busy()}
                          class="bb-btn py-1 px-2 text-[11px]"
                          onClick={() => void handleToggleEnabled(entry)}
                        >
                          {entry.enabled ? "Disable" : "Enable"}
                        </button>
                        <Show when={entry.source !== "builtin"}>
                          <button
                            type="button"
                            disabled={busy()}
                            class="bb-btn py-1 px-2 text-[11px] text-danger border-danger"
                            onClick={() => {
                              setForkingId(null);
                              setConfirmUninstallId(
                                confirmUninstallId() === entry.id ? null : entry.id,
                              );
                            }}
                          >
                            Uninstall
                          </button>
                        </Show>
                      </div>
                    </div>

                    {/* Inline Fork form */}
                    <Show when={forkingId() === entry.id}>
                      <div class="border-t border-line pt-2.5 flex flex-wrap items-end gap-2">
                        <label class="flex flex-col gap-1 flex-1 min-w-[150px]">
                          <span class="text-[11px] text-secondary">New Widget ID</span>
                          <input
                            type="text"
                            class="bb-input font-mono-bb text-xs"
                            value={forkNewId()}
                            onInput={(e) => setForkNewId(e.currentTarget.value)}
                            placeholder="custom.my-fork"
                          />
                        </label>
                        <label class="flex flex-col gap-1 flex-1 min-w-[150px]">
                          <span class="text-[11px] text-secondary">New Display Name</span>
                          <input
                            type="text"
                            class="bb-input text-xs"
                            value={forkNewName()}
                            onInput={(e) => setForkNewName(e.currentTarget.value)}
                          />
                        </label>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy()}
                            class="bb-btn-primary py-1.5 px-3 text-xs"
                            onClick={() => void submitFork(entry.id)}
                          >
                            Create fork
                          </button>
                          <button
                            type="button"
                            class="bb-btn py-1.5 px-2.5 text-xs"
                            onClick={() => setForkingId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </Show>

                    {/* Inline Uninstall confirmation */}
                    <Show when={confirmUninstallId() === entry.id}>
                      <div class="border-t border-line pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span class="text-danger">
                          Remove this custom widget and all its board instances?
                        </span>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy()}
                            class="bb-btn py-1 px-2.5 text-xs border-danger text-danger"
                            onClick={() => void handleUninstall(entry.id)}
                          >
                            Confirm uninstall
                          </button>
                          <button
                            type="button"
                            class="bb-btn py-1 px-2.5 text-xs"
                            onClick={() => setConfirmUninstallId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </Show>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Match>

        {/* Flow 1: .zip Upload */}
        <Match when={subTab() === "zip"}>
          <div class="flex flex-col gap-4">
            <div
              class={[
                "border border-dashed rounded-control p-6 text-center transition-colors flex flex-col items-center gap-3",
                dragActive()
                  ? "border-primary bg-surface-light"
                  : "border-line bg-canvas",
              ]}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer?.files?.[0];
                if (dropped) setZipFile(dropped);
              }}
            >
              <div class="text-xs font-medium text-main">
                Drop a widget .zip archive here or select a file
              </div>
              <p class="text-[11px] text-secondary max-w-md">
                Packages are validated against the widget manifest schema with zip-slip and size
                guards. Re-uploading an existing custom widget ID hot-reloads active instances.
              </p>

              <label class="bb-btn py-1.5 px-3 text-xs cursor-pointer">
                Choose .zip file
                <input
                  type="file"
                  accept=".zip,application/zip"
                  class="hidden"
                  onChange={(e) => {
                    const selected = e.currentTarget.files?.[0] ?? null;
                    setZipFile(selected);
                  }}
                />
              </label>

              <Show when={zipFile()}>
                {(file) => (
                  <div class="flex items-center gap-2 text-xs text-main bg-surface-light px-3 py-1.5 rounded-control border border-line">
                    <span class="font-mono-bb">{file().name}</span>
                    <span class="text-tertiary">
                      ({Math.max(1, Math.round(file().size / 1024))} KB)
                    </span>
                  </div>
                )}
              </Show>

              <button
                type="button"
                disabled={busy() || !zipFile()}
                class="bb-btn-primary py-1.5 px-4 text-xs"
                onClick={() => void handleZipUpload()}
              >
                {busy() ? "Installing..." : "Validate & install .zip"}
              </button>
            </div>

            <div class="border border-line bg-canvas rounded-control p-3.5 text-xs flex flex-col gap-1.5">
              <p class="font-medium text-main">Expected package structure</p>
              <pre class="font-mono-bb text-[11px] text-secondary bg-surface-light p-2.5 rounded-control overflow-x-auto">
{`my-widget.zip
├── widget.json   # Required manifest (id, name, version, entry, proxyRules...)
├── index.js      # Required for renderer: "module" -> export function mount(container, sdk)
└── style.css     # Optional scoped stylesheet`}
              </pre>
            </div>
          </div>
        </Match>

        {/* Flow 2: GitHub / Manifest URL Installer */}
        <Match when={subTab() === "url"}>
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-2">
              <label class="text-xs font-medium text-main" for="bb-remote-widget-url">
                GitHub repository, manifest URL, or .zip archive URL
              </label>
              <div class="flex flex-col sm:flex-row gap-2">
                <input
                  id="bb-remote-widget-url"
                  type="url"
                  class="bb-input flex-1"
                  placeholder="https://github.com/user/my-blomboard-widget or https://.../widget.json"
                  value={remoteUrl()}
                  onInput={(e) => {
                    setRemoteUrl(e.currentTarget.value);
                    setUrlReview(null);
                  }}
                />
                <button
                  type="button"
                  disabled={busy()}
                  class="bb-btn-primary py-1.5 px-4 text-xs shrink-0"
                  onClick={() => void handlePreviewUrl()}
                >
                  {busy() && !urlReview() ? "Inspecting..." : "Inspect permissions"}
                </button>
              </div>
              <p class="text-[11px] text-tertiary">
                Supports GitHub repo/tree/blob links, direct raw widget.json URLs, and .zip
                release archives. Every remote widget requires permission review before install.
              </p>
            </div>

            <Show when={urlReview()}>
              {(review) => (
                <div class="border border-line bg-canvas rounded-control p-4 flex flex-col gap-3">
                  <div class="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                    <div>
                      <div class="flex items-center gap-2">
                        <h4 class="text-sm font-semibold text-main">
                          {review().manifest.name}
                        </h4>
                        <span class="font-mono-bb text-[11px] text-tertiary">
                          v{review().manifest.version}
                        </span>
                      </div>
                      <p class="text-xs text-secondary mt-0.5">
                        {review().manifest.description}
                      </p>
                      <p class="font-mono-bb text-[11px] text-tertiary mt-1">
                        ID: {review().manifest.id} | Author: {review().manifest.author}
                      </p>
                    </div>
                    <span class="text-[11px] px-2 py-0.5 rounded-sm border border-line bg-surface-light text-secondary">
                      {review().resolvedSourceType === "zip" ? "ZIP Archive" : "Manifest URL"}
                    </span>
                  </div>

                  {/* Permission checklist */}
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div class="border border-line rounded-control p-2.5 bg-surface-light">
                      <p class="text-[11px] text-tertiary">Code Execution</p>
                      <p
                        class={[
                          "font-medium mt-0.5",
                          review().permissions.executesJavaScript
                            ? "text-warning"
                            : "text-success",
                        ]}
                      >
                        {review().permissions.executesJavaScript
                          ? "Runs custom ES module JavaScript"
                          : "Declarative only (zero custom JS)"}
                      </p>
                    </div>

                    <div class="border border-line rounded-control p-2.5 bg-surface-light">
                      <p class="text-[11px] text-tertiary">Encrypted Secrets</p>
                      <p class="font-medium text-main mt-0.5">
                        {review().permissions.usesSecrets
                          ? "Requests instance API key / secret"
                          : "No secrets requested"}
                      </p>
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5 text-xs">
                    <p class="text-[11px] font-medium text-secondary">
                      Allowed Proxy Domains ({review().permissions.proxyDomains.length})
                    </p>
                    <Show
                      when={review().permissions.proxyDomains.length > 0}
                      fallback={
                        <p class="text-[11px] text-tertiary">
                          None (this widget does not make server-proxied network requests).
                        </p>
                      }
                    >
                      <div class="flex flex-wrap gap-1.5">
                        <For each={review().permissions.proxyDomains}>
                          {(domain) => (
                            <span class="font-mono-bb text-[11px] px-2 py-0.5 rounded-sm border border-line bg-surface-light text-main">
                              {domain}
                            </span>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>

                  <Show when={review().isBuiltinConflict}>
                    <div class="border border-danger bg-surface-light rounded-control p-2.5 text-xs text-danger">
                      Blocked: Widget ID "{review().manifest.id}" conflicts with a built-in widget
                      and cannot be installed.
                    </div>
                  </Show>

                  <Show when={review().alreadyInstalled && !review().isBuiltinConflict}>
                    <div class="border border-warning bg-surface-light rounded-control p-2.5 text-xs text-warning">
                      A custom widget with ID "{review().manifest.id}" is already installed.
                      Approving will update its files and hot-reload existing instances.
                    </div>
                  </Show>

                  <div class="flex items-center justify-end gap-2 pt-2 border-t border-line">
                    <button
                      type="button"
                      class="bb-btn py-1.5 px-3 text-xs"
                      onClick={() => setUrlReview(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy() || review().isBuiltinConflict}
                      class="bb-btn-primary py-1.5 px-4 text-xs"
                      onClick={() => void handleConfirmUrlInstall()}
                    >
                      {busy()
                        ? "Installing..."
                        : review().alreadyInstalled
                          ? "Approve & update widget"
                          : "Approve & install widget"}
                    </button>
                  </div>
                </div>
              )}
            </Show>
          </div>
        </Match>

        {/* Flow 3: No-Code Custom API Widget Builder */}
        <Match when={subTab() === "nocode"}>
          <div class="flex flex-col gap-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label class="flex flex-col gap-1">
                <span class="text-xs font-medium text-main">Widget Name</span>
                <input
                  type="text"
                  class="bb-input"
                  placeholder="Homelab Disk Stats"
                  value={ncName()}
                  onInput={(e) => {
                    const val = e.currentTarget.value;
                    setNcName(val);
                    if (!ncId() || ncId() === "custom.api-widget") {
                      const slug = val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, "-")
                        .replace(/^-+|-+$/g, "")
                        .slice(0, 40);
                      if (slug) setNcId(`custom.${slug}`);
                    }
                  }}
                />
              </label>

              <label class="flex flex-col gap-1">
                <span class="text-xs font-medium text-main">Widget ID</span>
                <input
                  type="text"
                  class="bb-input font-mono-bb"
                  placeholder="custom.homelab-stats"
                  value={ncId()}
                  onInput={(e) => setNcId(e.currentTarget.value)}
                />
              </label>

              <label class="flex flex-col gap-1 sm:col-span-2">
                <span class="text-xs font-medium text-main">Description</span>
                <input
                  type="text"
                  class="bb-input"
                  placeholder="Optional summary shown in the Widget Picker"
                  value={ncDesc()}
                  onInput={(e) => setNcDesc(e.currentTarget.value)}
                />
              </label>
            </div>

            {/* Endpoint & Auth */}
            <div class="border border-line bg-canvas rounded-control p-3.5 flex flex-col gap-3">
              <p class="text-xs font-semibold text-main">API Endpoint & Proxy</p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label class="flex flex-col gap-1 sm:col-span-2">
                  <span class="text-xs text-secondary">Target JSON API URL</span>
                  <input
                    type="url"
                    class="bb-input font-mono-bb text-xs"
                    placeholder="https://api.example.com/v1/status"
                    value={ncTargetUrl()}
                    onInput={(e) => setNcTargetUrl(e.currentTarget.value)}
                  />
                </label>

                <div class="flex flex-col gap-1">
                  <span class="text-xs text-secondary">Authentication</span>
                  <CustomSelect
                    ariaLabel="API authentication mode"
                    value={ncAuthMode()}
                    options={AUTH_OPTIONS}
                    onChange={(v) => setNcAuthMode(v as AuthMode)}
                  />
                </div>

                <Show when={ncAuthMode() === "header"}>
                  <label class="flex flex-col gap-1">
                    <span class="text-xs text-secondary">Header Name</span>
                    <input
                      type="text"
                      class="bb-input font-mono-bb text-xs"
                      value={ncAuthHeader()}
                      onInput={(e) => setNcAuthHeader(e.currentTarget.value)}
                      placeholder="X-API-Key"
                    />
                  </label>
                </Show>

                <Show when={ncAuthMode() === "query"}>
                  <label class="flex flex-col gap-1">
                    <span class="text-xs text-secondary">Query Parameter Name</span>
                    <input
                      type="text"
                      class="bb-input font-mono-bb text-xs"
                      value={ncAuthQueryParam()}
                      onInput={(e) => setNcAuthQueryParam(e.currentTarget.value)}
                      placeholder="api_key"
                    />
                  </label>
                </Show>

                <div class="grid grid-cols-2 gap-2">
                  <label class="flex flex-col gap-1">
                    <span class="text-xs text-secondary">Cache TTL (sec)</span>
                    <input
                      type="number"
                      min="0"
                      max="86400"
                      class="bb-input"
                      value={ncCacheTtl()}
                      onInput={(e) => setNcCacheTtl(Number(e.currentTarget.value) || 0)}
                    />
                  </label>
                  <label class="flex flex-col gap-1">
                    <span class="text-xs text-secondary">Refresh (sec)</span>
                    <input
                      type="number"
                      min="0"
                      max="86400"
                      class="bb-input"
                      value={ncRefreshSec()}
                      onInput={(e) => setNcRefreshSec(Number(e.currentTarget.value) || 0)}
                    />
                  </label>
                </div>
              </div>

              {/* Endpoint tester */}
              <div class="flex flex-wrap items-end gap-2 pt-2 border-t border-line">
                <Show when={ncAuthMode() !== "none"}>
                  <label class="flex flex-col gap-1 flex-1 min-w-[200px]">
                    <span class="text-[11px] text-secondary">
                      Test API Key (used only for testing; saved per instance in Options)
                    </span>
                    <input
                      type="password"
                      class="bb-input text-xs"
                      placeholder="Optional key to test response"
                      value={ncTestApiKey()}
                      onInput={(e) => setNcTestApiKey(e.currentTarget.value)}
                    />
                  </label>
                </Show>
                <button
                  type="button"
                  disabled={busy()}
                  class="bb-btn py-1.5 px-3 text-xs"
                  onClick={() => void handleTestNoCode()}
                >
                  {busy() ? "Testing..." : "Test endpoint"}
                </button>
              </div>

              <Show when={ncTestStatus() !== null}>
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pt-2">
                  <div class="flex flex-col gap-1">
                    <span class="text-[11px] text-tertiary">
                      Sample JSON response (HTTP {ncTestStatus()})
                    </span>
                    <pre class="font-mono-bb text-[11px] text-secondary bg-surface-light border border-line rounded-control p-2.5 max-h-48 overflow-auto">
                      {formattedTestJson()}
                    </pre>
                  </div>
                  <div class="flex flex-col gap-1">
                    <span class="text-[11px] text-tertiary">Live extracted preview</span>
                    <div class="bg-surface-light border border-line rounded-control p-2.5 max-h-48 overflow-auto flex flex-col gap-1.5 text-xs">
                      <For
                        each={liveExtractedPreview()}
                        fallback={
                          <span class="text-[11px] text-tertiary">
                            Fill in JSON paths below to see extracted values live.
                          </span>
                        }
                      >
                        {(item) => (
                          <div class="flex items-center justify-between gap-2 border-b border-line pb-1 last:border-b-0 last:pb-0">
                            <span class="text-secondary truncate">{item.label}</span>
                            <span class="font-mono-bb text-main truncate">{item.value}</span>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>
                </div>
              </Show>
            </div>

            {/* Template & Field Mapping */}
            <div class="border border-line bg-canvas rounded-control p-3.5 flex flex-col gap-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="text-xs font-semibold text-main">Display Template & JSON Paths</p>
                <div class="w-64">
                  <CustomSelect
                    ariaLabel="Declarative display template"
                    value={ncTemplate()}
                    options={TEMPLATE_OPTIONS}
                    onChange={(v) => setNcTemplate(v as DeclarativeTemplate)}
                  />
                </div>
              </div>

              <Show
                when={ncTemplate() === "stat-grid" || ncTemplate() === "key-value"}
                fallback={
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label class="flex flex-col gap-1">
                      <span class="text-[11px] text-secondary">
                        Items Array Path (leave blank if root is array)
                      </span>
                      <input
                        type="text"
                        class="bb-input font-mono-bb text-xs"
                        placeholder="data.items"
                        value={ncItemsPath()}
                        onInput={(e) => setNcItemsPath(e.currentTarget.value)}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-[11px] text-secondary">Title Path (per item)</span>
                      <input
                        type="text"
                        class="bb-input font-mono-bb text-xs"
                        placeholder="title"
                        value={ncTitlePath()}
                        onInput={(e) => setNcTitlePath(e.currentTarget.value)}
                      />
                    </label>
                    <Show when={ncTemplate() === "item-list"}>
                      <label class="flex flex-col gap-1">
                        <span class="text-[11px] text-secondary">Subtitle Path (optional)</span>
                        <input
                          type="text"
                          class="bb-input font-mono-bb text-xs"
                          placeholder="author.name"
                          value={ncSubtitlePath()}
                          onInput={(e) => setNcSubtitlePath(e.currentTarget.value)}
                        />
                      </label>
                      <label class="flex flex-col gap-1">
                        <span class="text-[11px] text-secondary">Right Meta Path (optional)</span>
                        <input
                          type="text"
                          class="bb-input font-mono-bb text-xs"
                          placeholder="status"
                          value={ncMetaPath()}
                          onInput={(e) => setNcMetaPath(e.currentTarget.value)}
                        />
                      </label>
                    </Show>
                    <label class="flex flex-col gap-1">
                      <span class="text-[11px] text-secondary">Image URL Path (optional)</span>
                      <input
                        type="text"
                        class="bb-input font-mono-bb text-xs"
                        placeholder="thumbnail"
                        value={ncImagePath()}
                        onInput={(e) => setNcImagePath(e.currentTarget.value)}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-[11px] text-secondary">Link URL Path (optional)</span>
                      <input
                        type="text"
                        class="bb-input font-mono-bb text-xs"
                        placeholder="html_url"
                        value={ncLinkPath()}
                        onInput={(e) => setNcLinkPath(e.currentTarget.value)}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-[11px] text-secondary">Badge Path (optional)</span>
                      <input
                        type="text"
                        class="bb-input font-mono-bb text-xs"
                        placeholder="tag"
                        value={ncBadgePath()}
                        onInput={(e) => setNcBadgePath(e.currentTarget.value)}
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <span class="text-[11px] text-secondary">Max Items</span>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        class="bb-input"
                        value={ncMaxItems()}
                        onInput={(e) => setNcMaxItems(Number(e.currentTarget.value) || 10)}
                      />
                    </label>
                  </div>
                }
              >
                <div class="flex flex-col gap-2">
                  <For each={ncFields()}>
                    {(field, idx) => (
                      <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <label class="sm:col-span-3 flex flex-col gap-1">
                          <span class="text-[11px] text-secondary">Label</span>
                          <input
                            type="text"
                            class="bb-input text-xs"
                            value={field.label}
                            onInput={(e) => updateFieldRow(idx(), { label: e.currentTarget.value })}
                          />
                        </label>
                        <label class="sm:col-span-4 flex flex-col gap-1">
                          <span class="text-[11px] text-secondary">JSON Path</span>
                          <input
                            type="text"
                            class="bb-input font-mono-bb text-xs"
                            placeholder="stats.activeUsers"
                            value={field.path}
                            onInput={(e) => updateFieldRow(idx(), { path: e.currentTarget.value })}
                          />
                        </label>
                        <label class="sm:col-span-2 flex flex-col gap-1">
                          <span class="text-[11px] text-secondary">Suffix</span>
                          <input
                            type="text"
                            class="bb-input text-xs"
                            placeholder="%"
                            value={field.suffix}
                            onInput={(e) => updateFieldRow(idx(), { suffix: e.currentTarget.value })}
                          />
                        </label>
                        <div class="sm:col-span-2 flex flex-col gap-1">
                          <span class="text-[11px] text-secondary">Tone</span>
                          <CustomSelect
                            ariaLabel="Metric tone"
                            value={field.tone}
                            options={TONE_OPTIONS}
                            onChange={(v) => updateFieldRow(idx(), { tone: v as DeclarativeTone })}
                          />
                        </div>
                        <div class="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            disabled={ncFields().length <= 1}
                            class="bb-btn py-1.5 px-2 text-xs text-danger"
                            title="Remove field"
                            onClick={() => removeFieldRow(idx())}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    )}
                  </For>

                  <div>
                    <button
                      type="button"
                      class="bb-btn py-1 px-2.5 text-xs"
                      onClick={addFieldRow}
                    >
                      + Add field
                    </button>
                  </div>
                </div>
              </Show>
            </div>

            <div class="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy()}
                class="bb-btn-primary py-1.5 px-4 text-xs"
                onClick={() => void handleSaveNoCode()}
              >
                {busy() ? "Saving..." : "Save No-Code widget"}
              </button>
            </div>
          </div>
        </Match>
      </Switch>

      <WidgetCodeEditorModal
        open={editorOpen()}
        seed={editorSeed()}
        onClose={() => setEditorOpen(false)}
        onSaved={(widget, widgets) => {
          board.setRegistry(widgets);
          setNotice(`Saved "${widget.manifest.name}" (${widget.id}).`);
        }}
      />
    </div>
  );
};
