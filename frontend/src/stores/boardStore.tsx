import {
  sortForDesktop,
  type CreateCustomPresetRequest,
  type CreateWidgetInstance,
  type CustomPresetSummary,
  type LayoutItemPatch,
  type LayoutPreset,
  type UpdateCustomPresetRequest,
  type UpdateWidgetInstance,
  type WidgetInstance,
  type WidgetRegistryEntry,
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

export type LayoutSnapshot = LayoutItemPatch[];

export interface BoardState {
  loading: boolean;
  saving: boolean;
  error: string | null;
  layoutPreset: LayoutPreset;
  instances: WidgetInstance[];
  registry: WidgetRegistryEntry[];
  editMode: boolean;
  mobilePreview: boolean;
  pickerOpen: boolean;
  settingsOpen: boolean;
  settingsInitialTab: string | null;
  editingInstanceId: string | null;
  undoStack: LayoutSnapshot[];
  redoStack: LayoutSnapshot[];
}

export interface BoardContextValue {
  state: BoardState;
  loadBoard(): Promise<void>;
  setRegistry(widgets: WidgetRegistryEntry[]): void;
  setEditMode(value: boolean): void;
  toggleEditMode(): void;
  setMobilePreview(value: boolean): void;
  openPicker(): void;
  closePicker(): void;
  openSettings(initialTab?: string): void;
  closeSettings(): void;
  openInstanceSettings(instanceId: string): void;
  closeInstanceSettings(): void;
  addWidget(payload: CreateWidgetInstance): Promise<WidgetInstance>;
  updateInstance(id: string, patch: UpdateWidgetInstance): Promise<WidgetInstance>;
  deleteInstance(id: string): Promise<void>;
  duplicateInstance(id: string): Promise<WidgetInstance>;
  commitLayout(nextItems: LayoutItemPatch[]): Promise<void>;
  applyPreset(preset: LayoutPreset): Promise<void>;
  applyCustomPreset(id: string): Promise<CustomPresetSummary>;
  saveCustomPreset(payload: CreateCustomPresetRequest): Promise<CustomPresetSummary>;
  updateCustomPreset(id: string, patch: UpdateCustomPresetRequest): Promise<CustomPresetSummary>;
  deleteCustomPreset(id: string): Promise<void>;
  moveMobileOrder(id: string, direction: -1 | 1): Promise<void>;
  syncMobileOrderFromDesktop(): Promise<void>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  getRegistryEntry(widgetId: string): WidgetRegistryEntry | undefined;
}

const BoardContext = createContext<BoardContextValue>();

export function useBoard(): BoardContextValue {
  return useContext(BoardContext);
}

function snapshotLayout(instances: readonly WidgetInstance[]): LayoutSnapshot {
  return instances.map((i) => ({
    id: i.id,
    x: i.x,
    y: i.y,
    w: i.w,
    h: i.h,
    mobileOrder: i.mobileOrder,
  }));
}

function layoutsEqual(a: LayoutSnapshot, b: LayoutSnapshot): boolean {
  if (a.length !== b.length) return false;
  const mapA = new Map(a.map((item) => [item.id, item]));
  for (const item of b) {
    const prev = mapA.get(item.id);
    if (
      !prev ||
      prev.x !== item.x ||
      prev.y !== item.y ||
      prev.w !== item.w ||
      prev.h !== item.h ||
      prev.mobileOrder !== item.mobileOrder
    ) {
      return false;
    }
  }
  return true;
}

export const BoardProvider: ParentComponent = (props) => {
  const app = useApp();

  const [state, setState] = createStore<BoardState>({
    loading: true,
    saving: false,
    error: null,
    layoutPreset: "minimal",
    instances: [],
    registry: [],
    editMode: false,
    mobilePreview: false,
    pickerOpen: false,
    settingsOpen: false,
    settingsInitialTab: null,
    editingInstanceId: null,
    undoStack: [],
    redoStack: [],
  });

  async function loadBoard(): Promise<void> {
    setState((s) => {
      s.error = null;
    });
    try {
      const boardRes = await api.getBoard();
      setState((s) => {
        s.layoutPreset = boardRes.layoutPreset;
        s.instances = boardRes.instances;
        s.registry = boardRes.registry;
      });

      if (!app.state.auth?.authenticated) {
        setState((s) => {
          s.editMode = false;
          s.mobilePreview = false;
          s.pickerOpen = false;
          s.settingsOpen = false;
          s.editingInstanceId = null;
        });
      }
    } catch (err) {
      setState((s) => {
        s.error = err instanceof Error ? err.message : "Failed to load board.";
      });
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
        void loadBoard();
      }
    },
  );

  function setEditMode(value: boolean): void {
    if (value && !app.state.auth?.authenticated) {
      app.openLoginModal();
      return;
    }
    setState((s) => {
      s.editMode = value;
      if (!value) {
        s.mobilePreview = false;
        s.pickerOpen = false;
        s.editingInstanceId = null;
      }
    });
  }

  function toggleEditMode(): void {
    setEditMode(!state.editMode);
  }

  function setMobilePreview(value: boolean): void {
    setState((s) => {
      s.mobilePreview = value;
    });
  }

  async function addWidget(payload: CreateWidgetInstance): Promise<WidgetInstance> {
    setState((s) => {
      s.saving = true;
      s.error = null;
    });
    try {
      const res = await api.createWidgetInstance(payload);
      setState((s) => {
        s.instances = res.instances;
      });
      return res.instance;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to add widget.";
      setState((s) => {
        s.error = msg;
      });
      throw err;
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function updateInstance(
    id: string,
    patch: UpdateWidgetInstance,
  ): Promise<WidgetInstance> {
    setState((s) => {
      s.saving = true;
      s.error = null;
    });
    try {
      const res = await api.updateWidgetInstance(id, patch);
      setState((s) => {
        const idx = s.instances.findIndex((i) => i.id === id);
        if (idx >= 0) {
          s.instances[idx] = res.instance;
        }
      });
      return res.instance;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update widget.";
      setState((s) => {
        s.error = msg;
      });
      throw err;
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function deleteInstance(id: string): Promise<void> {
    setState((s) => {
      s.saving = true;
      s.error = null;
    });
    try {
      await api.deleteWidgetInstance(id);
      setState((s) => {
        s.instances = s.instances.filter((i) => i.id !== id);
        if (s.editingInstanceId === id) {
          s.editingInstanceId = null;
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete widget.";
      setState((s) => {
        s.error = msg;
      });
      throw err;
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function duplicateInstance(id: string): Promise<WidgetInstance> {
    setState((s) => {
      s.saving = true;
      s.error = null;
    });
    try {
      const res = await api.duplicateWidgetInstance(id);
      setState((s) => {
        s.instances = [...s.instances, res.instance];
      });
      return res.instance;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to duplicate widget.";
      setState((s) => {
        s.error = msg;
      });
      throw err;
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function commitLayout(nextItems: LayoutItemPatch[]): Promise<void> {
    const prevSnapshot = snapshotLayout(state.instances);
    if (layoutsEqual(prevSnapshot, nextItems)) return;

    const patchById = new Map(nextItems.map((p) => [p.id, p]));
    setState((s) => {
      s.saving = true;
      s.error = null;
      s.undoStack = [...s.undoStack.slice(-24), prevSnapshot];
      s.redoStack = [];
      for (const inst of s.instances) {
        const p = patchById.get(inst.id);
        if (p) {
          inst.x = p.x;
          inst.y = p.y;
          inst.w = p.w;
          inst.h = p.h;
          if (p.mobileOrder !== undefined) {
            inst.mobileOrder = p.mobileOrder;
          }
        }
      }
    });

    try {
      const res = await api.updateBoardLayout({ items: nextItems });
      setState((s) => {
        s.instances = res.instances;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save layout.";
      setState((s) => {
        s.error = msg;
      });
      await loadBoard();
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function undo(): Promise<void> {
    if (state.undoStack.length === 0) return;
    const target = state.undoStack[state.undoStack.length - 1]!;
    const current = snapshotLayout(state.instances);

    setState((s) => {
      s.saving = true;
      s.undoStack = s.undoStack.slice(0, -1);
      s.redoStack = [...s.redoStack.slice(-24), current];
    });

    try {
      const res = await api.updateBoardLayout({ items: target });
      setState((s) => {
        s.instances = res.instances;
      });
    } catch (err) {
      setState((s) => {
        s.error = err instanceof Error ? err.message : "Undo failed.";
      });
      await loadBoard();
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function redo(): Promise<void> {
    if (state.redoStack.length === 0) return;
    const target = state.redoStack[state.redoStack.length - 1]!;
    const current = snapshotLayout(state.instances);

    setState((s) => {
      s.saving = true;
      s.redoStack = s.redoStack.slice(0, -1);
      s.undoStack = [...s.undoStack.slice(-24), current];
    });

    try {
      const res = await api.updateBoardLayout({ items: target });
      setState((s) => {
        s.instances = res.instances;
      });
    } catch (err) {
      setState((s) => {
        s.error = err instanceof Error ? err.message : "Redo failed.";
      });
      await loadBoard();
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function moveMobileOrder(id: string, direction: -1 | 1): Promise<void> {
    const sorted = [...state.instances].sort(
      (a, b) => a.mobileOrder - b.mobileOrder || a.y - b.y || a.x - b.x || a.id.localeCompare(b.id),
    );
    const idx = sorted.findIndex((i) => i.id === id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;

    const reordered = [...sorted];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved!);

    const patch: LayoutItemPatch[] = reordered.map((item, order) => ({
      id: item.id,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
      mobileOrder: order,
    }));

    await commitLayout(patch);
  }

  async function syncMobileOrderFromDesktop(): Promise<void> {
    const ordered = sortForDesktop(state.instances);
    const patch: LayoutItemPatch[] = ordered.map((item, order) => ({
      id: item.id,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
      mobileOrder: order,
    }));
    await commitLayout(patch);
  }

  async function applyPreset(preset: LayoutPreset): Promise<void> {
    setState((s) => {
      s.saving = true;
      s.error = null;
    });
    try {
      const res = await api.applyLayoutPreset(preset);
      setState((s) => {
        s.layoutPreset = res.layoutPreset;
        s.instances = res.instances;
        s.undoStack = [];
        s.redoStack = [];
        s.editingInstanceId = null;
      });
      await app.refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to apply layout preset.";
      setState((s) => {
        s.error = msg;
      });
      throw err;
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function applyCustomPreset(id: string): Promise<CustomPresetSummary> {
    setState((s) => {
      s.saving = true;
      s.error = null;
    });
    try {
      const res = await api.applyCustomPreset(id);
      setState((s) => {
        s.instances = res.instances;
        s.undoStack = [];
        s.redoStack = [];
        s.editingInstanceId = null;
      });
      await app.refreshAll();
      return res.preset;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to apply saved preset.";
      setState((s) => {
        s.error = msg;
      });
      throw err;
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function saveCustomPreset(
    payload: CreateCustomPresetRequest,
  ): Promise<CustomPresetSummary> {
    const res = await api.createCustomPreset(payload);
    return res.preset;
  }

  async function updateCustomPreset(
    id: string,
    patch: UpdateCustomPresetRequest,
  ): Promise<CustomPresetSummary> {
    const res = await api.updateCustomPreset(id, patch);
    return res.preset;
  }

  async function deleteCustomPreset(id: string): Promise<void> {
    await api.deleteCustomPreset(id);
  }

  function getRegistryEntry(widgetId: string): WidgetRegistryEntry | undefined {
    return state.registry.find((entry) => entry.id === widgetId);
  }

  function setRegistry(widgets: WidgetRegistryEntry[]): void {
    const validIds = new Set(widgets.map((w) => w.id));
    setState((s) => {
      s.registry = widgets;
      s.instances = s.instances.filter((inst) => validIds.has(inst.widgetId));
    });
  }

  const value: BoardContextValue = {
    state,
    loadBoard,
    setRegistry,
    setEditMode,
    toggleEditMode,
    setMobilePreview,
    openPicker: () => setState((s) => { s.pickerOpen = true; }),
    closePicker: () => setState((s) => { s.pickerOpen = false; }),
    openSettings: (initialTab) =>
      setState((s) => {
        s.settingsInitialTab = initialTab ?? null;
        s.settingsOpen = true;
      }),
    closeSettings: () =>
      setState((s) => {
        s.settingsOpen = false;
        s.settingsInitialTab = null;
      }),
    openInstanceSettings: (instanceId) => setState((s) => { s.editingInstanceId = instanceId; }),
    closeInstanceSettings: () => setState((s) => { s.editingInstanceId = null; }),
    addWidget,
    updateInstance,
    deleteInstance,
    duplicateInstance,
    commitLayout,
    applyPreset,
    applyCustomPreset,
    saveCustomPreset,
    updateCustomPreset,
    deleteCustomPreset,
    moveMobileOrder,
    syncMobileOrderFromDesktop,
    undo,
    redo,
    getRegistryEntry,
  };

  return <BoardContext value={value}>{props.children}</BoardContext>;
};
