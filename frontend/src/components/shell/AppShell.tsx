import { onSettled, Show, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { BoardProvider, useBoard } from "../../stores/boardStore";
import { StartpageProvider } from "../../stores/startpageStore";
import { SettingsModal } from "../admin/SettingsModal";
import { WidgetPickerModal } from "../admin/WidgetPickerModal";
import { WidgetSettingsModal } from "../admin/WidgetSettingsModal";
import { LoginModal } from "../auth/LoginModal";
import { BentoGrid } from "../grid/BentoGrid";
import { BookmarkEditorModal } from "../widgets/BookmarkEditorModal";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

const BoardWorkspace: Component = () => {
  const app = useApp();
  const board = useBoard();

  onSettled(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (
        app.state.loginModalOpen ||
        board.state.pickerOpen ||
        board.state.settingsOpen ||
        board.state.editingInstanceId !== null
      ) {
        return;
      }

      if (e.key === "e" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (app.state.auth?.authenticated) {
          e.preventDefault();
          board.toggleEditMode();
        }
        return;
      }

      if (board.state.editMode && (e.ctrlKey || e.metaKey)) {
        const lower = e.key.toLowerCase();
        if (lower === "z" && !e.shiftKey) {
          e.preventDefault();
          void board.undo();
        } else if ((lower === "z" && e.shiftKey) || lower === "y") {
          e.preventDefault();
          void board.redo();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div
      class={[
        "relative min-h-dvh bg-canvas text-main flex flex-col",
        { "bb-canvas-grid": board.state.editMode },
      ]}
    >
      {/* Edit Mode floating popover toolbar */}
      <Show when={board.state.editMode}>
        <header class="fixed top-3 left-1/2 -translate-x-1/2 z-40 px-3 pointer-events-none max-w-full">
          <div class="bb-panel px-3 py-2 flex flex-wrap items-center gap-2 shadow-lg pointer-events-auto">
            <span class="text-xs font-semibold text-main mr-1">Editing layout</span>
            <button
              type="button"
              class="bb-btn-primary py-1.5 px-3 text-xs"
              onClick={() => board.openPicker()}
            >
              Add widget
            </button>
            <div class="flex items-center gap-1 border-l border-line pl-2" role="group" aria-label="Layout preview">
              <button
                type="button"
                class={[
                  "bb-btn py-1.5 px-2.5 text-xs",
                  !board.state.mobilePreview ? "border-primary text-primary bg-surface-light" : "",
                ]}
                onClick={() => board.setMobilePreview(false)}
              >
                Desktop
              </button>
              <button
                type="button"
                class={[
                  "bb-btn py-1.5 px-2.5 text-xs",
                  board.state.mobilePreview ? "border-primary text-primary bg-surface-light" : "",
                ]}
                title="Preview and reorder single-column mobile layout"
                onClick={() => board.setMobilePreview(true)}
              >
                Mobile
              </button>
            </div>
            <div class="flex items-center gap-1 border-l border-line pl-2">
              <button
                type="button"
                disabled={board.state.undoStack.length === 0 || board.state.saving}
                class="bb-btn py-1.5 px-2.5 text-xs"
                title="Undo layout change (Ctrl+Z)"
                onClick={() => void board.undo()}
              >
                Undo
              </button>
              <button
                type="button"
                disabled={board.state.redoStack.length === 0 || board.state.saving}
                class="bb-btn py-1.5 px-2.5 text-xs"
                title="Redo layout change (Ctrl+Shift+Z)"
                onClick={() => void board.redo()}
              >
                Redo
              </button>
            </div>
            <Show when={board.state.saving}>
              <span class="text-xs text-tertiary">Saving...</span>
            </Show>
            <button
              type="button"
              class="bb-btn py-1.5 px-3 text-xs ml-1"
              onClick={() => board.setEditMode(false)}
            >
              Done
            </button>
          </div>
        </header>
      </Show>

      {/* Main Bento Grid canvas */}
      <main class="flex-1 flex flex-col px-4 sm:px-6 pt-8 pb-20">
        <Show when={board.state.error}>
          {(msg) => (
            <div
              role="alert"
              class="mb-4 w-full max-w-4xl mx-auto border border-danger border-l-2 bg-surface px-4 py-2.5 text-xs text-danger rounded-control"
            >
              {msg()}
            </div>
          )}
        </Show>

        <BentoGrid />
      </main>

      {/* Minimal bottom-right corner rail: only Edit and Settings (or Sign in) */}
      <div class="fixed bottom-4 right-4 z-30">
        <nav class="bb-dock" aria-label="Board controls">
          <Show
            when={app.state.auth?.authenticated}
            fallback={
              <Show when={!app.state.auth?.demoMode}>
                <button
                  type="button"
                  class="bb-dock-item"
                  onClick={() => app.openLoginModal()}
                >
                  Sign in
                </button>
              </Show>
            }
          >
            <button
              type="button"
              class={["bb-dock-item", { "is-active": board.state.editMode }]}
              onClick={() => board.toggleEditMode()}
            >
              {board.state.editMode ? "Done" : "Edit"}
            </button>
            <button
              type="button"
              class={["bb-dock-item", { "is-active": board.state.settingsOpen }]}
              onClick={() => board.openSettings()}
            >
              Settings
            </button>
          </Show>
        </nav>
      </div>

      <LoginModal />
      <SettingsModal />
      <WidgetPickerModal />
      <WidgetSettingsModal />
      <BookmarkEditorModal />
    </div>
  );
};

export const AppShell: Component = () => {
  return (
    <BoardProvider>
      <StartpageProvider>
        <BoardWorkspace />
      </StartpageProvider>
    </BoardProvider>
  );
};
