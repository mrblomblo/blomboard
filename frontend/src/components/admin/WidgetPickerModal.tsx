import { createMemo, createSignal, For, type Component } from "solid-js";
import { useBoard } from "../../stores/boardStore";
import { Dialog } from "../ui/Dialog";

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "core", label: "Core" },
  { id: "blom-suite", label: "Blom Suite" },
  { id: "utilities", label: "Utilities" },
  { id: "custom", label: "Custom" },
] as const;

export const WidgetPickerModal: Component = () => {
  const board = useBoard();
  const [category, setCategory] = createSignal<string>("all");
  const [query, setQuery] = createSignal("");
  const [busyId, setBusyId] = createSignal<string | null>(null);

  const filteredWidgets = createMemo(() => {
    const cat = category();
    const q = query().trim().toLowerCase();
    return board.state.registry.filter((entry) => {
      if (!entry.enabled) return false;
      if (cat !== "all" && entry.manifest.category !== cat) return false;
      if (!q) return true;
      return (
        entry.manifest.name.toLowerCase().includes(q) ||
        entry.manifest.id.toLowerCase().includes(q) ||
        entry.manifest.description.toLowerCase().includes(q)
      );
    });
  });

  async function handleAdd(widgetId: string): Promise<void> {
    setBusyId(widgetId);
    try {
      await board.addWidget({ widgetId });
      board.closePicker();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog
      open={board.state.pickerOpen}
      onClose={() => board.closePicker()}
      title="Add widget"
      size="lg"
      closeOnBackdrop={true}
      headerExtra={
        <button
          type="button"
          class="bb-btn py-1 px-2.5 text-xs"
          onClick={() => {
            board.closePicker();
            board.openSettings("widgets");
          }}
        >
          Manage / create custom
        </button>
      }
    >
      <div class="flex flex-col gap-4">
        <div class="flex flex-col sm:flex-row gap-2.5">
          <input
            type="search"
            class="bb-input flex-1"
            placeholder="Filter widgets..."
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <div class="flex flex-wrap gap-1">
            <For each={CATEGORIES}>
              {(cat) => (
                <button
                  type="button"
                  class={[
                    "bb-btn py-1.5 px-2.5 text-xs",
                    { "border-primary text-primary bg-surface-light": category() === cat.id },
                  ]}
                  onClick={() => setCategory(cat.id)}
                >
                  {cat.label}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <For
            each={filteredWidgets()}
            fallback={
              <div class="col-span-full border border-line bg-canvas p-6 text-center text-xs text-secondary rounded-control">
                No widgets match that filter.
              </div>
            }
          >
            {(entry) => (
              <article class="border border-line bg-canvas p-3.5 rounded-control flex flex-col justify-between gap-3">
                <div>
                  <div class="flex items-start justify-between gap-2">
                    <h3 class="text-xs font-semibold text-main">{entry.manifest.name}</h3>
                    <span class="font-mono-bb text-[11px] text-tertiary shrink-0">
                      {entry.manifest.defaultSize.w}×{entry.manifest.defaultSize.h}
                    </span>
                  </div>
                  <p class="text-xs text-secondary mt-1">{entry.manifest.description}</p>
                </div>

                <div class="flex items-center justify-between gap-2 pt-2 border-t border-line">
                  <span class="text-[11px] text-tertiary capitalize">{entry.manifest.category}</span>
                  <button
                    type="button"
                    disabled={busyId() !== null}
                    class="bb-btn-primary py-1.5 px-3 text-xs"
                    onClick={() => void handleAdd(entry.id)}
                  >
                    {busyId() === entry.id ? "Adding..." : "Add"}
                  </button>
                </div>
              </article>
            )}
          </For>
        </div>
      </div>
    </Dialog>
  );
};
