import type {
  AuthStatus,
  BatchUpdateLayout,
  Bookmark,
  BookmarkSortMode,
  Category,
  CreateBookmarkRequest,
  CreateCategoryRequest,
  CreateCustomPresetRequest,
  CreateNoCodeWidgetRequest,
  CreateSearchEngineRequest,
  CreateThemeRequest,
  CreateWidgetInstance,
  CurrencyProviderConfig,
  CurrencyRatesPayload,
  CustomPresetSummary,
  ForkWidgetRequest,
  GeneralSettings,
  HealthCheckResult,
  HealthCheckTarget,
  LayoutPreset,
  LoginRequest,
  NoteData,
  OnboardingRequest,
  RssFeedResponse,
  SaveWidgetFilesRequest,
  SearchAutocompleteConfig,
  SearchAutocompleteResponse,
  SearchEngine,
  TestNoCodeEndpointRequest,
  ThemeDefinition,
  ThemeImportRequest,
  UpdateBookmarkRequest,
  UpdateCategoryRequest,
  UpdateCurrencyProviderConfigRequest,
  UpdateCustomPresetRequest,
  UpdateGeneralSettings,
  UpdateNoteRequest,
  UpdateSearchAutocompleteConfigRequest,
  UpdateSearchEngineRequest,
  UpdateThemeRequest,
  UpdateWidgetInstance,
  WeatherPayload,
  WidgetFilesPayload,
  WidgetInstance,
  WidgetPermissionReview,
  WidgetRegistryEntry,
} from "@blomboard/shared";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(res.status, message);
  }

  return data as T;
}

export interface SettingsResponse {
  settings: GeneralSettings;
  themes: ThemeDefinition[];
}

export interface BoardResponse {
  layoutPreset: LayoutPreset;
  instances: WidgetInstance[];
  registry: WidgetRegistryEntry[];
}

export interface BookmarksResponse {
  bookmarks: Bookmark[];
  categories: Category[];
  sortMode: BookmarkSortMode;
}

export interface CurrencyConfigResponse {
  config: CurrencyProviderConfig & { hasApiKey: boolean };
}

export interface AutocompleteConfigResponse {
  config: SearchAutocompleteConfig & { hasApiKey: boolean };
}

