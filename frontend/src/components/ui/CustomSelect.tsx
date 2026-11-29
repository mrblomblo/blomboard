import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show, type Component } from "solid-js";

export interface CustomSelectOption {
  value: string;
  label: string;
  description?: string;
  hint?: string;
}

export interface CustomSelectProps {
  id?: string;
  value: string;
  options: readonly CustomSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  class?: string;
}

export const CustomSelect: Component<CustomSelectProps> = (props) => {
  const [open, setOpen] = createSignal(false);
  const [highlightIdx, setHighlightIdx] = createSignal(0);
  const [menuStyle, setMenuStyle] = createSignal<JSX.CSSProperties>({});

  let triggerEl: HTMLButtonElement | undefined;
  let menuEl: HTMLUListElement | undefined;
  const listboxId = `bb-select-list-${Math.random().toString(36).slice(2, 9)}`;

  const selectedOption = createMemo(() =>
    props.options.find((opt) => opt.value === props.value),
  );

  function computeMenuPosition(): void {
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const hasDescriptions = props.options.some((o) => Boolean(o.description));
    const rowHeight = hasDescriptions ? 52 : 36;
    const estimatedHeight = Math.min(260, props.options.length * rowHeight + 12);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    setMenuStyle({
      position: "fixed",
      left: `${rect.left}px`,
      width: `${Math.max(rect.width, 140)}px`,
      ...(openUpward
        ? { bottom: `${window.innerHeight - rect.top + 4}px` }
        : { top: `${rect.bottom + 4}px` }),
    });
  }

  function openMenu(): void {
    if (props.disabled) return;
    const currentIdx = props.options.findIndex((o) => o.value === props.value);
    setHighlightIdx(currentIdx >= 0 ? currentIdx : 0);
    computeMenuPosition();
    setOpen(true);
  }

  function closeMenu(refocusTrigger = false): void {
    setOpen(false);
    if (refocusTrigger) {
      triggerEl?.focus();
    }
  }

  function selectOption(opt: CustomSelectOption): void {
    props.onChange(opt.value);
    closeMenu(true);
  }

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return;

      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as Node | null;
        if (!target) return;
        if (triggerEl?.contains(target) || menuEl?.contains(target)) return;
        closeMenu(false);
      };

      const onReposition = () => computeMenuPosition();

      window.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("resize", onReposition);
      window.addEventListener("scroll", onReposition, true);

      return () => {
        window.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("resize", onReposition);
        window.removeEventListener("scroll", onReposition, true);
      };
    },
  );

  onSettled(() => {
    return () => setOpen(false);
  });

  function handleKeyDown(e: KeyboardEvent): void {
    if (props.disabled) return;
    const opts = props.options;
    if (opts.length === 0) return;

    if (!open()) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % opts.length);
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + opts.length) % opts.length);
      return;
    }

    if (e.key === "Home") {
      e.preventDefault();
      setHighlightIdx(0);
      return;
    }

    if (e.key === "End") {
      e.preventDefault();
      setHighlightIdx(opts.length - 1);
      return;
    }

    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const chosen = opts[highlightIdx()];
      if (chosen) selectOption(chosen);
      return;
    }

    if (e.key === "Tab") {
      closeMenu(false);
      return;
    }

    // Simple first-letter typeahead
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const char = e.key.toLowerCase();
      const matchIdx = opts.findIndex((o) => o.label.toLowerCase().startsWith(char));
      if (matchIdx >= 0) {
        setHighlightIdx(matchIdx);
      }
    }
  }

  return (
    <div class={["bb-custom-select", props.class].filter(Boolean).join(" ")}>
      <button
        ref={(el) => (triggerEl = el)}
        id={props.id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={listboxId}
        aria-label={props.ariaLabel}
        disabled={props.disabled}
        class={["bb-custom-select-trigger", { "is-open": open() }]}
        onClick={() => (open() ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span class="truncate">
          {selectedOption()?.label ?? props.placeholder ?? "Select..."}
        </span>
        <svg
          class={["bb-custom-select-chevron", { "is-open": open() }]}
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.5 4.25L6 7.75L9.5 4.25"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <Show when={open()}>
        <ul
          ref={(el) => (menuEl = el)}
          id={listboxId}
          role="listbox"
          class="bb-custom-select-menu"
          style={menuStyle()}
        >
          <For each={props.options}>
            {(opt, idx) => {
              const isSelected = () => opt.value === props.value;
              const isHighlighted = () => idx() === highlightIdx();
              return (
                <li
                  role="option"
                  aria-selected={isSelected() ? "true" : "false"}
                  class={[
                    "bb-custom-select-option",
                    {
                      "is-selected": isSelected(),
                      "is-highlighted": isHighlighted(),
                    },
                  ]}
                  onMouseEnter={() => setHighlightIdx(idx())}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectOption(opt);
                  }}
                >
                  <div class="min-w-0 flex-1 flex flex-col">
                    <span class="truncate">{opt.label}</span>
                    <Show when={opt.description}>
                      <span class="text-[11px] font-normal text-tertiary leading-snug mt-0.5">
                        {opt.description}
                      </span>
                    </Show>
                  </div>
                  <span class="flex items-center gap-2 shrink-0">
                    <Show when={opt.hint}>
                      <span class="text-[11px] text-tertiary font-mono-bb truncate max-w-[96px]">
                        {opt.hint}
                      </span>
                    </Show>
                    <Show when={isSelected()}>
                      <span class="text-primary text-xs font-bold" aria-hidden="true">
                        ✓
                      </span>
                    </Show>
                  </span>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </div>
  );
};
