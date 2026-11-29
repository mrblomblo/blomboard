import {
  BUILTIN_THEMES,
  DEFAULT_KEYBINDINGS,
  DEFAULT_WALLPAPER,
  type AuthStatus,
  type GeneralSettings,
  type LoginRequest,
  type OnboardingRequest,
  type ThemeDefinition,
  type UpdateGeneralSettings,
} from "@blomboard/shared";
import type { WidgetThemeContext } from "@blomboard/widget-sdk";
import {
  createContext,
  createEffect,
  createMemo,
  createStore,
  onSettled,
  useContext,
  type ParentComponent,
} from "solid-js";
import { api, ApiError } from "../lib/api";
import { applyCustomCss, applyThemeToDocument, resolveActiveTheme } from "../lib/theme";

export interface AppState {
  loading: boolean;
  settingsLoaded: boolean;
  error: string | null;
  auth: AuthStatus | null;
  settings: GeneralSettings;
  themes: ThemeDefinition[];
  loginModalOpen: boolean;
}

export interface AppContextValue {
  state: AppState;
  activeTheme(): WidgetThemeContext;
  refreshAll(): Promise<void>;
  submitOnboarding(payload: OnboardingRequest): Promise<void>;
  submitLogin(payload: LoginRequest): Promise<void>;
  signOut(): Promise<void>;
  updateSettings(patch: UpdateGeneralSettings): Promise<void>;
  setThemes(themes: ThemeDefinition[]): void;
  setSettingsAndThemes(settings: GeneralSettings, themes: ThemeDefinition[]): void;
  openLoginModal(): void;
  closeLoginModal(): void;
}

const DEFAULT_SETTINGS: GeneralSettings = {
  siteTitle: "Blomboard",
  secureMode: false,
  activeThemeId: "autumn",
  borderRadius: 0,
  gridColumns: 12,
  subgridPositioning: false,
  bookmarkSortMode: "manual",
  timezone: "",
  layoutPreset: "minimal",
  wallpaper: { ...DEFAULT_WALLPAPER },
  customCss: "",
  keybindings: { ...DEFAULT_KEYBINDINGS },
};

export const AppContext = createContext<AppContextValue>();

export function useApp(): AppContextValue {
  return useContext(AppContext);
}

export const AppProvider: ParentComponent = (props) => {
  const [state, setState] = createStore<AppState>({
    loading: true,
    settingsLoaded: false,
    error: null,
    auth: null,
    settings: { ...DEFAULT_SETTINGS },
    themes: BUILTIN_THEMES,
    loginModalOpen: false,
  });

  const activeTheme = createMemo<WidgetThemeContext>(() =>
    resolveActiveTheme(
      state.settings.activeThemeId,
      state.themes,
      state.settings.borderRadius,
    ),
  );

  // Only overwrite the pre-paint cached theme once real settings are loaded from the backend
  createEffect(
    () => ({
      loaded: state.settingsLoaded,
      activeThemeId: state.settings.activeThemeId,
      borderRadius: state.settings.borderRadius,
      themes: state.themes,
      customCss: state.settings.customCss,
      title: state.auth?.siteTitle ?? state.settings.siteTitle,
    }),
    ({ loaded, activeThemeId, borderRadius, themes, customCss, title }) => {
      if (loaded) {
        applyThemeToDocument(activeThemeId, themes, borderRadius, true);
        applyCustomCss(customCss ?? "");
      }
      document.title = title || "Blomboard";
    },
  );

  async function refreshAll(): Promise<void> {
    setState((s) => {
      s.error = null;
    });

    try {
      const auth = await api.getAuthStatus();
      setState((s) => {
        s.auth = auth;
      });

      if (auth.onboarded && (!auth.secureMode || auth.authenticated)) {
        try {
          const settingsRes = await api.getSettings();
          setState((s) => {
            s.settings = settingsRes.settings;
            s.themes = settingsRes.themes;
            s.settingsLoaded = true;
          });
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 401)) {
            throw err;
          }
        }
      }
    } catch (err) {
      setState((s) => {
        s.error = err instanceof Error ? err.message : "Failed to connect to Blomboard backend.";
      });
    } finally {
      setState((s) => {
        s.loading = false;
      });
    }
  }

  onSettled(() => {
    void refreshAll();
  });

  async function submitOnboarding(payload: OnboardingRequest): Promise<void> {
    const auth = await api.completeOnboarding(payload);
    setState((s) => {
      s.auth = auth;
    });
    const settingsRes = await api.getSettings();
    setState((s) => {
      s.settings = settingsRes.settings;
      s.themes = settingsRes.themes;
      s.settingsLoaded = true;
    });
  }

  async function submitLogin(payload: LoginRequest): Promise<void> {
    const auth = await api.login(payload);
    setState((s) => {
      s.auth = auth;
      s.loginModalOpen = false;
    });
    const settingsRes = await api.getSettings();
    setState((s) => {
      s.settings = settingsRes.settings;
      s.themes = settingsRes.themes;
      s.settingsLoaded = true;
    });
  }

  async function signOut(): Promise<void> {
    const auth = await api.logout();
    setState((s) => {
      s.auth = auth;
    });
  }

  async function updateSettings(patch: UpdateGeneralSettings): Promise<void> {
    const res = await api.updateSettings(patch);
    setState((s) => {
      s.settings = res.settings;
      s.themes = res.themes;
      s.settingsLoaded = true;
      if (s.auth) {
        s.auth.secureMode = res.settings.secureMode;
        s.auth.siteTitle = res.settings.siteTitle;
        s.auth.layoutPreset = res.settings.layoutPreset;
      }
    });
  }

  function setThemes(themes: ThemeDefinition[]): void {
    setState((s) => {
      s.themes = themes;
    });
  }

  function setSettingsAndThemes(settings: GeneralSettings, themes: ThemeDefinition[]): void {
    setState((s) => {
      s.settings = settings;
      s.themes = themes;
      s.settingsLoaded = true;
      if (s.auth) {
        s.auth.secureMode = settings.secureMode;
        s.auth.siteTitle = settings.siteTitle;
        s.auth.layoutPreset = settings.layoutPreset;
      }
    });
  }

  function openLoginModal(): void {
    setState((s) => {
      s.loginModalOpen = true;
    });
  }

  function closeLoginModal(): void {
    setState((s) => {
      s.loginModalOpen = false;
    });
  }

  const value: AppContextValue = {
    state,
    activeTheme,
    refreshAll,
    submitOnboarding,
    submitLogin,
    signOut,
    updateSettings,
    setThemes,
    setSettingsAndThemes,
    openLoginModal,
    closeLoginModal,
  };

  return <AppContext value={value}>{props.children}</AppContext>;
};
