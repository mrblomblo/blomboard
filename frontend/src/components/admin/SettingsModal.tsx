import {
  BORDER_RADIUS_PRESETS,
  GRID_COLUMN_OPTIONS,
  sortForMobile,
  type AutocompleteAuthType,
  type AutocompleteProvider,
  type AutocompleteResponseFormat,
  type BookmarkSortMode,
  type CurrencyProviderConfig,
  type CustomPresetSummary,
  type LayoutPreset,
  type SearchAutocompleteConfig,
  type SearchEngine,
  type ThemeDefinition,
} from "@blomboard/shared";
import { createEffect, createSignal, For, Match, Show, Switch, type Component } from "solid-js";
import { api } from "../../lib/api";
import { updateDocumentFavicon } from "../../lib/theme";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import { useStartpage } from "../../stores/startpageStore";
import { CustomSelect } from "../ui/CustomSelect";
import { Dialog } from "../ui/Dialog";
import { AppearanceExtrasSection } from "./AppearanceExtrasSection";
import { BackupRestoreSection } from "./BackupRestoreSection";
import { KeybindingsTab } from "./KeybindingsTab";
import { ThemeEditorModal, type ThemeEditorSeed } from "./ThemeEditorModal";
import { WidgetManagerTab } from "./WidgetManagerTab";

type SettingsTab =
  | "appearance"
  | "layout"
  | "widgets"
  | "bookmarks"
  | "search"
  | "keybindings"
  | "account";

const PRESET_OPTIONS: Array<{ id: LayoutPreset; title: string; desc: string }> = [
  {
    id: "minimal",
    title: "Minimal Startpage",
    desc: "Frameless clock, omnibox, and bookmarks.",
  },
  {
    id: "blom-suite",
    title: "Blom Suite Dashboard",
    desc: "Core startpage paired with Blombooru, Blombook, Blombrain, and Health.",
  },
  {
    id: "blank",
    title: "Blank Canvas",
    desc: "Clear all widgets and start from scratch.",
  },
];

