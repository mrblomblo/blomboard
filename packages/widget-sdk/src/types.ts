import type { ThemeVariables, WidgetManifest } from "@blomboard/shared";

export type WidgetTone = "default" | "primary" | "success" | "warning" | "danger" | "info";
export type StatusState = "up" | "degraded" | "down" | "unknown";
export type DOMContent = string | Node | Array<string | Node | null | undefined> | null | undefined;

export interface WidgetProxyRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, string | number | boolean>;
  pathSuffix?: string;
  body?: unknown;
  headers?: Record<string, string>;
  bypassCache?: boolean;
}

export interface WidgetStoreAPI {
  get<T = unknown>(key: string): Promise<T | null>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface WidgetThemeContext {
  id: string;
  mode: "light" | "dark";
  borderRadius: number;
  variables: ThemeVariables;
}

export interface WidgetShellOptions {
  title?: string;
  subtitle?: string;
  badge?: string | HTMLElement;
  frameless?: boolean;
  onRefresh?: () => void;
  headerActions?: Array<HTMLElement>;
  content?: DOMContent;
  footer?: DOMContent;
  className?: string;
}

export interface StatCardOptions {
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: WidgetTone;
  href?: string;
  newTab?: boolean;
}

export interface StatGridOptions {
  items: StatCardOptions[];
  columns?: "auto" | 1 | 2 | 3 | 4;
}

export interface ItemListEntry {
  title: string;
  subtitle?: string;
  meta?: string;
  badge?: string;
  badgeTone?: WidgetTone;
  status?: StatusState;
  iconUrl?: string;
  href?: string;
  newTab?: boolean;
  onClick?: () => void;
}

export interface ItemListOptions {
  items: ItemListEntry[];
  emptyText?: string;
  compact?: boolean;
}

export interface MediaGridItem {
  src: string;
  alt: string;
  caption?: string;
  badge?: string;
  href?: string;
  newTab?: boolean;
  blurred?: boolean;
}

export interface MediaGridOptions {
  items: MediaGridItem[];
  aspectRatio?: "1/1" | "4/3" | "16/9" | "2/3";
  minItemWidthPx?: number;
  emptyText?: string;
}

export interface ProgressBarOptions {
  value: number;
  max?: number;
  label?: string;
  valueText?: string;
  tone?: WidgetTone;
}

export interface StatusDotOptions {
  status: StatusState;
  label?: string;
  detail?: string;
}

export interface SearchBarOptions {
  placeholder?: string;
  value?: string;
  submitLabel?: string;
  ariaLabel?: string;
  onInput?: (value: string) => void;
  onSubmit?: (value: string) => void;
}

export interface ActionItem {
  label: string;
  variant?: "default" | "primary" | "ghost" | "danger";
  href?: string;
  newTab?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export interface ActionRowOptions {
  actions: ActionItem[];
  align?: "start" | "center" | "end" | "between";
}

export interface BadgeOptions {
  text: string;
  tone?: WidgetTone;
}

export interface SkeletonOptions {
  lines?: number;
  variant?: "lines" | "grid" | "cards";
}

export interface EmptyStateOptions {
  title: string;
  description?: string;
  action?: ActionItem;
}

export interface ErrorStateOptions {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export interface WidgetUI {
  WidgetShell(options: WidgetShellOptions): HTMLElement;
  StatCard(options: StatCardOptions): HTMLElement;
  StatGrid(options: StatGridOptions): HTMLElement;
  ItemList(options: ItemListOptions): HTMLElement;
  MediaGrid(options: MediaGridOptions): HTMLElement;
  ProgressBar(options: ProgressBarOptions): HTMLElement;
  StatusDot(options: StatusDotOptions): HTMLElement;
  SearchBar(options: SearchBarOptions): HTMLFormElement;
  ActionRow(options: ActionRowOptions): HTMLElement;
  Badge(options: BadgeOptions): HTMLElement;
  Skeleton(options?: SkeletonOptions): HTMLElement;
  EmptyState(options: EmptyStateOptions): HTMLElement;
  ErrorState(options: ErrorStateOptions): HTMLElement;
}

export interface WidgetSDK<TConfig extends Record<string, unknown> = Record<string, unknown>> {
  readonly instanceId: string;
  readonly manifest: WidgetManifest;
  readonly ui: WidgetUI;
  title(): string;
  frameless(): boolean;
  config(): TConfig;
  setConfig(patch: Partial<TConfig>): Promise<void>;
  proxyFetch(ruleId: string, options?: WidgetProxyRequestOptions): Promise<Response>;
  store: WidgetStoreAPI;
  theme(): WidgetThemeContext;
  isAdmin(): boolean;
  openSettings(): void;
}

export type WidgetCleanup = () => void;

export interface WidgetModule<TConfig extends Record<string, unknown> = Record<string, unknown>> {
  mount(
    container: HTMLElement,
    sdk: WidgetSDK<TConfig>,
  ): WidgetCleanup | void | Promise<WidgetCleanup | void>;
}