export const api = {
  getAuthStatus(): Promise<AuthStatus> {
    return apiFetch<AuthStatus>("/api/auth/status");
  },

  completeOnboarding(payload: OnboardingRequest): Promise<AuthStatus> {
    return apiFetch<AuthStatus>("/api/auth/onboarding", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  login(payload: LoginRequest): Promise<AuthStatus> {
    return apiFetch<AuthStatus>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  logout(): Promise<AuthStatus> {
    return apiFetch<AuthStatus>("/api/auth/logout", {
      method: "POST",
    });
  },

  getSettings(): Promise<SettingsResponse> {
    return apiFetch<SettingsResponse>("/api/settings");
  },

  updateSettings(patch: UpdateGeneralSettings): Promise<SettingsResponse> {
    return apiFetch<SettingsResponse>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  // Custom Themes (Phase 6)
  listThemes(): Promise<{ themes: ThemeDefinition[] }> {
    return apiFetch<{ themes: ThemeDefinition[] }>("/api/themes");
  },

  createTheme(
    payload: CreateThemeRequest,
  ): Promise<{ theme: ThemeDefinition; themes: ThemeDefinition[] }> {
    return apiFetch("/api/themes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateTheme(
    id: string,
    patch: UpdateThemeRequest,
  ): Promise<{ theme: ThemeDefinition; themes: ThemeDefinition[] }> {
    return apiFetch(`/api/themes/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  deleteTheme(
    id: string,
  ): Promise<{ deleted: true; id: string; themes: ThemeDefinition[]; settings: GeneralSettings }> {
    return apiFetch(`/api/themes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  importTheme(
    payload: ThemeImportRequest,
  ): Promise<{ theme: ThemeDefinition; themes: ThemeDefinition[] }> {
    return apiFetch("/api/themes/import", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // Wallpapers & Backup / Restore (Phase 6)
  uploadWallpaper(
    file: File,
  ): Promise<{ wallpaperPath: string; filename: string; bytes: number }> {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch("/api/system/wallpaper", {
      method: "POST",
      body: fd,
    });
  },

  cleanupOrphanWallpapers(): Promise<{ deleted: number }> {
    return apiFetch("/api/system/wallpaper/cleanup", {
      method: "POST",
    });
  },

  restoreBackup(file: File): Promise<{
    restored: true;
    summary: { schemaVersion: number; uploadsRestored: number; widgetFilesRestored: number };
    settings: GeneralSettings;
    themes: ThemeDefinition[];
  }> {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch("/api/system/restore", {
      method: "POST",
      body: fd,
    });
  },

  // Board & Widget Instances
  getBoard(): Promise<BoardResponse> {
    return apiFetch<BoardResponse>("/api/board");
  },

  createWidgetInstance(
    payload: CreateWidgetInstance,
  ): Promise<{ instance: WidgetInstance; instances: WidgetInstance[] }> {
    return apiFetch<{ instance: WidgetInstance; instances: WidgetInstance[] }>(
      "/api/board/instances",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  updateWidgetInstance(
    id: string,
    patch: UpdateWidgetInstance,
  ): Promise<{ instance: WidgetInstance }> {
    return apiFetch<{ instance: WidgetInstance }>(`/api/board/instances/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  deleteWidgetInstance(id: string): Promise<{ deleted: true; id: string }> {
    return apiFetch<{ deleted: true; id: string }>(
      `/api/board/instances/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  },

  duplicateWidgetInstance(id: string): Promise<{ instance: WidgetInstance }> {
    return apiFetch<{ instance: WidgetInstance }>(
      `/api/board/instances/${encodeURIComponent(id)}/duplicate`,
      { method: "POST" },
    );
  },

  updateBoardLayout(payload: BatchUpdateLayout): Promise<{ instances: WidgetInstance[] }> {
    return apiFetch<{ instances: WidgetInstance[] }>("/api/board/layout", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  applyLayoutPreset(
    preset: LayoutPreset,
  ): Promise<{ layoutPreset: LayoutPreset; instances: WidgetInstance[] }> {
    return apiFetch<{ layoutPreset: LayoutPreset; instances: WidgetInstance[] }>(
      "/api/board/preset",
      {
        method: "POST",
        body: JSON.stringify({ preset }),
      },
    );
  },

  listCustomPresets(): Promise<{ presets: CustomPresetSummary[] }> {
    return apiFetch<{ presets: CustomPresetSummary[] }>("/api/board/presets");
  },

  createCustomPreset(
    payload: CreateCustomPresetRequest,
  ): Promise<{ preset: CustomPresetSummary; presets: CustomPresetSummary[] }> {
    return apiFetch("/api/board/presets", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateCustomPreset(
    id: string,
    patch: UpdateCustomPresetRequest,
  ): Promise<{ preset: CustomPresetSummary; presets: CustomPresetSummary[] }> {
    return apiFetch(`/api/board/presets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  applyCustomPreset(id: string): Promise<{
    preset: CustomPresetSummary;
    instances: WidgetInstance[];
    settings: GeneralSettings;
  }> {
    return apiFetch(`/api/board/presets/${encodeURIComponent(id)}/apply`, {
      method: "POST",
    });
  },

  deleteCustomPreset(
    id: string,
  ): Promise<{ deleted: true; id: string; presets: CustomPresetSummary[] }> {
    return apiFetch(`/api/board/presets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  // Widget KV
  getWidgetKv<T = unknown>(instanceId: string, key: string): Promise<{ key: string; value: T | null }> {
    return apiFetch<{ key: string; value: T | null }>(
      `/api/widgets/instances/${encodeURIComponent(instanceId)}/kv/${encodeURIComponent(key)}`,
    );
  },

  setWidgetKv<T = unknown>(instanceId: string, key: string, value: T): Promise<{ key: string; value: T }> {
    return apiFetch<{ key: string; value: T }>(
      `/api/widgets/instances/${encodeURIComponent(instanceId)}/kv/${encodeURIComponent(key)}`,
      {
        method: "PUT",
        body: JSON.stringify({ value }),
      },
    );
  },

  deleteWidgetKv(instanceId: string, key: string): Promise<{ deleted: true; key: string }> {
    return apiFetch<{ deleted: true; key: string }>(
      `/api/widgets/instances/${encodeURIComponent(instanceId)}/kv/${encodeURIComponent(key)}`,
      { method: "DELETE" },
    );
  },

  // Custom Widget Manager (Phase 5)
  listWidgets(): Promise<{ widgets: WidgetRegistryEntry[] }> {
    return apiFetch<{ widgets: WidgetRegistryEntry[] }>("/api/widgets");
  },

  uploadWidgetZip(
    file: File,
  ): Promise<{ widget: WidgetRegistryEntry; widgets: WidgetRegistryEntry[] }> {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch("/api/widgets/install/zip", {
      method: "POST",
      body: fd,
    });
  },

  previewWidgetUrl(url: string): Promise<{ review: WidgetPermissionReview }> {
    return apiFetch("/api/widgets/install/url/preview", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  },

  confirmWidgetUrl(
    url: string,
  ): Promise<{ widget: WidgetRegistryEntry; widgets: WidgetRegistryEntry[] }> {
    return apiFetch("/api/widgets/install/url/confirm", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  },

  testNoCodeEndpoint(
    payload: TestNoCodeEndpointRequest,
  ): Promise<{ status: number; data: unknown }> {
    return apiFetch("/api/widgets/nocode/test", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  saveNoCodeWidget(
    payload: CreateNoCodeWidgetRequest,
  ): Promise<{ widget: WidgetRegistryEntry; widgets: WidgetRegistryEntry[] }> {
    return apiFetch("/api/widgets/nocode", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  saveEditorWidget(
    payload: SaveWidgetFilesRequest,
  ): Promise<{ widget: WidgetRegistryEntry; widgets: WidgetRegistryEntry[] }> {
    return apiFetch("/api/widgets/editor", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getWidgetFiles(id: string): Promise<WidgetFilesPayload> {
    return apiFetch<WidgetFilesPayload>(`/api/widgets/${encodeURIComponent(id)}/files`);
  },

  forkWidget(
    id: string,
    payload: ForkWidgetRequest,
  ): Promise<{ widget: WidgetRegistryEntry; widgets: WidgetRegistryEntry[] }> {
    return apiFetch(`/api/widgets/${encodeURIComponent(id)}/fork`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  toggleWidgetEnabled(
    id: string,
    enabled: boolean,
  ): Promise<{ widget: WidgetRegistryEntry; widgets: WidgetRegistryEntry[] }> {
    return apiFetch(`/api/widgets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
  },

  uninstallWidget(
    id: string,
  ): Promise<{ deleted: true; id: string; widgets: WidgetRegistryEntry[] }> {
    return apiFetch(`/api/widgets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  uploadWidgetAudio(
    file: File,
  ): Promise<{ audioPath: string; filename: string; bytes: number; mimeType: string }> {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch("/api/widgets/upload-audio", {
      method: "POST",
      body: fd,
    });
  },

  cleanupOrphanAudio(): Promise<{ deleted: number }> {
    return apiFetch("/api/widgets/uploads/cleanup", {
      method: "POST",
    });
  },

  // Bookmarks & Categories
  getBookmarks(): Promise<BookmarksResponse> {
    return apiFetch<BookmarksResponse>("/api/bookmarks");
  },

  createBookmark(payload: CreateBookmarkRequest): Promise<{ bookmark: Bookmark }> {
    return apiFetch<{ bookmark: Bookmark }>("/api/bookmarks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateBookmark(id: string, patch: UpdateBookmarkRequest): Promise<{ bookmark: Bookmark }> {
    return apiFetch<{ bookmark: Bookmark }>(`/api/bookmarks/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  deleteBookmark(id: string): Promise<{ deleted: true; id: string }> {
    return apiFetch<{ deleted: true; id: string }>(`/api/bookmarks/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  reorderBookmarks(ids: string[]): Promise<{ bookmarks: Bookmark[] }> {
    return apiFetch<{ bookmarks: Bookmark[] }>("/api/bookmarks/reorder", {
      method: "PUT",
      body: JSON.stringify({ ids }),
    });
  },

  fetchFavicon(url: string): Promise<{ iconPath: string }> {
    return apiFetch<{ iconPath: string }>("/api/bookmarks/fetch-favicon", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  },

  uploadBookmarkIcon(file: File): Promise<{ iconPath: string }> {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch<{ iconPath: string }>("/api/bookmarks/upload-icon", {
      method: "POST",
      body: fd,
    });
  },

  createCategory(payload: CreateCategoryRequest): Promise<{ category: Category }> {
    return apiFetch<{ category: Category }>("/api/bookmarks/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateCategory(id: string, patch: UpdateCategoryRequest): Promise<{ category: Category }> {
    return apiFetch<{ category: Category }>(`/api/bookmarks/categories/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  deleteCategory(id: string): Promise<{ deleted: true; id: string }> {
    return apiFetch<{ deleted: true; id: string }>(
      `/api/bookmarks/categories/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  },

  reorderCategories(ids: string[]): Promise<{ categories: Category[] }> {
    return apiFetch<{ categories: Category[] }>("/api/bookmarks/categories/reorder", {
      method: "PUT",
      body: JSON.stringify({ ids }),
    });
  },

  importBookmarksHtml(html: string): Promise<{
    importedBookmarks: number;
    importedCategories: number;
    bookmarks: Bookmark[];
    categories: Category[];
  }> {
    return apiFetch("/api/bookmarks/import", {
      method: "POST",
      body: JSON.stringify({ html }),
    });
  },

  // Search Engines, Autocomplete & Currency
  listSearchEngines(): Promise<{ engines: SearchEngine[]; autocompleteEnabled?: boolean }> {
    return apiFetch<{ engines: SearchEngine[]; autocompleteEnabled?: boolean }>("/api/search/engines");
  },

  getAutocompleteSuggestions(
    q: string,
    signal?: AbortSignal,
  ): Promise<SearchAutocompleteResponse> {
    const params = new URLSearchParams({ q });
    return apiFetch<SearchAutocompleteResponse>(`/api/search/autocomplete?${params.toString()}`, {
      signal,
    });
  },

  getAutocompleteConfig(): Promise<AutocompleteConfigResponse> {
    return apiFetch<AutocompleteConfigResponse>("/api/search/autocomplete/config");
  },

  updateAutocompleteConfig(
    patch: UpdateSearchAutocompleteConfigRequest,
  ): Promise<AutocompleteConfigResponse> {
    return apiFetch<AutocompleteConfigResponse>("/api/search/autocomplete/config", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  createSearchEngine(
    payload: CreateSearchEngineRequest,
  ): Promise<{ engine: SearchEngine; engines: SearchEngine[] }> {
    return apiFetch("/api/search/engines", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateSearchEngine(
    id: string,
    patch: UpdateSearchEngineRequest,
  ): Promise<{ engine: SearchEngine; engines: SearchEngine[] }> {
    return apiFetch(`/api/search/engines/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  deleteSearchEngine(id: string): Promise<{ deleted: true; id: string; engines: SearchEngine[] }> {
    return apiFetch(`/api/search/engines/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  reorderSearchEngines(ids: string[]): Promise<{ engines: SearchEngine[] }> {
    return apiFetch("/api/search/engines/reorder", {
      method: "PUT",
      body: JSON.stringify({ ids }),
    });
  },

  getCurrencyRates(): Promise<CurrencyRatesPayload> {
    return apiFetch<CurrencyRatesPayload>("/api/search/currency/rates");
  },

  getCurrencyConfig(): Promise<CurrencyConfigResponse> {
    return apiFetch<CurrencyConfigResponse>("/api/search/currency/config");
  },

  updateCurrencyConfig(
    patch: UpdateCurrencyProviderConfigRequest,
  ): Promise<CurrencyConfigResponse> {
    return apiFetch<CurrencyConfigResponse>("/api/search/currency/config", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  },

  refreshCurrencyRates(): Promise<CurrencyRatesPayload> {
    return apiFetch<CurrencyRatesPayload>("/api/search/currency/refresh", {
      method: "POST",
    });
  },

  // Notes & Sketches
  getNote(instanceId: string): Promise<{ note: NoteData }> {
    return apiFetch<{ note: NoteData }>(`/api/notes/${encodeURIComponent(instanceId)}`);
  },

  saveNote(instanceId: string, payload: UpdateNoteRequest): Promise<{ note: NoteData }> {
    return apiFetch<{ note: NoteData }>(`/api/notes/${encodeURIComponent(instanceId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  // General Utilities
  checkHealth(targets: HealthCheckTarget[]): Promise<{ results: HealthCheckResult[] }> {
    return apiFetch<{ results: HealthCheckResult[] }>("/api/utilities/health-check", {
      method: "POST",
      body: JSON.stringify({ targets }),
    });
  },

  getWeather(location: string, units: "celsius" | "fahrenheit"): Promise<WeatherPayload> {
    const params = new URLSearchParams({ location, units });
    return apiFetch<WeatherPayload>(`/api/utilities/weather?${params.toString()}`);
  },

  fetchRss(feeds: string[], limit = 10): Promise<RssFeedResponse> {
    return apiFetch<RssFeedResponse>("/api/utilities/rss", {
      method: "POST",
      body: JSON.stringify({ feeds, limit }),
    });
  },
};
