import type {
  Bookmark,
  Category,
  CreateBookmarkRequest,
  CreateCategoryRequest,
  CreateSearchEngineRequest,
  CurrencyRatesPayload,
  SearchEngine,
  UpdateBookmarkRequest,
  UpdateCategoryRequest,
  UpdateSearchEngineRequest,
} from "@blomboard/shared";
import {
  createContext,
  createEffect,
  createStore,
  useContext,
  type ParentComponent,
} from "solid-js";
import { api } from "../lib/api";
import { useApp } from "./appStore";

export interface StartpageState {
  loading: boolean;
  bookmarks: Bookmark[];
  categories: Category[];
  searchEngines: SearchEngine[];
  autocompleteEnabled: boolean;
  currencyRates: CurrencyRatesPayload | null;
  currencyLoading: boolean;
  currencyError: string | null;
  bookmarkModalOpen: boolean;
  editingBookmarkId: string | null;
  defaultCategoryId: string | null;
}

export interface StartpageContextValue {
  state: StartpageState;
  refreshAll(): Promise<void>;
  setAutocompleteEnabled(enabled: boolean): void;
  ensureCurrencyRates(forceRefresh?: boolean): Promise<void>;
  openCreateBookmark(defaultCategoryId?: string | null): void;
  openEditBookmark(bookmarkId: string): void;
  closeBookmarkModal(): void;
  createBookmark(payload: CreateBookmarkRequest): Promise<Bookmark>;
  updateBookmark(id: string, patch: UpdateBookmarkRequest): Promise<Bookmark>;
  deleteBookmark(id: string): Promise<void>;
  reorderBookmarks(ids: string[]): Promise<void>;
  createCategory(payload: CreateCategoryRequest): Promise<Category>;
  updateCategory(id: string, patch: UpdateCategoryRequest): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  reorderCategories(ids: string[]): Promise<void>;
  importBookmarksHtml(html: string): Promise<{ importedBookmarks: number; importedCategories: number }>;
  createSearchEngine(payload: CreateSearchEngineRequest): Promise<SearchEngine>;
  updateSearchEngine(id: string, patch: UpdateSearchEngineRequest): Promise<SearchEngine>;
  deleteSearchEngine(id: string): Promise<void>;
  reorderSearchEngines(ids: string[]): Promise<void>;
}

const StartpageContext = createContext<StartpageContextValue>();

export function useStartpage(): StartpageContextValue {
  return useContext(StartpageContext);
}

