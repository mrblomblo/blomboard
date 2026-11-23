import {
  BUILTIN_THEMES,
  type AuthStatus,
  type GeneralSettings,
  type LoginRequest,
  type OnboardingRequest,
  type ThemeDefinition,
  type UpdateGeneralSettings,
} from "@blomboard/shared";
import {
  createContext,
  createEffect,
  createSignal,
  createStore,
  onSettled,
  useContext,
  type ParentComponent,
} from "solid-js";
import { api, ApiError } from "../lib/api";
import { applyThemeToDocument } from "../lib/theme";

export interface AppState {
  loading: boolean;
  error: string | null;
  auth: AuthStatus | null;
  settings: GeneralSettings;
  themes: ThemeDefinition[];
  loginModalOpen: boolean;
}

export interface AppContextValue {
  state: AppState;
  refreshAll(): Promise<void>;
  submitOnboarding(payload: OnboardingRequest): Promise<void>;
  submitLogin(payload: LoginRequest): Promise<void>;
  signOut(): Promise<void>;
  updateSettings(patch: UpdateGeneralSettings): Promise<void>;
  openLoginModal(): void;
  closeLoginModal(): void;
}

const DEFAULT_SETTINGS: GeneralSettings = {
  siteTitle: "Blomboard",
  secureMode: false,
  colorMode: "auto",
  lightThemeId: "everforest-light-soft",
  darkThemeId: "autumn",
  timezone: "",
  layoutPreset: "minimal",
};

export const AppContext = createContext<AppContextValue>();

export function useApp(): AppContextValue {
  return useContext(AppContext);
}

export const AppProvider: ParentComponent = (props) => {
  const [state, setState] = createStore<AppState>({
    loading: true,
    error: null,
    auth: null,
    settings: { ...DEFAULT_SETTINGS },
    themes: BUILTIN_THEMES,
    loginModalOpen: false,
  });

  const mediaQuery =
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const [systemDark, setSystemDark] = createSignal(mediaQuery ? mediaQuery.matches : true);

  onSettled(() => {
    if (!mediaQuery) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mediaQuery.addEventListener("change", onChange);
    return () => mediaQuery.removeEventListener("change", onChange);
  });

  createEffect(
    () => ({
      colorMode: state.settings.colorMode,
      lightThemeId: state.settings.lightThemeId,
      darkThemeId: state.settings.darkThemeId,
      themes: state.themes,
      isDark: systemDark(),
      title: state.auth?.siteTitle ?? state.settings.siteTitle,
    }),
    ({ colorMode, lightThemeId, darkThemeId, themes, isDark, title }) => {
      applyThemeToDocument(colorMode, lightThemeId, darkThemeId, themes, isDark);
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
      if (s.auth) {
        s.auth.secureMode = res.settings.secureMode;
        s.auth.siteTitle = res.settings.siteTitle;
        s.auth.layoutPreset = res.settings.layoutPreset;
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
    refreshAll,
    submitOnboarding,
    submitLogin,
    signOut,
    updateSettings,
    openLoginModal,
    closeLoginModal,
  };

  return <AppContext value={value}>{props.children}</AppContext>;
};
