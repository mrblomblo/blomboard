import type { WidgetInstance, WidgetManifest } from "@blomboard/shared";
import {
  createWidgetUI,
  type WidgetCleanup,
  type WidgetProxyRequestOptions,
  type WidgetSDK,
} from "@blomboard/widget-sdk";
import { createEffect, Errored, Match, Show, Switch, type Component } from "solid-js";
import { api } from "../../lib/api";
import { resolveBuiltinWidgetModule } from "../../lib/builtinWidgets";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import { BlombookContinueWidget, BlombookLibraryWidget } from "../widgets/BlombookWidgets";
import { BlombooruFeedWidget, BlombooruStatsWidget } from "../widgets/BlombooruWidgets";
import { BlombrainAskWidget, BlombrainChatsWidget } from "../widgets/BlombrainWidgets";
import { BookmarksWidget } from "../widgets/BookmarksWidget";
import { ClockWidget } from "../widgets/ClockWidget";
import { HealthWidget } from "../widgets/HealthWidget";
import { NotesWidget } from "../widgets/NotesWidget";
import { OmniboxWidget } from "../widgets/OmniboxWidget";
import { RssWidget } from "../widgets/RssWidget";
import { WeatherWidget } from "../widgets/WeatherWidget";

export interface WidgetHostProps {
  instance: WidgetInstance;
  manifest: WidgetManifest | undefined;
  editMode: boolean;
  mobilePreview: boolean;
  mobileIndex: number;
  isDragging: boolean;
  isFirstMobile: boolean;
  isLastMobile: boolean;
  onStartDrag: (e: PointerEvent) => void;
  onStartResize: (e: PointerEvent, edge: "e" | "s" | "se") => void;
}

const SHARED_UI = createWidgetUI();

const NATIVE_BUILTIN_IDS = new Set([
  "core.clock",
  "core.omnibox",
  "core.bookmarks",
  "blom.booru.feed",
  "blom.booru.stats",
  "blom.book.continue",
  "blom.book.library",
  "blom.brain.ask",
  "blom.brain.chats",
  "util.health",
  "util.notes",
  "util.weather",
  "util.rss",
]);

