import {
  DEFAULT_KEYBINDINGS,
  type Keybindings,
  type ShortcutAction,
} from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, onCleanup, Show, type Component } from "solid-js";
import {
  eventToShortcut,
  findShortcutConflicts,
  SHORTCUT_METADATA,
} from "../../lib/shortcuts";
import { useApp } from "../../stores/appStore";

export const KeybindingsTab: Component = () => {
  const app = useApp();

  const [draft, setDraft] = createSignal<Keybindings>({ ...app.state.settings.keybindings });
  const [recordingAction, setRecordingAction] = createSignal<ShortcutAction | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);

  createEffect(
    () => app.state.settings.keybindings,
    (kb) => {
      setDraft({ ...kb });
    },
  );

  const conflicts = createMemo(() => findShortcutConflicts(draft()));
  const hasConflicts = createMemo(() => Object.keys(conflicts()).length > 0);

  const isDirty = createMemo(() => {
    const current = app.state.settings.keybindings;
    const next = draft();
    return SHORTCUT_METADATA.some((m) => (current[m.id] ?? "") !== (next[m.id] ?? ""));
  });

  function stopRecording(): void {
    setRecordingAction(null);
  }

  createEffect(
    () => recordingAction(),
    (activeAction) => {
      if (!activeAction) return;

      const onKeyDown = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();

        if (e.key === "Escape") {
          stopRecording();
          return;
        }
        if (e.key === "Backspace" || e.key === "Delete") {
          setDraft((prev) => ({ ...prev, [activeAction]: "" }));
          stopRecording();
          return;
        }

        const combo = eventToShortcut(e);
        if (!combo) return;
        setDraft((prev) => ({ ...prev, [activeAction]: combo }));
        stopRecording();
      };

      window.addEventListener("keydown", onKeyDown, true);
      onCleanup(() => window.removeEventListener("keydown", onKeyDown, true));
    },
  );

  async function handleSave(): Promise<void> {
    if (hasConflicts()) {
      setError("Resolve duplicate keyboard shortcuts before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await app.updateSettings({ keybindings: draft() });
      setNotice("Keyboard shortcuts saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save shortcuts.");
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDefaults(): Promise<void> {
    setSaving(true);
    setError(null);
    setNotice(null);
    stopRecording();
    try {
      const defaults = { ...DEFAULT_KEYBINDINGS };
      setDraft(defaults);
      await app.updateSettings({ keybindings: defaults });
      setNotice("Keyboard shortcuts reset to defaults.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset shortcuts.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-secondary">
          Click <strong>Record</strong> on any action and press your desired key combination. Press{" "}
          <kbd class="font-mono-bb px-1 py-0.5 border border-line rounded-sm bg-canvas text-[11px]">
            Esc
          </kbd>{" "}
          to cancel or{" "}
          <kbd class="font-mono-bb px-1 py-0.5 border border-line rounded-sm bg-canvas text-[11px]">
            Backspace
          </kbd>{" "}
          to disable a shortcut.
        </p>
      </div>

      <Show when={error()}>
        {(msg) => (
          <div
            role="alert"
            class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger rounded-control"
          >
            {msg()}
          </div>
        )}
      </Show>

      <Show when={notice()}>
        {(msg) => (
          <div
            role="status"
            class="border border-primary border-l-2 bg-canvas px-3 py-2 text-xs text-main rounded-control"
          >
            {msg()}
          </div>
        )}
      </Show>

      <div class="flex flex-col gap-2">
        <For each={SHORTCUT_METADATA}>
          {(item) => {
            const isRec = () => recordingAction() === item.id;
            const combo = () => draft()[item.id] ?? "";
            const conflictList = () => conflicts()[item.id] ?? [];

            return (
              <div
                class={[
                  "border bg-canvas rounded-control p-3 flex flex-wrap items-center justify-between gap-3",
                  conflictList().length > 0 ? "border-danger" : "border-line",
                ]}
              >
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="text-xs font-medium text-main">{item.label}</span>
                    <Show when={item.adminOnly}>
                      <span class="text-[10px] px-1.5 py-0.5 rounded-sm border border-line text-tertiary">
                        Admin
                      </span>
                    </Show>
                  </div>
                  <p class="text-[11px] text-secondary mt-0.5">{item.description}</p>
                  <Show when={conflictList().length > 0}>
                    <p class="text-[11px] text-danger mt-1">
                      Conflicts with:{" "}
                      {conflictList()
                        .map((id) => SHORTCUT_METADATA.find((m) => m.id === id)?.label ?? id)
                        .join(", ")}
                    </p>
                  </Show>
                </div>

                <div class="flex items-center gap-2 shrink-0">
                  <kbd
                    class={[
                      "font-mono-bb text-xs px-2.5 py-1 rounded-control border min-w-[76px] text-center",
                      isRec()
                        ? "border-primary text-primary bg-surface-light"
                        : combo()
                          ? "border-line text-main bg-surface-light"
                          : "border-line text-tertiary bg-canvas",
                    ]}
                  >
                    {isRec() ? "Press keys..." : combo() || "Unbound"}
                  </kbd>
                  <button
                    type="button"
                    class={[
                      "bb-btn py-1 px-2.5 text-xs",
                      isRec() ? "border-primary text-primary" : "",
                    ]}
                    onClick={() => setRecordingAction(isRec() ? null : item.id)}
                  >
                    {isRec() ? "Cancel" : "Record"}
                  </button>
                  <Show when={combo()}>
                    <button
                      type="button"
                      class="bb-btn-ghost py-1 px-2 text-xs text-tertiary hover:text-danger"
                      title="Clear shortcut"
                      onClick={() => setDraft((prev) => ({ ...prev, [item.id]: "" }))}
                    >
                      Clear
                    </button>
                  </Show>
                </div>
              </div>
            );
          }}
        </For>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <button
          type="button"
          disabled={saving()}
          class="bb-btn py-1.5 px-3 text-xs"
          onClick={() => void handleResetDefaults()}
        >
          Reset defaults
        </button>

        <button
          type="button"
          disabled={saving() || !isDirty() || hasConflicts()}
          class="bb-btn-primary py-1.5 px-4 text-xs"
          onClick={() => void handleSave()}
        >
          {saving() ? "Saving..." : "Save shortcuts"}
        </button>
      </div>
    </div>
  );
};
