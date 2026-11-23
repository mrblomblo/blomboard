import type {
  AuthStatus,
  GeneralSettings,
  LoginRequest,
  OnboardingRequest,
  ThemeDefinition,
  UpdateGeneralSettings,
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
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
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
};
