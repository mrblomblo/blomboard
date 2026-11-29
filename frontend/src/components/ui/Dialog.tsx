import type { JSX } from "@solidjs/web";
import { createEffect, onSettled, type ParentComponent } from "solid-js";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg" | "xl";
  headerExtra?: JSX.Element;
  closeOnBackdrop?: boolean;
}

export const Dialog: ParentComponent<DialogProps> = (props) => {
  let dialogEl: HTMLDialogElement | undefined;
  const titleId = `bb-dialog-title-${Math.random().toString(36).slice(2, 9)}`;

  createEffect(
    () => props.open,
    (isOpen) => {
      if (!dialogEl) return;
      if (isOpen && !dialogEl.open) {
        dialogEl.showModal();
      } else if (!isOpen && dialogEl.open) {
        dialogEl.close();
      }
    },
  );

  createEffect(
    () => Boolean(props.closeOnBackdrop),
    (allowBackdrop) => {
      if (!dialogEl) return;
      dialogEl.setAttribute("closedby", allowBackdrop ? "any" : "closerequest");
    },
  );

  onSettled(() => {
    if (!dialogEl) return;
    const dialog = dialogEl;

    const handleClose = () => {
      dialog.returnValue = "";
      if (props.open) {
        props.onClose();
      }
    };

    dialog.addEventListener("close", handleClose);

    // Fallback for browsers without native <dialog closedby> support
    let removeOutsideListeners: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = Boolean(props.closeOnBackdrop) && isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (props.closeOnBackdrop && pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      removeOutsideListeners = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      removeOutsideListeners?.();
    };
  });

  const sizeClass = () =>
    props.size === "xl"
      ? "bb-dialog bb-dialog--xl"
      : props.size === "lg"
        ? "bb-dialog bb-dialog--lg"
        : props.size === "md"
          ? "bb-dialog bb-dialog--md"
          : "bb-dialog";

  return (
    <dialog
      ref={(el) => (dialogEl = el)}
      class={sizeClass()}
      aria-labelledby={titleId}
      {...({ closedby: props.closeOnBackdrop ? "any" : "closerequest" } as Record<string, string>)}
    >
      <div class="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 shrink-0">
        <div class="min-w-0">
          <h2 id={titleId} class="text-sm font-semibold text-main truncate">
            {props.title}
          </h2>
          {props.subtitle && <p class="text-xs text-tertiary mt-0.5 truncate">{props.subtitle}</p>}
        </div>
        <div class="flex items-center gap-2 shrink-0">
          {props.headerExtra}
          <button
            type="button"
            aria-label={`Close ${props.title}`}
            class="bb-btn-ghost px-2 py-1 text-base leading-none"
            onClick={() => dialogEl?.close()}
          >
            ×
          </button>
        </div>
      </div>
      <div class="bb-dialog-body p-5">{props.children}</div>
    </dialog>
  );
};