export const StartpageProvider: ParentComponent = (props) => {
  const app = useApp();

  const [state, setState] = createStore<StartpageState>({
    loading: true,
    bookmarks: [],
    categories: [],
    searchEngines: [],
    autocompleteEnabled: false,
    currencyRates: null,
    currencyLoading: false,
    currencyError: null,
    bookmarkModalOpen: false,
    editingBookmarkId: null,
    defaultCategoryId: null,
  });

  let currencyPromise: Promise<void> | null = null;

  async function refreshAll(): Promise<void> {
    try {
      const [bmRes, engRes] = await Promise.all([
        api.getBookmarks(),
        api.listSearchEngines(),
      ]);
      setState((s) => {
        s.bookmarks = bmRes.bookmarks;
        s.categories = bmRes.categories;
        s.searchEngines = engRes.engines;
        s.autocompleteEnabled = Boolean(engRes.autocompleteEnabled);
      });
    } catch {
      // Handled gracefully when locked or offline
    } finally {
      setState((s) => {
        s.loading = false;
      });
    }
  }

  createEffect(
    () => ({
      onboarded: app.state.auth?.onboarded ?? false,
      authenticated: app.state.auth?.authenticated ?? false,
      secureMode: app.state.auth?.secureMode ?? false,
    }),
    ({ onboarded, authenticated, secureMode }) => {
      if (onboarded && (!secureMode || authenticated)) {
        void refreshAll();
      }
    },
  );

  async function ensureCurrencyRates(forceRefresh = false): Promise<void> {
    if (!forceRefresh && state.currencyRates) return;
    if (currencyPromise && !forceRefresh) return currencyPromise;

    setState((s) => {
      s.currencyLoading = true;
      s.currencyError = null;
    });

    const task = (async () => {
      try {
        const rates = forceRefresh
          ? await api.refreshCurrencyRates()
          : await api.getCurrencyRates();
        setState((s) => {
          s.currencyRates = rates;
        });
      } catch (err) {
        setState((s) => {
          s.currencyError = err instanceof Error ? err.message : "Currency rates unavailable.";
        });
      } finally {
        setState((s) => {
          s.currencyLoading = false;
        });
        currencyPromise = null;
      }
    })();

    currencyPromise = task;
    return task;
  }

  async function createBookmark(payload: CreateBookmarkRequest): Promise<Bookmark> {
    const res = await api.createBookmark(payload);
    setState((s) => {
      s.bookmarks = [...s.bookmarks, res.bookmark];
    });
    return res.bookmark;
  }

  async function updateBookmark(id: string, patch: UpdateBookmarkRequest): Promise<Bookmark> {
    const res = await api.updateBookmark(id, patch);
    setState((s) => {
      s.bookmarks = s.bookmarks.map((b) => (b.id === id ? res.bookmark : b));
    });
    return res.bookmark;
  }

  async function deleteBookmark(id: string): Promise<void> {
    await api.deleteBookmark(id);
    setState((s) => {
      s.bookmarks = s.bookmarks.filter((b) => b.id !== id);
    });
  }

  async function reorderBookmarks(ids: string[]): Promise<void> {
    const orderMap = new Map(ids.map((id, idx) => [id, idx]));
    setState((s) => {
      s.bookmarks = [...s.bookmarks]
        .map((b) => (orderMap.has(b.id) ? { ...b, sortOrder: orderMap.get(b.id)! } : b))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    });
    const res = await api.reorderBookmarks(ids);
    setState((s) => {
      s.bookmarks = res.bookmarks;
    });
  }

  async function createCategory(payload: CreateCategoryRequest): Promise<Category> {
    const res = await api.createCategory(payload);
    setState((s) => {
      s.categories = [...s.categories, res.category];
    });
    return res.category;
  }

  async function updateCategory(id: string, patch: UpdateCategoryRequest): Promise<Category> {
    const res = await api.updateCategory(id, patch);
    setState((s) => {
      s.categories = s.categories.map((c) => (c.id === id ? res.category : c));
    });
    return res.category;
  }

  async function deleteCategory(id: string): Promise<void> {
    await api.deleteCategory(id);
    setState((s) => {
      s.categories = s.categories.filter((c) => c.id !== id);
      s.bookmarks = s.bookmarks.map((b) => ({
        ...b,
        categoryIds: b.categoryIds.filter((cid) => cid !== id),
      }));
    });
  }

  async function reorderCategories(ids: string[]): Promise<void> {
    const orderMap = new Map(ids.map((id, idx) => [id, idx]));
    setState((s) => {
      s.categories = [...s.categories]
        .map((c) => (orderMap.has(c.id) ? { ...c, sortOrder: orderMap.get(c.id)! } : c))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    });
    const res = await api.reorderCategories(ids);
    setState((s) => {
      s.categories = res.categories;
    });
  }

  async function importBookmarksHtml(html: string): Promise<{
    importedBookmarks: number;
    importedCategories: number;
  }> {
    const res = await api.importBookmarksHtml(html);
    setState((s) => {
      s.bookmarks = res.bookmarks;
      s.categories = res.categories;
    });
    return {
      importedBookmarks: res.importedBookmarks,
      importedCategories: res.importedCategories,
    };
  }

  async function createSearchEngine(payload: CreateSearchEngineRequest): Promise<SearchEngine> {
    const res = await api.createSearchEngine(payload);
    setState((s) => {
      s.searchEngines = res.engines;
    });
    return res.engine;
  }

  async function updateSearchEngine(
    id: string,
    patch: UpdateSearchEngineRequest,
  ): Promise<SearchEngine> {
    const res = await api.updateSearchEngine(id, patch);
    setState((s) => {
      s.searchEngines = res.engines;
    });
    return res.engine;
  }

  async function deleteSearchEngine(id: string): Promise<void> {
    const res = await api.deleteSearchEngine(id);
    setState((s) => {
      s.searchEngines = res.engines;
    });
  }

  async function reorderSearchEngines(ids: string[]): Promise<void> {
    const res = await api.reorderSearchEngines(ids);
    setState((s) => {
      s.searchEngines = res.engines;
    });
  }

  const value: StartpageContextValue = {
    state,
    refreshAll,
    setAutocompleteEnabled: (enabled) =>
      setState((s) => {
        s.autocompleteEnabled = enabled;
      }),
    ensureCurrencyRates,
    openCreateBookmark: (defaultCategoryId = null) =>
      setState((s) => {
        s.bookmarkModalOpen = true;
        s.editingBookmarkId = null;
        s.defaultCategoryId = defaultCategoryId;
      }),
    openEditBookmark: (bookmarkId) =>
      setState((s) => {
        s.bookmarkModalOpen = true;
        s.editingBookmarkId = bookmarkId;
        s.defaultCategoryId = null;
      }),
    closeBookmarkModal: () =>
      setState((s) => {
        s.bookmarkModalOpen = false;
        s.editingBookmarkId = null;
        s.defaultCategoryId = null;
      }),
    createBookmark,
    updateBookmark,
    deleteBookmark,
    reorderBookmarks,
    createCategory,
    updateCategory,
    deleteCategory,
    reorderCategories,
    importBookmarksHtml,
    createSearchEngine,
    updateSearchEngine,
    deleteSearchEngine,
    reorderSearchEngines,
  };

  return <StartpageContext value={value}>{props.children}</StartpageContext>;
};
