import {
  clampGridRect,
  type GridRect,
  type GridStep,
  type LayoutItemPatch,
  resolveCollisions,
  snapToStep,
  sortForDesktop,
  sortForMobile,
  type WidgetInstance,
} from "@blomboard/shared";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import { WidgetHost } from "./WidgetHost";

// Matches double-resolution CSS grid tracks (34px row + 8px gap = 42px per 0.5-cell, 84px per 1-cell)
const HALF_ROW_PX = 34;
const GRID_GAP_PX = 8;

type ViewportTier = "mobile" | "tablet" | "desktop";

interface ActiveInteraction {
  mode: "drag" | "resize";
  edge?: "e" | "s" | "se";
  instanceId: string;
  startClientX: number;
  startClientY: number;
  originRect: GridRect;
  colPitch: number;
  rowPitch: number;
  cols: number;
  step: GridStep;
  previewRects: Map<string, GridRect>;
  targetRect: GridRect;
}

function detectTier(): ViewportTier {
  if (typeof window === "undefined") return "desktop";
  if (window.matchMedia("(min-width: 1024px)").matches) return "desktop";
  if (window.matchMedia("(min-width: 640px)").matches) return "tablet";
  return "mobile";
}

export const BentoGrid: Component = () => {
  const app = useApp();
  const board = useBoard();
  let gridEl: HTMLDivElement | undefined;

  const [tier, setTier] = createSignal<ViewportTier>(detectTier());
  const [interaction, setInteraction] = createSignal<ActiveInteraction | null>(null);

  const gridColumns = () => app.state.settings.gridColumns;
  const gridStep = (): GridStep => (app.state.settings.subgridPositioning ? 0.5 : 1);
  const isMobilePreview = () => board.state.editMode && board.state.mobilePreview;
  const effectiveTier = (): ViewportTier => (isMobilePreview() ? "mobile" : tier());

  onSettled(() => {
    const mqDesktop = window.matchMedia("(min-width: 1024px)");
    const mqTablet = window.matchMedia("(min-width: 640px)");
    const updateTier = () => setTier(detectTier());
    mqDesktop.addEventListener("change", updateTier);
    mqTablet.addEventListener("change", updateTier);
    return () => {
      mqDesktop.removeEventListener("change", updateTier);
      mqTablet.removeEventListener("change", updateTier);
    };
  });

  // Maintain DOM order matching visual order so keyboard Tab navigation stays intuitive
  const orderedInstances = createMemo<WidgetInstance[]>(() => {
    const active = interaction();
    const cols = gridColumns();
    const step = gridStep();
    const list = board.state.instances.map((inst) => {
      const preview = active?.previewRects.get(inst.id);
      if (preview) {
        return { ...inst, x: preview.x, y: preview.y, w: preview.w, h: preview.h };
      }
      // Gracefully clamp visual coordinates if user reduced gridColumns below an existing widget's right edge
      const clamped = clampGridRect(
        { id: inst.id, x: inst.x, y: inst.y, w: inst.w, h: inst.h },
        cols,
        step,
      );
      return { ...inst, x: clamped.x, y: clamped.y, w: clamped.w, h: clamped.h };
    });
    return effectiveTier() === "mobile" ? sortForMobile(list) : sortForDesktop(list);
  });

  const mobileOrderIds = createMemo(() =>
    sortForMobile(board.state.instances).map((i) => i.id),
  );

  function computeGridMetrics(): { colPitch: number; rowPitch: number; cols: number; step: GridStep } {
    const cols = gridColumns();
    const step = gridStep();
    const width = gridEl?.clientWidth ?? 1200;
    // Double-resolution track count = cols * 2
    const halfTracks = cols * 2;
    const halfColWidth = (width - GRID_GAP_PX * (halfTracks - 1)) / halfTracks;
    const fullColPitch = (halfColWidth + GRID_GAP_PX) * 2;
    const fullRowPitch = (HALF_ROW_PX + GRID_GAP_PX) * 2;
    return {
      colPitch: Math.max(24, fullColPitch),
      rowPitch: fullRowPitch,
      cols,
      step,
    };
  }

  function startPointerInteraction(
    e: PointerEvent,
    instance: WidgetInstance,
    mode: "drag" | "resize",
    edge?: "e" | "s" | "se",
  ): void {
    if (!board.state.editMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const target = e.currentTarget as HTMLElement | null;
    target?.setPointerCapture?.(e.pointerId);

    const manifest = board.getRegistryEntry(instance.widgetId)?.manifest;
    const metrics = computeGridMetrics();
    const minW = Math.min(manifest?.defaultSize.minW ?? 1, metrics.cols);
    const minH = manifest?.defaultSize.minH ?? 1;

    const originRect = clampGridRect(
      {
        id: instance.id,
        x: instance.x,
        y: instance.y,
        w: instance.w,
        h: instance.h,
        minW,
        minH,
      },
      metrics.cols,
      metrics.step,
    );

    const initialMap = new Map<string, GridRect>();
    for (const item of board.state.instances) {
      const itemManifest = board.getRegistryEntry(item.widgetId)?.manifest;
      initialMap.set(
        item.id,
        clampGridRect(
          {
            id: item.id,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
            minW: Math.min(itemManifest?.defaultSize.minW ?? 1, metrics.cols),
            minH: itemManifest?.defaultSize.minH ?? 1,
          },
          metrics.cols,
          metrics.step,
        ),
      );
    }

    setInteraction({
      mode,
      edge,
      instanceId: instance.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originRect,
      colPitch: metrics.colPitch,
      rowPitch: metrics.rowPitch,
      cols: metrics.cols,
      step: metrics.step,
      previewRects: initialMap,
      targetRect: originRect,
    });

    const onPointerMove = (moveEvent: PointerEvent) => {
      const current = interaction();
      if (!current) return;

      const deltaCols = snapToStep(
        (moveEvent.clientX - current.startClientX) / current.colPitch,
        current.step,
      );
      const deltaRows = snapToStep(
        (moveEvent.clientY - current.startClientY) / current.rowPitch,
        current.step,
      );

      let candidate: GridRect;
      if (current.mode === "drag") {
        candidate = clampGridRect(
          {
            ...current.originRect,
            x: current.originRect.x + deltaCols,
            y: current.originRect.y + deltaRows,
          },
          current.cols,
          current.step,
        );
      } else {
        const nextW =
          current.edge === "e" || current.edge === "se"
            ? current.originRect.w + deltaCols
            : current.originRect.w;
        const nextH =
          current.edge === "s" || current.edge === "se"
            ? current.originRect.h + deltaRows
            : current.originRect.h;

        candidate = clampGridRect(
          {
            ...current.originRect,
            w: Math.min(nextW, current.cols - current.originRect.x),
            h: nextH,
          },
          current.cols,
          current.step,
        );
      }

      const baseRects: GridRect[] = board.state.instances.map((item) => {
        if (item.id === current.instanceId) return candidate;
        const m = board.getRegistryEntry(item.widgetId)?.manifest;
        return {
          id: item.id,
          x: item.x,
          y: item.y,
          w: item.w,
          h: item.h,
          minW: Math.min(m?.defaultSize.minW ?? 1, current.cols),
          minH: m?.defaultSize.minH ?? 1,
        };
      });

      const resolved = resolveCollisions(baseRects, current.instanceId, current.cols, current.step);
      const nextMap = new Map(resolved.map((r) => [r.id, r]));
      const nextTarget = nextMap.get(current.instanceId) ?? candidate;

      setInteraction({
        ...current,
        previewRects: nextMap,
        targetRect: nextTarget,
      });
    };

    const cleanupListeners = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onEscape);
    };

    const onPointerUp = () => {
      const finished = interaction();
      cleanupListeners();
      setInteraction(null);
      if (!finished) return;

      const patches: LayoutItemPatch[] = board.state.instances.map((item) => {
        const rect = finished.previewRects.get(item.id);
        return {
          id: item.id,
          x: rect ? rect.x : item.x,
          y: rect ? rect.y : item.y,
          w: rect ? rect.w : item.w,
          h: rect ? rect.h : item.h,
          mobileOrder: item.mobileOrder,
        };
      });
      void board.commitLayout(patches);
    };

    const onCancel = () => {
      cleanupListeners();
      setInteraction(null);
    };

    const onEscape = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") {
        onCancel();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onEscape);
  }

  function cellStyle(instance: WidgetInstance): JSX.CSSProperties {
    const t = effectiveTier();
    if (t === "desktop") {
      const colStart = Math.round(instance.x * 2) + 1;
      const colSpan = Math.max(1, Math.round(instance.w * 2));
      const rowStart = Math.round(instance.y * 2) + 1;
      const rowSpan = Math.max(1, Math.round(instance.h * 2));
      return {
        "grid-column": `${colStart} / span ${colSpan}`,
        "grid-row": `${rowStart} / span ${rowSpan}`,
      };
    }
    if (t === "tablet") {
      const spanW = Math.min(6, Math.max(2, Math.round((instance.w / gridColumns()) * 6)));
      return {
        "grid-column": `span ${spanW}`,
        "grid-row": `span ${Math.max(1, Math.round(instance.h))}`,
      };
    }
    return {
      "min-block-size": `${Math.max(1, instance.h) * 64}px`,
    };
  }

  const ghostStyle = (): JSX.CSSProperties | undefined => {
    const active = interaction();
    if (!active || effectiveTier() !== "desktop") return undefined;
    const r = active.targetRect;
    return {
      "grid-column": `${Math.round(r.x * 2) + 1} / span ${Math.max(1, Math.round(r.w * 2))}`,
      "grid-row": `${Math.round(r.y * 2) + 1} / span ${Math.max(1, Math.round(r.h * 2))}`,
    };
  };

  return (
    <Show
      when={!board.state.loading}
      fallback={
        <div class="w-full max-w-6xl mx-auto py-16 text-center">
          <span class="text-xs text-tertiary">Loading board...</span>
        </div>
      }
    >
      <Show
        when={orderedInstances().length > 0}
        fallback={
          <div class="w-full max-w-md mx-auto my-auto py-16">
            <section class="bb-panel p-6 text-center">
              <h1 class="text-sm font-semibold text-main">Your board is empty</h1>
              <p class="text-xs text-secondary mt-1.5 mb-5">
                Choose a starter preset or add individual widgets to build your startpage.
              </p>
              <Show
                when={app.state.auth?.authenticated}
                fallback={
                  <button
                    type="button"
                    class="bb-btn-primary"
                    onClick={() => app.openLoginModal()}
                  >
                    Sign in to customize
                  </button>
                }
              >
                <div class="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    class="bb-btn-primary"
                    onClick={() => {
                      board.setEditMode(true);
                      board.openPicker();
                    }}
                  >
                    Add widget
                  </button>
                  <button
                    type="button"
                    class="bb-btn"
                    onClick={() => void board.applyPreset("minimal")}
                  >
                    Minimal Startpage
                  </button>
                  <button
                    type="button"
                    class="bb-btn"
                    onClick={() => void board.applyPreset("blom-suite")}
                  >
                    Blom Suite Dashboard
                  </button>
                </div>
              </Show>
            </section>
          </div>
        }
      >
        <div
          ref={(el) => (gridEl = el)}
          class={["bb-bento-grid", { "bb-bento-grid--mobile-preview": isMobilePreview() }]}
          style={{ "--grid-cols": String(gridColumns()) }}
        >
          <Show when={ghostStyle()}>
            {(style) => <div class="bb-grid-ghost" style={style()} aria-hidden="true" />}
          </Show>

          <For each={orderedInstances()}>
            {(instance) => {
              const isDragging = () => interaction()?.instanceId === instance.id;
              const mobileIdx = () => mobileOrderIds().indexOf(instance.id);
              return (
                <div
                  class={[
                    "bb-grid-cell",
                    {
                      "is-editing": board.state.editMode,
                      "is-dragging": isDragging(),
                    },
                  ]}
                  style={cellStyle(instance)}
                >
                  <WidgetHost
                    instance={instance}
                    manifest={board.getRegistryEntry(instance.widgetId)?.manifest}
                    editMode={board.state.editMode}
                    mobilePreview={effectiveTier() === "mobile"}
                    mobileIndex={mobileIdx()}
                    isDragging={isDragging()}
                    isFirstMobile={mobileIdx() <= 0}
                    isLastMobile={mobileIdx() === mobileOrderIds().length - 1}
                    onStartDrag={(e) => {
                      if (effectiveTier() === "desktop") {
                        startPointerInteraction(e, instance, "drag");
                      }
                    }}
                    onStartResize={(e, edge) => {
                      if (effectiveTier() === "desktop") {
                        startPointerInteraction(e, instance, "resize", edge);
                      }
                    }}
                  />
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </Show>
  );
};
