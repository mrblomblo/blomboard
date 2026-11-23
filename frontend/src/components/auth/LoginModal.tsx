import { createEffect, onSettled, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { LoginForm } from "./LoginForm";

export const LoginModal: Component = () => {
  const app = useApp();
  let dialogEl: HTMLDialogElement | undefined;

  createEffect(
    () => app.state.loginModalOpen,
    (isOpen) => {
      if (!dialogEl) return;
      if (isOpen && !dialogEl.open) {
        dialogEl.showModal();
      } else if (!isOpen && dialogEl.open) {
        dialogEl.close();
      }
    },
  );

  onSettled(() => {
    if (!dialogEl) return;
    const dialog = dialogEl;

    const handleClose = () => {
      dialog.returnValue = "";
      if (app.state.loginModalOpen) {
        app.closeLoginModal();
      }
    };

    dialog.addEventListener("close", handleClose);

    // Fallback for browsers without native <dialog closedby="any"> support
    let removeOutsideListeners: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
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

  return (
    <dialog
      ref={(el) => (dialogEl = el)}
      class="bb-dialog"
      aria-labelledby="login-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div class="flex items-center justify-between border-b border-line px-5 py-3">
        <div>
          <span class="bb-mono-label block">AUTH // ADMIN</span>
          <h1 id="login-dialog-title" class="text-sm font-bold text-main mt-0.5">
            Sign in to edit board
          </h1>
        </div>
        <button
          type="button"
          aria-label="Close sign in dialog"
          class="bb-btn-ghost px-2 py-1 font-mono-bb text-[11px]"
          onClick={() => dialogEl?.close()}
        >
          ESC
        </button>
      </div>
      <div class="p-5">
        <LoginForm idPrefix="modal-login" autofocusUsername={true} />
      </div>
    </dialog>
  );
};
