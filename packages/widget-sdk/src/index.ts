import type { ConnectionType, ThemeVariables, WidgetManifest } from "@blomboard/shared";

export interface WidgetConnectionInfo {
  id: string;
  name: string;
  type: ConnectionType;
  baseUrl: string;
}

export interface WidgetProxyRequestOptions {
  query?: Record<string, string | number | boolean>;
  pathSuffix?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface WidgetStoreAPI {
  get<T = unknown>(key: string): Promise<T | null>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface WidgetThemeContext {
  id: string;
  mode: "light" | "dark";
  variables: ThemeVariables;
}

export interface WidgetSDK<TConfig extends Record<string, unknown> = Record<string, unknown>> {
  readonly instanceId: string;
  readonly manifest: WidgetManifest;
  config(): TConfig;
  setConfig(patch: Partial<TConfig>): Promise<void>;
  connection(): WidgetConnectionInfo | null;
  proxyFetch(ruleId: string, options?: WidgetProxyRequestOptions): Promise<Response>;
  store: WidgetStoreAPI;
  theme(): WidgetThemeContext;
  isAdmin(): boolean;
  openSettings(): void;
}

export type WidgetCleanup = () => void;

export interface WidgetModule<TConfig extends Record<string, unknown> = Record<string, unknown>> {
  mount(container: HTMLElement, sdk: WidgetSDK<TConfig>): WidgetCleanup | void | Promise<WidgetCleanup | void>;
}