export const SettingsModal: Component = () => {
  const app = useApp();
  const board = useBoard();
  const startpage = useStartpage();

  const [tab, setTab] = createSignal<SettingsTab>("appearance");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);

  // Appearance
  const [radiusDraft, setRadiusDraft] = createSignal<number | null>(null);
  const [themeEditorOpen, setThemeEditorOpen] = createSignal(false);
  const [themeEditorSeed, setThemeEditorSeed] = createSignal<ThemeEditorSeed | null>(null);

  // Layout
  const [confirmPreset, setConfirmPreset] = createSignal<LayoutPreset | null>(null);
  const [customPresets, setCustomPresets] = createSignal<CustomPresetSummary[]>([]);
  const [customPresetsLoaded, setCustomPresetsLoaded] = createSignal(false);
  const [newPresetName, setNewPresetName] = createSignal("");
  const [confirmCustomPresetId, setConfirmCustomPresetId] = createSignal<string | null>(null);

  // Account
  const [titleDraft, setTitleDraft] = createSignal(app.state.settings.siteTitle);

  // Bookmarks tab
  const [newCategoryName, setNewCategoryName] = createSignal("");
  const [renamingCatId, setRenamingCatId] = createSignal<string | null>(null);
  const [renameCatDraft, setRenameCatDraft] = createSignal("");

  // Search Engines tab
  const [editingEngineId, setEditingEngineId] = createSignal<string | null>(null);
  const [engineName, setEngineName] = createSignal("");
  const [engineUrl, setEngineUrl] = createSignal("");
  const [engineBang, setEngineBang] = createSignal("");
  const [engineDefault, setEngineDefault] = createSignal(false);

  // Currency config
  const [currencyCfg, setCurrencyCfg] = createSignal<
    (CurrencyProviderConfig & { hasApiKey: boolean }) | null
  >(null);
  const [currencyApiKeyDraft, setCurrencyApiKeyDraft] = createSignal("");
  const [currencyClearKey, setCurrencyClearKey] = createSignal(false);

  // Search Autocomplete config
  const [acCfg, setAcCfg] = createSignal<
    (SearchAutocompleteConfig & { hasApiKey: boolean }) | null
  >(null);
  const [acApiKeyDraft, setAcApiKeyDraft] = createSignal("");
  const [acClearKey, setAcClearKey] = createSignal(false);

  createEffect(
    () => app.state.settings.siteTitle,
    (title) => {
      setTitleDraft(title);
    },
  );

  createEffect(
    () => ({ open: board.state.settingsOpen, initialTab: board.state.settingsInitialTab }),
    ({ open, initialTab }) => {
      if (
        open &&
        initialTab &&
        (initialTab === "appearance" ||
          initialTab === "layout" ||
          initialTab === "widgets" ||
          initialTab === "bookmarks" ||
          initialTab === "search" ||
          initialTab === "keybindings" ||
          initialTab === "account")
      ) {
        setTab(initialTab);
      }
    },
  );

  createEffect(
    () => ({ open: board.state.settingsOpen, currentTab: tab() }),
    ({ open, currentTab }) => {
      if (open && currentTab === "layout" && !customPresetsLoaded()) {
        void api
          .listCustomPresets()
          .then((res) => {
            setCustomPresets(res.presets);
            setCustomPresetsLoaded(true);
          })
          .catch(() => {});
      }
      if (open && currentTab === "search") {
        if (!currencyCfg()) {
          void api
            .getCurrencyConfig()
            .then((res) => setCurrencyCfg(res.config))
            .catch(() => {});
        }
        if (!acCfg()) {
          void api
            .getAutocompleteConfig()
            .then((res) => setAcCfg(res.config))
            .catch(() => {});
        }
      }
    },
  );

  const displayedRadius = () => radiusDraft() ?? app.state.settings.borderRadius;

  async function savePatch(patch: Parameters<typeof app.updateSettings>[0]): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await app.updateSettings(patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setBusy(false);
    }
  }

  function previewRadius(px: number): void {
    const clamped = Math.max(0, Math.min(24, Math.round(px)));
    setRadiusDraft(clamped);
    document.documentElement.style.setProperty("--radius-base", `${clamped}px`);
    updateDocumentFavicon(app.activeTheme().variables, clamped);
  }

  async function commitRadius(px: number): Promise<void> {
    const clamped = Math.max(0, Math.min(24, Math.round(px)));
    await savePatch({ borderRadius: clamped });
    setRadiusDraft(null);
  }

  async function selectTheme(themeId: string): Promise<void> {
    await savePatch({ activeThemeId: themeId });
  }

  async function handleSaveTitle(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const cleaned = titleDraft().trim();
    if (!cleaned) return;
    await savePatch({ siteTitle: cleaned });
    setNotice("Board title updated.");
  }

  async function handleApplyPreset(preset: LayoutPreset): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await board.applyPreset(preset);
      setConfirmPreset(null);
      board.closeSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCurrentPreset(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const name = newPresetName().trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createCustomPreset({ name });
      setCustomPresets(res.presets);
      setCustomPresetsLoaded(true);
      setNewPresetName("");
      setNotice(`Saved layout preset "${res.preset.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save layout preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOverwriteCustomPreset(preset: CustomPresetSummary): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateCustomPreset(preset.id, { overwriteWithCurrent: true });
      setCustomPresets(res.presets);
      setNotice(`Updated preset "${res.preset.name}" with current layout.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update saved preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyCustomPreset(preset: CustomPresetSummary): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await board.applyCustomPreset(preset.id);
      setConfirmCustomPresetId(null);
      board.closeSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply saved preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCustomPreset(preset: CustomPresetSummary): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.deleteCustomPreset(preset.id);
      setCustomPresets(res.presets);
      if (confirmCustomPresetId() === preset.id) {
        setConfirmCustomPresetId(null);
      }
      setNotice(`Deleted preset "${preset.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete saved preset.");
    } finally {
      setBusy(false);
    }
  }

  async function handleImportHtml(file: File | undefined): Promise<void> {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const html = await file.text();
      const res = await startpage.importBookmarksHtml(html);
      setNotice(
        `Imported ${res.importedBookmarks} bookmark${res.importedBookmarks === 1 ? "" : "s"} and ${res.importedCategories} categor${res.importedCategories === 1 ? "y" : "ies"}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import bookmarks.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCategory(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const cleaned = newCategoryName().trim();
    if (!cleaned) return;
    setBusy(true);
    setError(null);
    try {
      await startpage.createCategory({ name: cleaned });
      setNewCategoryName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRenameCategory(catId: string): Promise<void> {
    const cleaned = renameCatDraft().trim();
    if (!cleaned) return;
    setBusy(true);
    setError(null);
    try {
      await startpage.updateCategory(catId, { name: cleaned });
      setRenamingCatId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename category.");
    } finally {
      setBusy(false);
    }
  }

  function resetEngineForm(): void {
    setEditingEngineId(null);
    setEngineName("");
    setEngineUrl("");
    setEngineBang("");
    setEngineDefault(false);
  }

  function startEditEngine(engine: SearchEngine): void {
    setEditingEngineId(engine.id);
    setEngineName(engine.name);
    setEngineUrl(engine.urlTemplate);
    setEngineBang(engine.bang ?? "");
    setEngineDefault(engine.isDefault);
  }

  async function handleSaveEngine(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const id = editingEngineId();
      if (id) {
        await startpage.updateSearchEngine(id, {
          name: engineName().trim(),
          urlTemplate: engineUrl().trim(),
          bang: engineBang().trim() || null,
          isDefault: engineDefault(),
        });
      } else {
        await startpage.createSearchEngine({
          name: engineName().trim(),
          urlTemplate: engineUrl().trim(),
          bang: engineBang().trim() || null,
          isDefault: engineDefault(),
        });
      }
      resetEngineForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save search engine.");
    } finally {
      setBusy(false);
    }
  }

  async function moveEngine(id: string, delta: -1 | 1): Promise<void> {
    const list = [...startpage.state.searchEngines];
    const idx = list.findIndex((e) => e.id === id);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(swapIdx, 0, moved!);
    await startpage.reorderSearchEngines(list.map((e) => e.id));
  }

  async function handleSaveAutocompleteConfig(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const cfg = acCfg();
    if (!cfg) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateAutocompleteConfig({
        enabled: cfg.enabled,
        provider: cfg.provider,
        customUrl: cfg.customUrl,
        responseFormat: cfg.responseFormat,
        resultsPath: cfg.resultsPath,
        itemField: cfg.itemField,
        authType: cfg.authType,
        apiKeyHeader: cfg.apiKeyHeader,
        apiKeyQueryParam: cfg.apiKeyQueryParam,
        maxSuggestions: cfg.maxSuggestions,
        ...(acClearKey()
          ? { apiKey: null }
          : acApiKeyDraft().trim()
            ? { apiKey: acApiKeyDraft().trim() }
            : {}),
      });
      setAcCfg(res.config);
      startpage.setAutocompleteEnabled(res.config.enabled);
      setAcApiKeyDraft("");
      setAcClearKey(false);
      setNotice("Search autocomplete settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save autocomplete settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCurrencyConfig(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const cfg = currencyCfg();
    if (!cfg) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateCurrencyConfig({
        mode: cfg.mode,
        customUrl: cfg.customUrl,
        baseField: cfg.baseField,
        ratesPath: cfg.ratesPath,
        apiKeyHeader: cfg.apiKeyHeader,
        apiKeyQueryParam: cfg.apiKeyQueryParam,
        ttlHours: cfg.ttlHours,
        ...(currencyClearKey()
          ? { apiKey: null }
          : currencyApiKeyDraft().trim()
            ? { apiKey: currencyApiKeyDraft().trim() }
            : {}),
      });
      setCurrencyCfg(res.config);
      setCurrencyApiKeyDraft("");
      setCurrencyClearKey(false);
      setNotice("Currency provider settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save currency provider.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshCurrency(): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await startpage.ensureCurrencyRates(true);
      if (startpage.state.currencyError) {
        setError(startpage.state.currencyError);
      } else {
        setNotice("Exchange rates refreshed.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await app.signOut();
      board.setEditMode(false);
      board.closeSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign out failed.");
    } finally {
      setBusy(false);
    }
  }

  function openCreateTheme(source?: ThemeDefinition): void {
    const base = source ?? app.state.themes.find((t) => t.id === app.activeTheme().id) ?? app.state.themes[0];
    if (!base) return;
    setThemeEditorSeed({
      mode: "create",
      name: source ? `${source.name} (Custom)` : "Custom Theme",
      colorMode: base.mode,
      variables: { ...base.variables },
    });
    setThemeEditorOpen(true);
  }

  function openEditTheme(theme: ThemeDefinition): void {
    if (theme.isBuiltin) return;
    setThemeEditorSeed({
      mode: "edit",
      editingId: theme.id,
      name: theme.name,
      colorMode: theme.mode,
      variables: { ...theme.variables },
    });
    setThemeEditorOpen(true);
  }

  function exportThemeJson(theme: ThemeDefinition): void {
    const payload = {
      name: theme.name,
      mode: theme.mode,
      variables: theme.variables,
    };
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${theme.id}.theme.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportThemeFile(file: File): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const raw = JSON.parse(await file.text());
      const res = await api.importTheme(raw);
      app.setThemes(res.themes);
      await app.updateSettings({ activeThemeId: res.theme.id });
      setNotice(`Imported and applied theme "${res.theme.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import theme JSON.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTheme(theme: ThemeDefinition): Promise<void> {
    if (theme.isBuiltin) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.deleteTheme(theme.id);
      app.setSettingsAndThemes(res.settings, res.themes);
      setNotice(`Deleted theme "${theme.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete theme.");
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: "appearance", label: "Appearance" },
    { id: "layout", label: "Layout & Grid" },
    { id: "widgets", label: "Widgets" },
    { id: "bookmarks", label: "Bookmarks" },
    { id: "search", label: "Search & Currency" },
    { id: "keybindings", label: "Keybindings" },
    { id: "account", label: "System & Account" },
  ];

  return (
    <Dialog
      open={board.state.settingsOpen}
      onClose={() => {
        setConfirmPreset(null);
        setError(null);
        setNotice(null);
        resetEngineForm();
        board.closeSettings();
      }}
      title="Settings"
      size="lg"
    >
      <div class="flex flex-col gap-5">
        {/* Section Tabs */}
        <div class="flex flex-wrap items-center gap-1.5 border-b border-line pb-3">
          <For each={tabs}>
            {(t) => (
              <button
                type="button"
                class={[
                  "bb-btn py-1.5 px-3 text-xs",
                  tab() === t.id ? "border-primary text-primary bg-surface-light" : "",
                ]}
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                  setNotice(null);
                }}
              >
                {t.label}
              </button>
            )}
          </For>
        </div>

        <Show when={error()}>
          {(msg) => (
            <div role="alert" class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control">
              {msg()}
            </div>
          )}
        </Show>

        <Show when={notice()}>
          {(msg) => (
            <div role="status" class="border border-primary border-l-2 bg-canvas px-3 py-2 text-xs text-main rounded-control">
              {msg()}
            </div>
          )}
        </Show>

        <Switch>
          {/* Appearance Tab */}
          <Match when={tab() === "appearance"}>
            <div class="flex flex-col gap-5">
              {/* Theme */}
              <div class="flex flex-col gap-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-medium text-secondary">Theme</span>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy()}
                      class="bb-btn py-1 px-2.5 text-xs"
                      onClick={() => openCreateTheme()}
                    >
                      + New theme
                    </button>
                    <label class="bb-btn py-1 px-2.5 text-xs cursor-pointer">
                      Import JSON
                      <input
                        type="file"
                        accept=".json,application/json"
                        class="hidden"
                        disabled={busy()}
                        onChange={(e) => {
                          const file = e.currentTarget.files?.[0];
                          e.currentTarget.value = "";
                          if (file) void handleImportThemeFile(file);
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <For each={app.state.themes}>
                    {(theme) => {
                      const isSelected = () => app.activeTheme().id === theme.id;
                      return (
                        <div
                          class={[
                            "flex items-center justify-between gap-2 border px-3 py-2 text-xs rounded-control transition-colors",
                            isSelected()
                              ? "border-primary bg-surface-light text-main font-medium"
                              : "border-line bg-canvas text-secondary hover:text-main",
                          ]}
                        >
                          <button
                            type="button"
                            disabled={busy()}
                            onClick={() => void selectTheme(theme.id)}
                            class="flex items-center gap-2.5 min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer text-inherit"
                          >
                            <span
                              class="inline-flex w-4 h-4 shrink-0 border border-line rounded-sm-bb overflow-hidden"
                              style={{ "background-color": theme.variables.background }}
                            >
                              <span
                                class="w-1/2 h-full"
                                style={{ "background-color": theme.variables.primaryColor }}
                              />
                            </span>
                            <span class="truncate">{theme.name}</span>
                            <span class="text-[10px] text-tertiary capitalize shrink-0">
                              {theme.mode}
                            </span>
                          </button>

                          <div class="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={busy()}
                              title="Clone into a custom theme"
                              class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line bg-surface hover:border-primary text-secondary hover:text-main"
                              onClick={() => openCreateTheme(theme)}
                            >
                              Clone
                            </button>
                            <Show when={!theme.isBuiltin}>
                              <button
                                type="button"
                                disabled={busy()}
                                title="Edit custom theme"
                                class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line bg-surface hover:border-primary text-secondary hover:text-main"
                                onClick={() => openEditTheme(theme)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={busy()}
                                title="Export theme JSON"
                                class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line bg-surface hover:border-primary text-secondary hover:text-main"
                                onClick={() => exportThemeJson(theme)}
                              >
                                JSON
                              </button>
                              <button
                                type="button"
                                disabled={busy()}
                                title="Delete custom theme"
                                class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line bg-surface hover:border-danger text-danger"
                                onClick={() => void handleDeleteTheme(theme)}
                              >
                                ×
                              </button>
                            </Show>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </div>

              {/* Border Radius */}
              <div class="flex flex-col gap-2.5 border-t border-line pt-4">
                <div class="flex items-center justify-between">
                  <label for="settings-radius-slider" class="text-xs font-medium text-secondary">
                    Corner radius
                  </label>
                  <span class="font-mono-bb text-xs text-primary tabular-nums">
                    {displayedRadius()}px
                  </span>
                </div>
                <input
                  id="settings-radius-slider"
                  type="range"
                  min="0"
                  max="24"
                  step="1"
                  class="bb-range"
                  disabled={busy()}
                  value={displayedRadius()}
                  onInput={(e) => previewRadius(Number(e.currentTarget.value))}
                  onChange={(e) => void commitRadius(Number(e.currentTarget.value))}
                />
                <div class="grid grid-cols-5 gap-1.5">
                  <For each={BORDER_RADIUS_PRESETS}>
                    {(preset) => (
                      <button
                        type="button"
                        disabled={busy()}
                        onClick={() => {
                          previewRadius(preset.value);
                          void commitRadius(preset.value);
                        }}
                        class={[
                          "border px-2 py-1.5 text-xs rounded-control transition-colors",
                          displayedRadius() === preset.value
                            ? "border-primary bg-surface-light text-primary font-medium"
                            : "border-line bg-canvas text-secondary hover:text-main",
                        ]}
                      >
                        {preset.label}
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <AppearanceExtrasSection />
            </div>
          </Match>

          {/* Layout & Grid Tab */}
          <Match when={tab() === "layout"}>
            <div class="flex flex-col gap-5">
              <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-medium text-secondary">Desktop grid columns</span>
                  <span class="font-mono-bb text-xs text-primary">
                    {app.state.settings.gridColumns} columns
                  </span>
                </div>
                <div class="grid grid-cols-7 gap-1.5">
                  <For each={GRID_COLUMN_OPTIONS}>
                    {(cols) => (
                      <button
                        type="button"
                        disabled={busy()}
                        onClick={() => void savePatch({ gridColumns: cols })}
                        class={[
                          "border py-1.5 font-mono-bb text-xs rounded-control transition-colors",
                          app.state.settings.gridColumns === cols
                            ? "border-primary bg-surface-light text-primary font-semibold"
                            : "border-line bg-canvas text-secondary hover:text-main",
                        ]}
                      >
                        {cols}
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <label class="flex items-start gap-3 border border-line bg-canvas p-3.5 rounded-control cursor-pointer">
                <input
                  type="checkbox"
                  class="mt-0.5"
                  disabled={busy()}
                  checked={app.state.settings.subgridPositioning}
                  onChange={(e) => void savePatch({ subgridPositioning: e.currentTarget.checked })}
                />
                <span>
                  <span class="block text-xs font-medium text-main">Subgrid positioning</span>
                  <span class="block text-xs text-secondary mt-0.5">
                    Allow widgets to be placed and resized in half-cell increments (0.5 steps) for finer alignment.
                  </span>
                </span>
              </label>

              <div class="border-t border-line pt-4 flex flex-col gap-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <span class="text-xs font-medium text-secondary block">
                      Mobile widget order ({board.state.instances.length})
                    </span>
                    <span class="text-[11px] text-tertiary">
                      Controls vertical stacking order on narrow screens. You can also toggle Mobile view while editing the layout.
                    </span>
                  </div>
                  <Show when={board.state.instances.length > 1}>
                    <button
                      type="button"
                      disabled={busy() || board.state.saving}
                      class="bb-btn py-1 px-2.5 text-[11px] shrink-0"
                      onClick={() => void board.syncMobileOrderFromDesktop()}
                    >
                      Match desktop order
                    </button>
                  </Show>
                </div>

                <div class="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
                  <For
                    each={sortForMobile(board.state.instances)}
                    fallback={<p class="text-xs text-tertiary">No widgets on board.</p>}
                  >
                    {(inst, idx) => {
                      const label = () =>
                        inst.titleOverride ||
                        board.getRegistryEntry(inst.widgetId)?.manifest.name ||
                        inst.widgetId;
                      return (
                        <div class="flex items-center justify-between gap-2 border border-line bg-canvas px-3 py-1.5 rounded-control">
                          <div class="flex items-center gap-2 min-w-0">
                            <span class="font-mono-bb text-[11px] text-primary shrink-0 w-5">
                              #{idx() + 1}
                            </span>
                            <span class="text-xs text-main truncate">{label()}</span>
                            <Show when={inst.adminOnly}>
                              <span class="text-[10px] text-tertiary shrink-0">(Admin)</span>
                            </Show>
                          </div>
                          <div class="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx() === 0 || board.state.saving}
                              class="bb-btn py-0.5 px-1.5 text-[11px]"
                              title="Move earlier on mobile"
                              onClick={() => void board.moveMobileOrder(inst.id, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              disabled={
                                idx() === board.state.instances.length - 1 || board.state.saving
                              }
                              class="bb-btn py-0.5 px-1.5 text-[11px]"
                              title="Move later on mobile"
                              onClick={() => void board.moveMobileOrder(inst.id, 1)}
                            >
                              ↓
                            </button>
                          </div>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </div>

              {/* Saved Custom Layout Presets */}
              <div class="border-t border-line pt-4 flex flex-col gap-3">
                <div>
                  <span class="text-xs font-medium text-secondary block">
                    Saved layout presets ({customPresets().length})
                  </span>
                  <span class="text-[11px] text-tertiary">
                    Snapshots all widgets, positions, sizes, mobile order, grid settings, and widget options (secrets stay encrypted; notes, todos, and sketches are excluded).
                  </span>
                </div>

                <form onSubmit={(e) => void handleSaveCurrentPreset(e)} class="flex gap-2">
                  <input
                    type="text"
                    class="bb-input flex-1"
                    placeholder="New preset name (e.g. Workday, Homelab)..."
                    maxlength={60}
                    value={newPresetName()}
                    onInput={(e) => setNewPresetName(e.currentTarget.value)}
                  />
                  <button
                    type="submit"
                    disabled={busy() || !newPresetName().trim()}
                    class="bb-btn-primary shrink-0"
                  >
                    Save current layout
                  </button>
                </form>

                <Show when={customPresets().length > 0}>
                  <div class="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
                    <For each={customPresets()}>
                      {(preset) => (
                        <div class="flex flex-wrap items-center justify-between gap-2 border border-line bg-canvas px-3 py-2 rounded-control">
                          <div class="min-w-0 flex-1">
                            <div class="text-xs font-semibold text-main truncate">
                              {preset.name}
                            </div>
                            <div class="text-[11px] text-tertiary font-mono-bb">
                              {preset.widgetCount} widget{preset.widgetCount === 1 ? "" : "s"} ·{" "}
                              {preset.gridColumns} cols
                              {preset.subgridPositioning ? " · subgrid" : ""}
                            </div>
                          </div>

                          <Show
                            when={confirmCustomPresetId() === preset.id}
                            fallback={
                              <div class="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy()}
                                  class="bb-btn py-1 px-2 text-[11px]"
                                  onClick={() => setConfirmCustomPresetId(preset.id)}
                                >
                                  Apply
                                </button>
                                <button
                                  type="button"
                                  disabled={busy()}
                                  class="bb-btn py-1 px-2 text-[11px]"
                                  title="Overwrite this preset with the current layout"
                                  onClick={() => void handleOverwriteCustomPreset(preset)}
                                >
                                  Update
                                </button>
                                <button
                                  type="button"
                                  disabled={busy()}
                                  class="bb-btn-ghost py-1 px-2 text-[11px] text-danger"
                                  onClick={() => void handleDeleteCustomPreset(preset)}
                                >
                                  Delete
                                </button>
                              </div>
                            }
                          >
                            <div class="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busy()}
                                class="bb-btn-danger py-1 px-2.5 text-[11px]"
                                onClick={() => void handleApplyCustomPreset(preset)}
                              >
                                Confirm apply
                              </button>
                              <button
                                type="button"
                                class="bb-btn-ghost py-1 px-2 text-[11px]"
                                onClick={() => setConfirmCustomPresetId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </Show>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              <div class="border-t border-line pt-4 flex flex-col gap-2.5">
                <span class="text-xs font-medium text-secondary">
                  Starter presets (replaces current widgets)
                </span>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <For each={PRESET_OPTIONS}>
                    {(preset) => (
                      <div class="border border-line bg-canvas p-3 rounded-control flex flex-col justify-between gap-2.5">
                        <div>
                          <div class="flex items-center justify-between gap-2">
                            <span class="text-xs font-semibold text-main">{preset.title}</span>
                            <Show when={board.state.layoutPreset === preset.id}>
                              <span class="text-[11px] text-primary font-medium">Active</span>
                            </Show>
                          </div>
                          <p class="text-[11px] text-secondary mt-1">{preset.desc}</p>
                        </div>

                        <Show
                          when={confirmPreset() === preset.id}
                          fallback={
                            <button
                              type="button"
                              disabled={busy()}
                              class="bb-btn py-1 text-xs"
                              onClick={() => setConfirmPreset(preset.id)}
                            >
                              Apply
                            </button>
                          }
                        >
                          <div class="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy()}
                              class="bb-btn-danger py-1 px-2 text-xs flex-1"
                              onClick={() => void handleApplyPreset(preset.id)}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              class="bb-btn-ghost py-1 px-2 text-xs"
                              onClick={() => setConfirmPreset(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Match>

          {/* Bookmarks Tab */}
          <Match when={tab() === "bookmarks"}>
            <div class="flex flex-col gap-5">
              {/* Default Sort Mode */}
              <div class="flex flex-col gap-2">
                <span class="text-xs font-medium text-secondary">Bookmark sorting</span>
                <div class="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "manual", label: "Manual (drag and drop)" },
                      { id: "alphabetical", label: "Alphabetical (A-Z)" },
                    ] as Array<{ id: BookmarkSortMode; label: string }>
                  ).map((mode) => (
                    <button
                      type="button"
                      disabled={busy()}
                      onClick={() => void savePatch({ bookmarkSortMode: mode.id })}
                      class={[
                        "border px-3 py-2 text-xs rounded-control transition-colors",
                        app.state.settings.bookmarkSortMode === mode.id
                          ? "border-primary bg-surface-light text-primary font-medium"
                          : "border-line bg-canvas text-secondary hover:text-main",
                      ]}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Browser HTML Import & Export */}
              <div class="border-t border-line pt-4 flex flex-col gap-2.5">
                <span class="text-xs font-medium text-secondary">
                  Browser HTML import &amp; export (Netscape Bookmark format)
                </span>
                <div class="flex flex-wrap items-center gap-2">
                  <label class="bb-btn-primary cursor-pointer">
                    Import HTML file
                    <input
                      type="file"
                      accept=".html,.htm,text/html"
                      class="sr-only"
                      disabled={busy()}
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0];
                        void handleImportHtml(file);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>
                  <a href="/api/bookmarks/export" download="blomboard-bookmarks.html" class="bb-btn">
                    Export HTML file
                  </a>
                </div>
              </div>

              {/* Category Manager */}
              <div class="border-t border-line pt-4 flex flex-col gap-3">
                <span class="text-xs font-medium text-secondary">
                  Categories ({startpage.state.categories.length})
                </span>
                <form onSubmit={(e) => void handleCreateCategory(e)} class="flex gap-2">
                  <input
                    type="text"
                    class="bb-input flex-1"
                    placeholder="New category name..."
                    maxlength={60}
                    value={newCategoryName()}
                    onInput={(e) => setNewCategoryName(e.currentTarget.value)}
                  />
                  <button
                    type="submit"
                    disabled={busy() || !newCategoryName().trim()}
                    class="bb-btn-primary"
                  >
                    Add
                  </button>
                </form>

                <div class="flex flex-col gap-1.5">
                  <For
                    each={startpage.state.categories}
                    fallback={<p class="text-xs text-tertiary">No categories yet.</p>}
                  >
                    {(cat) => (
                      <div class="flex items-center justify-between gap-2 border border-line bg-canvas px-3 py-2 rounded-control">
                        <Show
                          when={renamingCatId() === cat.id}
                          fallback={
                            <span class="text-xs font-medium text-main truncate">
                              {cat.name}
                              <Show when={cat.isHidden}>
                                <span class="ml-2 text-[11px] text-tertiary font-normal">Hidden</span>
                              </Show>
                            </span>
                          }
                        >
                          <div class="flex items-center gap-1.5 flex-1">
                            <input
                              type="text"
                              class="bb-input py-1 text-xs flex-1"
                              maxlength={60}
                              value={renameCatDraft()}
                              onInput={(e) => setRenameCatDraft(e.currentTarget.value)}
                            />
                            <button
                              type="button"
                              class="bb-btn-primary py-1 px-2 text-xs"
                              onClick={() => void handleRenameCategory(cat.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              class="bb-btn-ghost py-1 px-2 text-xs"
                              onClick={() => setRenamingCatId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </Show>

                        <Show when={renamingCatId() !== cat.id}>
                          <div class="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              class="bb-btn py-1 px-2 text-[11px]"
                              onClick={() =>
                                void startpage.updateCategory(cat.id, { isHidden: !cat.isHidden })
                              }
                            >
                              {cat.isHidden ? "Show" : "Hide"}
                            </button>
                            <button
                              type="button"
                              class="bb-btn py-1 px-2 text-[11px]"
                              onClick={() => {
                                setRenamingCatId(cat.id);
                                setRenameCatDraft(cat.name);
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              class="bb-btn-ghost py-1 px-2 text-[11px] text-danger"
                              onClick={() => void startpage.deleteCategory(cat.id)}
                            >
                              Delete
                            </button>
                          </div>
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Match>

          {/* Search & Currency Tab */}
          <Match when={tab() === "search"}>
            <div class="flex flex-col gap-6">
              {/* Search Engines & Bangs */}
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="flex flex-col gap-2 max-h-84 overflow-y-auto pr-1">
                  <span class="text-xs font-medium text-secondary">
                    Search engines &amp; !bangs ({startpage.state.searchEngines.length})
                  </span>
                  <div class="flex flex-col gap-1.5">
                    <For each={startpage.state.searchEngines}>
                      {(eng, idx) => (
                        <div class="border border-line bg-canvas p-2.5 rounded-control flex flex-col gap-2">
                          <div class="flex items-center justify-between gap-2">
                            <div class="min-w-0">
                              <div class="flex items-center gap-2">
                                <span class="text-xs font-semibold text-main truncate">
                                  {eng.name}
                                </span>
                                <Show when={eng.bang}>
                                  <span class="font-mono-bb text-[11px] text-primary">
                                    !{eng.bang}
                                  </span>
                                </Show>
                                <Show when={eng.isDefault}>
                                  <span class="bb-ui-badge bb-ui-tone--primary">Default</span>
                                </Show>
                              </div>
                              <div class="font-mono-bb text-[10px] text-tertiary truncate mt-0.5">
                                {eng.urlTemplate}
                              </div>
                            </div>
                          </div>

                          <div class="flex items-center justify-between gap-1 pt-1.5 border-t border-line">
                            <div class="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx() === 0}
                                class="bb-btn py-0.5 px-1.5 text-[11px]"
                                title="Move up"
                                onClick={() => void moveEngine(eng.id, -1)}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx() === startpage.state.searchEngines.length - 1}
                                class="bb-btn py-0.5 px-1.5 text-[11px]"
                                title="Move down"
                                onClick={() => void moveEngine(eng.id, 1)}
                              >
                                ↓
                              </button>
                              <Show when={!eng.isDefault}>
                                <button
                                  type="button"
                                  class="bb-btn py-0.5 px-2 text-[11px]"
                                  onClick={() =>
                                    void startpage.updateSearchEngine(eng.id, { isDefault: true })
                                  }
                                >
                                  Set default
                                </button>
                              </Show>
                            </div>
                            <div class="flex items-center gap-1">
                              <button
                                type="button"
                                class="bb-btn py-0.5 px-2 text-[11px]"
                                onClick={() => startEditEngine(eng)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                class="bb-btn-ghost py-0.5 px-2 text-[11px] text-danger"
                                onClick={() => void startpage.deleteSearchEngine(eng.id)}
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </div>

                {/* Add/Edit Engine Form */}
                <form
                  onSubmit={(e) => void handleSaveEngine(e)}
                  class="border border-line bg-canvas p-3.5 rounded-control flex flex-col gap-3 self-start"
                >
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-semibold text-main">
                      {editingEngineId() ? "Edit search engine" : "Add search engine"}
                    </span>
                    <Show when={editingEngineId()}>
                      <button
                        type="button"
                        class="text-xs text-secondary hover:text-main"
                        onClick={resetEngineForm}
                      >
                        Cancel
                      </button>
                    </Show>
                  </div>

                  <div class="flex flex-col gap-1">
                    <label for="se-name" class="text-xs text-secondary">
                      Name
                    </label>
                    <input
                      id="se-name"
                      type="text"
                      required
                      maxlength={60}
                      class="bb-input"
                      placeholder="e.g. Blombooru"
                      value={engineName()}
                      onInput={(e) => setEngineName(e.currentTarget.value)}
                    />
                  </div>

                  <div class="flex flex-col gap-1">
                    <label for="se-url" class="text-xs text-secondary">
                      URL template (use %s for query)
                    </label>
                    <input
                      id="se-url"
                      type="url"
                      required
                      class="bb-input font-mono-bb text-xs"
                      placeholder="https://example.com/search?q=%s"
                      value={engineUrl()}
                      onInput={(e) => setEngineUrl(e.currentTarget.value)}
                    />
                  </div>

                  <div class="flex flex-col gap-1">
                    <label for="se-bang" class="text-xs text-secondary">
                      Bang prefix (optional, e.g. bb)
                    </label>
                    <input
                      id="se-bang"
                      type="text"
                      maxlength={16}
                      class="bb-input font-mono-bb text-xs"
                      placeholder="bb"
                      value={engineBang()}
                      onInput={(e) => setEngineBang(e.currentTarget.value)}
                    />
                  </div>

                  <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
                    <input
                      type="checkbox"
                      checked={engineDefault()}
                      onChange={(e) => setEngineDefault(e.currentTarget.checked)}
                    />
                    <span>Default search engine</span>
                  </label>

                  <button type="submit" disabled={busy()} class="bb-btn-primary">
                    {editingEngineId() ? "Update engine" : "Add engine"}
                  </button>
                </form>
              </div>

              {/* Search Autocomplete Provider */}
              <div class="border-t border-line pt-4 flex flex-col gap-3">
                <div>
                  <span class="text-xs font-semibold text-main block">Search autocomplete</span>
                  <span class="text-xs text-secondary">
                    Show live search suggestions in the Omnibox via the backend proxy (keeps API keys private).
                  </span>
                </div>

                <Show when={acCfg()}>
                  {(cfg) => (
                    <form
                      onSubmit={(e) => void handleSaveAutocompleteConfig(e)}
                      class="border border-line bg-canvas p-3.5 rounded-control flex flex-col gap-3"
                    >
                      <label class="flex items-center gap-2 text-xs text-main cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfg().enabled}
                          onChange={(e) =>
                            setAcCfg({ ...cfg(), enabled: e.currentTarget.checked })
                          }
                        />
                        <span>Enable search autocomplete</span>
                      </label>

                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div class="flex flex-col gap-1">
                          <label for="ac-provider" class="text-xs text-secondary">
                            Autocomplete provider
                          </label>
                          <CustomSelect
                            id="ac-provider"
                            value={cfg().provider}
                            options={[
                              { value: "duckduckgo", label: "DuckDuckGo (Free, keyless)" },
                              { value: "google", label: "Google (Free, keyless)" },
                              { value: "wikipedia", label: "Wikipedia (Free, keyless)" },
                              { value: "brave", label: "Brave Search (API key required)" },
                              { value: "custom", label: "Custom API endpoint" },
                            ]}
                            onChange={(val) =>
                              setAcCfg({
                                ...cfg(),
                                provider: val as AutocompleteProvider,
                              })
                            }
                          />
                        </div>

                        <div class="flex flex-col gap-1">
                          <label for="ac-max" class="text-xs text-secondary">
                            Max suggestions
                          </label>
                          <input
                            id="ac-max"
                            type="number"
                            min={1}
                            max={10}
                            class="bb-input"
                            value={cfg().maxSuggestions}
                            onInput={(e) => {
                              const n = Number(e.currentTarget.value);
                              if (Number.isFinite(n)) setAcCfg({ ...cfg(), maxSuggestions: n });
                            }}
                          />
                        </div>
                      </div>

                      <Show when={cfg().provider === "brave"}>
                        <div class="flex flex-col gap-1 pt-2 border-t border-line">
                          <label for="ac-brave-key" class="text-xs text-secondary">
                            Brave Search API key (X-Subscription-Token, encrypted at rest)
                          </label>
                          <input
                            id="ac-brave-key"
                            type="password"
                            autocomplete="new-password"
                            class="bb-input font-mono-bb text-xs"
                            placeholder={
                              cfg().hasApiKey
                                ? "•••••••• (leave blank to keep existing)"
                                : "BSA..."
                            }
                            disabled={acClearKey()}
                            value={acApiKeyDraft()}
                            onInput={(e) => setAcApiKeyDraft(e.currentTarget.value)}
                          />
                          <Show when={cfg().hasApiKey}>
                            <label class="flex items-center gap-2 text-xs text-secondary mt-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={acClearKey()}
                                onChange={(e) => setAcClearKey(e.currentTarget.checked)}
                              />
                              <span>Remove saved API key</span>
                            </label>
                          </Show>
                        </div>
                      </Show>

                      <Show when={cfg().provider === "custom"}>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line">
                          <div class="flex flex-col gap-1 sm:col-span-2">
                            <label for="ac-custom-url" class="text-xs text-secondary">
                              Custom endpoint URL (use %s for query)
                            </label>
                            <input
                              id="ac-custom-url"
                              type="url"
                              required
                              class="bb-input font-mono-bb text-xs"
                              placeholder="https://searx.example.com/autocompleter?q=%s"
                              value={cfg().customUrl}
                              onInput={(e) =>
                                setAcCfg({ ...cfg(), customUrl: e.currentTarget.value })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1">
                            <label for="ac-format" class="text-xs text-secondary">
                              Response format
                            </label>
                            <CustomSelect
                              id="ac-format"
                              value={cfg().responseFormat}
                              options={[
                                { value: "auto", label: "Auto-detect JSON" },
                                { value: "opensearch", label: "OpenSearch Suggest" },
                                { value: "json-path", label: "Custom JSON path" },
                              ]}
                              onChange={(val) =>
                                setAcCfg({
                                  ...cfg(),
                                  responseFormat: val as AutocompleteResponseFormat,
                                })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1">
                            <label for="ac-auth-type" class="text-xs text-secondary">
                              Authentication
                            </label>
                            <CustomSelect
                              id="ac-auth-type"
                              value={cfg().authType}
                              options={[
                                { value: "none", label: "None" },
                                { value: "bearer", label: "Bearer token" },
                                { value: "header", label: "Custom header" },
                                { value: "query", label: "Query parameter" },
                              ]}
                              onChange={(val) =>
                                setAcCfg({
                                  ...cfg(),
                                  authType: val as AutocompleteAuthType,
                                })
                              }
                            />
                          </div>

                          <Show when={cfg().responseFormat === "json-path"}>
                            <div class="flex flex-col gap-1">
                              <label for="ac-results-path" class="text-xs text-secondary">
                                Results array path
                              </label>
                              <input
                                id="ac-results-path"
                                type="text"
                                class="bb-input font-mono-bb text-xs"
                                placeholder="e.g. results or data.suggestions"
                                value={cfg().resultsPath}
                                onInput={(e) =>
                                  setAcCfg({ ...cfg(), resultsPath: e.currentTarget.value })
                                }
                              />
                            </div>

                            <div class="flex flex-col gap-1">
                              <label for="ac-item-field" class="text-xs text-secondary">
                                Item text field (optional)
                              </label>
                              <input
                                id="ac-item-field"
                                type="text"
                                class="bb-input font-mono-bb text-xs"
                                placeholder="Leave blank for string arrays, e.g. query"
                                value={cfg().itemField}
                                onInput={(e) =>
                                  setAcCfg({ ...cfg(), itemField: e.currentTarget.value })
                                }
                              />
                            </div>
                          </Show>

                          <Show when={cfg().authType === "header"}>
                            <div class="flex flex-col gap-1 sm:col-span-2">
                              <label for="ac-key-header" class="text-xs text-secondary">
                                Header name
                              </label>
                              <input
                                id="ac-key-header"
                                type="text"
                                class="bb-input font-mono-bb text-xs"
                                placeholder="e.g. X-API-Key"
                                value={cfg().apiKeyHeader}
                                onInput={(e) =>
                                  setAcCfg({ ...cfg(), apiKeyHeader: e.currentTarget.value })
                                }
                              />
                            </div>
                          </Show>

                          <Show when={cfg().authType === "query"}>
                            <div class="flex flex-col gap-1 sm:col-span-2">
                              <label for="ac-key-query" class="text-xs text-secondary">
                                Query parameter name
                              </label>
                              <input
                                id="ac-key-query"
                                type="text"
                                class="bb-input font-mono-bb text-xs"
                                placeholder="e.g. api_key"
                                value={cfg().apiKeyQueryParam}
                                onInput={(e) =>
                                  setAcCfg({ ...cfg(), apiKeyQueryParam: e.currentTarget.value })
                                }
                              />
                            </div>
                          </Show>

                          <Show when={cfg().authType !== "none"}>
                            <div class="flex flex-col gap-1 sm:col-span-2">
                              <label for="ac-custom-secret" class="text-xs text-secondary">
                                API key / token (encrypted at rest)
                              </label>
                              <input
                                id="ac-custom-secret"
                                type="password"
                                autocomplete="new-password"
                                class="bb-input font-mono-bb text-xs"
                                placeholder={
                                  cfg().hasApiKey
                                    ? "•••••••• (leave blank to keep existing)"
                                    : "API key or token"
                                }
                                disabled={acClearKey()}
                                value={acApiKeyDraft()}
                                onInput={(e) => setAcApiKeyDraft(e.currentTarget.value)}
                              />
                              <Show when={cfg().hasApiKey}>
                                <label class="flex items-center gap-2 text-xs text-secondary mt-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={acClearKey()}
                                    onChange={(e) => setAcClearKey(e.currentTarget.checked)}
                                  />
                                  <span>Remove saved API key</span>
                                </label>
                              </Show>
                            </div>
                          </Show>
                        </div>
                      </Show>

                      <div class="flex justify-end">
                        <button type="submit" disabled={busy()} class="bb-btn-primary">
                          Save autocomplete settings
                        </button>
                      </div>
                    </form>
                  )}
                </Show>
              </div>

              {/* Currency Converter Provider */}
              <div class="border-t border-line pt-4 flex flex-col gap-3">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <span class="text-xs font-semibold text-main block">Currency converter</span>
                    <span class="text-xs text-secondary">
                      Used by the Omnibox for queries like "100 usd to eur" or "€50 in sek".
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy()}
                    class="bb-btn py-1.5 px-3 text-xs shrink-0"
                    onClick={() => void handleRefreshCurrency()}
                  >
                    Refresh rates
                  </button>
                </div>

                <Show when={currencyCfg()}>
                  {(cfg) => (
                    <form
                      onSubmit={(e) => void handleSaveCurrencyConfig(e)}
                      class="border border-line bg-canvas p-3.5 rounded-control flex flex-col gap-3"
                    >
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div class="flex flex-col gap-1">
                          <label for="cur-mode" class="text-xs text-secondary">
                            Provider
                          </label>
                          <CustomSelect
                            id="cur-mode"
                            value={cfg().mode}
                            options={[
                              { value: "frankfurter", label: "Frankfurter / ECB (Free, keyless)" },
                              { value: "custom", label: "Custom JSON API endpoint" },
                            ]}
                            onChange={(val) =>
                              setCurrencyCfg({
                                ...cfg(),
                                mode: val as "frankfurter" | "custom",
                              })
                            }
                          />
                        </div>

                        <div class="flex flex-col gap-1">
                          <label for="cur-ttl" class="text-xs text-secondary">
                            Cache TTL (hours)
                          </label>
                          <input
                            id="cur-ttl"
                            type="number"
                            min={1}
                            max={168}
                            class="bb-input"
                            value={cfg().ttlHours}
                            onInput={(e) => {
                              const n = Number(e.currentTarget.value);
                              if (Number.isFinite(n)) setCurrencyCfg({ ...cfg(), ttlHours: n });
                            }}
                          />
                        </div>
                      </div>

                      <Show when={cfg().mode === "custom"}>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line">
                          <div class="flex flex-col gap-1 sm:col-span-2">
                            <label for="cur-url" class="text-xs text-secondary">
                              Custom endpoint URL
                            </label>
                            <input
                              id="cur-url"
                              type="url"
                              required
                              class="bb-input font-mono-bb text-xs"
                              placeholder="https://api.example.com/v1/latest"
                              value={cfg().customUrl}
                              onInput={(e) =>
                                setCurrencyCfg({ ...cfg(), customUrl: e.currentTarget.value })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1">
                            <label for="cur-base-field" class="text-xs text-secondary">
                              Base currency field path
                            </label>
                            <input
                              id="cur-base-field"
                              type="text"
                              class="bb-input font-mono-bb text-xs"
                              placeholder="base"
                              value={cfg().baseField}
                              onInput={(e) =>
                                setCurrencyCfg({ ...cfg(), baseField: e.currentTarget.value })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1">
                            <label for="cur-rates-path" class="text-xs text-secondary">
                              Rates object path
                            </label>
                            <input
                              id="cur-rates-path"
                              type="text"
                              class="bb-input font-mono-bb text-xs"
                              placeholder="rates"
                              value={cfg().ratesPath}
                              onInput={(e) =>
                                setCurrencyCfg({ ...cfg(), ratesPath: e.currentTarget.value })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1">
                            <label for="cur-key-header" class="text-xs text-secondary">
                              API key header (optional)
                            </label>
                            <input
                              id="cur-key-header"
                              type="text"
                              class="bb-input font-mono-bb text-xs"
                              placeholder="e.g. X-API-Key"
                              value={cfg().apiKeyHeader}
                              onInput={(e) =>
                                setCurrencyCfg({ ...cfg(), apiKeyHeader: e.currentTarget.value })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1">
                            <label for="cur-key-query" class="text-xs text-secondary">
                              API key query param (optional)
                            </label>
                            <input
                              id="cur-key-query"
                              type="text"
                              class="bb-input font-mono-bb text-xs"
                              placeholder="e.g. access_key"
                              value={cfg().apiKeyQueryParam}
                              onInput={(e) =>
                                setCurrencyCfg({
                                  ...cfg(),
                                  apiKeyQueryParam: e.currentTarget.value,
                                })
                              }
                            />
                          </div>

                          <div class="flex flex-col gap-1 sm:col-span-2">
                            <label for="cur-secret" class="text-xs text-secondary">
                              API key (encrypted at rest)
                            </label>
                            <input
                              id="cur-secret"
                              type="password"
                              autocomplete="new-password"
                              class="bb-input font-mono-bb text-xs"
                              placeholder={
                                cfg().hasApiKey
                                  ? "•••••••• (leave blank to keep existing)"
                                  : "Optional API key"
                              }
                              disabled={currencyClearKey()}
                              value={currencyApiKeyDraft()}
                              onInput={(e) => setCurrencyApiKeyDraft(e.currentTarget.value)}
                            />
                            <Show when={cfg().hasApiKey}>
                              <label class="flex items-center gap-2 text-xs text-secondary mt-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={currencyClearKey()}
                                  onChange={(e) => setCurrencyClearKey(e.currentTarget.checked)}
                                />
                                <span>Remove saved API key</span>
                              </label>
                            </Show>
                          </div>
                        </div>
                      </Show>

                      <div class="flex justify-end">
                        <button type="submit" disabled={busy()} class="bb-btn-primary">
                          Save currency settings
                        </button>
                      </div>
                    </form>
                  )}
                </Show>
              </div>
            </div>
          </Match>

          {/* Security & Account Tab */}
          <Match when={tab() === "account"}>
            <div class="flex flex-col gap-5">
              <form onSubmit={(e) => void handleSaveTitle(e)} class="flex flex-col gap-2">
                <label for="settings-site-title" class="text-xs font-medium text-secondary">
                  Board title (browser tab)
                </label>
                <div class="flex gap-2">
                  <input
                    id="settings-site-title"
                    type="text"
                    required
                    maxlength={60}
                    class="bb-input flex-1"
                    value={titleDraft()}
                    onInput={(e) => setTitleDraft(e.currentTarget.value)}
                  />
                  <button
                    type="submit"
                    disabled={busy() || titleDraft().trim() === app.state.settings.siteTitle}
                    class="bb-btn-primary"
                  >
                    Save
                  </button>
                </div>
              </form>

              <label class="flex items-start gap-3 border border-line bg-canvas p-3.5 rounded-control cursor-pointer">
                <input
                  type="checkbox"
                  class="mt-0.5"
                  disabled={busy()}
                  checked={app.state.settings.secureMode}
                  onChange={(e) => void savePatch({ secureMode: e.currentTarget.checked })}
                />
                <span>
                  <span class="block text-xs font-medium text-main">Secure Mode</span>
                  <span class="block text-xs text-secondary mt-0.5">
                    Require admin sign-in before anyone can view the board. Leave off for instant viewing while keeping edits and admin-only widgets protected.
                  </span>
                </span>
              </label>

              <BackupRestoreSection />

              <div class="flex items-center justify-between gap-3 border-t border-line pt-4">
                <div class="text-xs text-secondary">
                  Signed in as <strong class="text-main">{app.state.auth?.username}</strong>
                </div>
                <button
                  type="button"
                  disabled={busy()}
                  class="bb-btn"
                  onClick={() => void handleSignOut()}
                >
                  Sign out
                </button>
              </div>
            </div>
          </Match>

          {/* Keybindings Tab */}
          <Match when={tab() === "keybindings"}>
            <KeybindingsTab />
          </Match>

          {/* Widgets Manager Tab */}
          <Match when={tab() === "widgets"}>
            <WidgetManagerTab />
          </Match>
        </Switch>
      </div>

      <ThemeEditorModal
        open={themeEditorOpen()}
        seed={themeEditorSeed()}
        onClose={() => setThemeEditorOpen(false)}
        onSaved={(theme, themes, activate) => {
          app.setThemes(themes);
          setThemeEditorOpen(false);
          if (activate) {
            void app.updateSettings({ activeThemeId: theme.id });
          }
          setNotice(`Saved custom theme "${theme.name}".`);
        }}
      />
    </Dialog>
  );
};