export const WidgetHost: Component<WidgetHostProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  let mountContainer: HTMLDivElement | undefined;

  const displayTitle = () =>
    props.instance.titleOverride || props.manifest?.name || props.instance.widgetId;

  const isNativeBuiltin = () =>
    Boolean(props.manifest?.id && NATIVE_BUILTIN_IDS.has(props.manifest.id));

  function buildSdk(inst: WidgetInstance, manifest: WidgetManifest): WidgetSDK {
    return {
      instanceId: inst.id,
      manifest,
      ui: SHARED_UI,
      title: () => inst.titleOverride || manifest.name,
      frameless: () => manifest.supportsFrameless && inst.frameless,
      config: () => ({ ...inst.config }),
      setConfig: async (patch) => {
        await board.updateInstance(inst.id, { config: patch });
      },
      proxyFetch: async (ruleId: string, options?: WidgetProxyRequestOptions) => {
        const params = new URLSearchParams();
        if (options?.query) {
          for (const [k, v] of Object.entries(options.query)) {
            params.set(k, String(v));
          }
        }
        if (options?.pathSuffix) {
          params.set("__path", options.pathSuffix);
        }
        const qs = params.toString();
        const url = `/api/widgets/instances/${encodeURIComponent(inst.id)}/proxy/${encodeURIComponent(ruleId)}${qs ? `?${qs}` : ""}`;
        return fetch(url, {
          method: options?.body !== undefined ? "POST" : "GET",
          credentials: "include",
          headers: {
            ...(options?.body !== undefined ? { "Content-Type": "application/json" } : {}),
            ...options?.headers,
          },
          body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
      },
      store: {
        async get<T = unknown>(key: string): Promise<T | null> {
          const res = await api.getWidgetKv<T>(inst.id, key);
          return res.value;
        },
        async set<T = unknown>(key: string, value: T): Promise<void> {
          await api.setWidgetKv(inst.id, key, value);
        },
        async delete(key: string): Promise<void> {
          await api.deleteWidgetKv(inst.id, key);
        },
      },
      theme: () => app.activeTheme(),
      isAdmin: () => Boolean(app.state.auth?.authenticated),
      openSettings: () => {
        if (app.state.auth?.authenticated) {
          board.openInstanceSettings(inst.id);
        }
      },
    };
  }

  createEffect(
    () => ({
      native: isNativeBuiltin(),
      id: props.instance.id,
      widgetId: props.instance.widgetId,
      titleOverride: props.instance.titleOverride,
      frameless: props.instance.frameless,
      configJson: JSON.stringify(props.instance.config),
      manifest: props.manifest,
      isAdmin: Boolean(app.state.auth?.authenticated),
      theme: app.activeTheme(),
    }),
    ({ native, manifest }) => {
      if (native || !mountContainer) return;
      const container = mountContainer;

      if (!manifest) {
        container.replaceChildren(
          SHARED_UI.WidgetShell({
            title: props.instance.widgetId,
            frameless: false,
            content: SHARED_UI.ErrorState({
              title: "Missing widget manifest",
              message: `Widget '${props.instance.widgetId}' is not registered.`,
            }),
          }),
        );
        return;
      }

      const mod = resolveBuiltinWidgetModule(manifest.id);
      if (!mod) {
        container.replaceChildren(
          SHARED_UI.WidgetShell({
            title: displayTitle(),
            frameless: props.instance.frameless,
            content: SHARED_UI.EmptyState({
              title: manifest.name,
              description: "Custom ES module loading activates in Phase 5.",
            }),
          }),
        );
        return;
      }

      const sdk = buildSdk(props.instance, manifest);
      let cleanup: WidgetCleanup | void;
      let cancelled = false;

      try {
        const result = mod.mount(container, sdk);
        if (result instanceof Promise) {
          void result
            .then((fn) => {
              if (cancelled) {
                fn?.();
              } else {
                cleanup = fn;
              }
            })
            .catch((err) => {
              if (!cancelled) {
                container.replaceChildren(
                  SHARED_UI.WidgetShell({
                    title: displayTitle(),
                    content: SHARED_UI.ErrorState({
                      title: "Widget mount failed",
                      message: err instanceof Error ? err.message : String(err),
                    }),
                  }),
                );
              }
            });
        } else {
          cleanup = result;
        }
      } catch (err) {
        container.replaceChildren(
          SHARED_UI.WidgetShell({
            title: displayTitle(),
            content: SHARED_UI.ErrorState({
              title: "Widget runtime error",
              message: err instanceof Error ? err.message : String(err),
            }),
          }),
        );
      }

      return () => {
        cancelled = true;
        try {
          cleanup?.();
        } catch {
          // Ignore widget cleanup errors on unmount
        }
      };
    },
  );

  return (
    <Errored
      fallback={(err, reset) => (
        <div class="bb-widget-shell p-3">
          <div class="bb-ui-error" role="alert">
            <p class="bb-ui-error-title">Widget crashed</p>
            <p class="bb-ui-error-msg">{String(err())}</p>
            <button type="button" class="bb-ui-btn" onClick={reset}>
              Reload
            </button>
          </div>
        </div>
      )}
    >
      <div class="flex flex-col flex-1 min-w-0 min-h-0 relative">
        <Show when={props.editMode}>
          <div class="bb-edit-bar">
            <div
              class={["bb-drag-handle", { "cursor-default": props.mobilePreview }]}
              onPointerDown={(e) => props.onStartDrag(e)}
              title={props.mobilePreview ? "Use arrows to reorder on mobile" : "Drag to move widget"}
            >
              <Show when={!props.mobilePreview}>
                <span class="text-xs text-tertiary select-none" aria-hidden="true">
                  ⋮⋮
                </span>
              </Show>
              <span class="text-xs font-medium text-main truncate">
                {displayTitle()}
              </span>
              <Show when={!props.mobilePreview}>
                <span class="font-mono-bb text-[10px] text-tertiary shrink-0">
                  {props.instance.w}×{props.instance.h}
                </span>
              </Show>
              <Show when={props.instance.adminOnly}>
                <span class="text-[10px] text-primary shrink-0">Admin</span>
              </Show>
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <Show when={!props.mobilePreview && props.manifest?.supportsFrameless !== false}>
                <button
                  type="button"
                  title="Toggle frameless chrome"
                  class={["bb-edit-icon-btn", { "is-active": props.instance.frameless }]}
                  onClick={() =>
                    void board.updateInstance(props.instance.id, {
                      frameless: !props.instance.frameless,
                    })
                  }
                >
                  Frameless
                </button>
              </Show>
              <Show when={!props.mobilePreview}>
                <button
                  type="button"
                  title="Toggle Admin-only visibility"
                  class={["bb-edit-icon-btn", { "is-active": props.instance.adminOnly }]}
                  onClick={() =>
                    void board.updateInstance(props.instance.id, {
                      adminOnly: !props.instance.adminOnly,
                    })
                  }
                >
                  Private
                </button>
              </Show>
              <span
                class="font-mono-bb text-[10px] text-secondary px-1 select-none"
                title={`Mobile stack position #${props.mobileIndex + 1}`}
              >
                #{props.mobileIndex + 1}
              </span>
              <button
                type="button"
                title="Move earlier on mobile"
                disabled={props.isFirstMobile}
                class="bb-edit-icon-btn"
                onClick={() => void board.moveMobileOrder(props.instance.id, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                title="Move later on mobile"
                disabled={props.isLastMobile}
                class="bb-edit-icon-btn"
                onClick={() => void board.moveMobileOrder(props.instance.id, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                title="Widget settings"
                class="bb-edit-icon-btn"
                onClick={() => board.openInstanceSettings(props.instance.id)}
              >
                Options
              </button>
              <Show when={!props.mobilePreview}>
                <button
                  type="button"
                  title="Duplicate widget"
                  class="bb-edit-icon-btn"
                  onClick={() => void board.duplicateInstance(props.instance.id)}
                >
                  Copy
                </button>
              </Show>
              <button
                type="button"
                title="Remove widget"
                class="bb-edit-icon-btn is-danger"
                onClick={() => void board.deleteInstance(props.instance.id)}
              >
                ×
              </button>
            </div>
          </div>
        </Show>

        <div
          class={[
            "flex-1 min-w-0 min-h-0 flex flex-col",
            { "pointer-events-none select-none": props.isDragging },
          ]}
        >
          <Switch
            fallback={
              <div
                ref={(el) => (mountContainer = el)}
                class="flex-1 min-w-0 min-h-0 flex flex-col"
              />
            }
          >
            <Match when={props.manifest?.id === "core.clock" && props.manifest}>
              {(m) => <ClockWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "core.omnibox" && props.manifest}>
              {(m) => <OmniboxWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "core.bookmarks" && props.manifest}>
              {(m) => <BookmarksWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "blom.booru.feed" && props.manifest}>
              {(m) => <BlombooruFeedWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "blom.booru.stats" && props.manifest}>
              {(m) => <BlombooruStatsWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "blom.book.continue" && props.manifest}>
              {(m) => <BlombookContinueWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "blom.book.library" && props.manifest}>
              {(m) => <BlombookLibraryWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "blom.brain.ask" && props.manifest}>
              {(m) => <BlombrainAskWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "blom.brain.chats" && props.manifest}>
              {(m) => <BlombrainChatsWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "util.health" && props.manifest}>
              {(m) => <HealthWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "util.notes" && props.manifest}>
              {(m) => <NotesWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "util.weather" && props.manifest}>
              {(m) => <WeatherWidget instance={props.instance} manifest={m()} />}
            </Match>
            <Match when={props.manifest?.id === "util.rss" && props.manifest}>
              {(m) => <RssWidget instance={props.instance} manifest={m()} />}
            </Match>
          </Switch>
        </div>

        <Show when={props.editMode && !props.mobilePreview}>
          <div
            class="bb-resize-handle bb-resize-handle--e"
            title="Resize width"
            onPointerDown={(e) => props.onStartResize(e, "e")}
          />
          <div
            class="bb-resize-handle bb-resize-handle--s"
            title="Resize height"
            onPointerDown={(e) => props.onStartResize(e, "s")}
          />
          <div
            class="bb-resize-handle bb-resize-handle--se"
            title="Resize width and height"
            onPointerDown={(e) => props.onStartResize(e, "se")}
          />
        </Show>
      </div>
    </Errored>
  );
};
