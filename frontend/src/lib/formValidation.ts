type ValidatableControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const CONTROL_SELECTOR = "input, select, textarea";

let sharedAnnouncer: HTMLDivElement | null = null;
let announceTimer: ReturnType<typeof setTimeout> | undefined;
let announcedField: ValidatableControl | null = null;

function getAnnouncer(): HTMLDivElement {
  if (!sharedAnnouncer || !sharedAnnouncer.isConnected) {
    sharedAnnouncer = document.createElement("div");
    sharedAnnouncer.setAttribute("aria-live", "polite");
    sharedAnnouncer.className = "visually-hidden";
    document.body.append(sharedAnnouncer);
  }
  return sharedAnnouncer;
}

function linkError(el: ValidatableControl, shown: boolean): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length > 0) {
    el.setAttribute("aria-describedby", ids.join(" "));
  } else {
    el.removeAttribute("aria-describedby");
  }
}

function announceError(el: ValidatableControl): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const errorNode = document.getElementById(errorId);
  if (!errorNode) return;
  const labelText = el.labels?.[0]?.textContent?.trim();
  const message = errorNode.textContent?.replace(/\s+/g, " ").trim() ?? "";
  if (!message) return;

  const announcer = getAnnouncer();
  clearTimeout(announceTimer);
  announcer.textContent = "";
  announcedField = el;
  announceTimer = setTimeout(() => {
    announcer.textContent = labelText ? `${labelText}: ${message}` : message;
  }, 450);
}

function isControl(target: EventTarget | null): target is ValidatableControl {
  return target instanceof HTMLElement && target.matches(CONTROL_SELECTOR);
}

/**
 * Syncs aria-invalid and dynamic aria-describedby error links with CSS :user-invalid,
 * with a WeakMap fallback for browsers without :user-invalid support.
 */
export function attachDeferredValidation(form: HTMLFormElement): () => void {
  const supportsUserInvalid =
    typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("selector(:user-invalid)");
  const dirtyState = new WeakMap<ValidatableControl, { interacted: boolean; blurred: boolean }>();
  const flagged = new WeakSet<ValidatableControl>();
  const announced = new WeakSet<ValidatableControl>();

  const syncControl = (el: ValidatableControl, announce = false) => {
    let invalid: boolean;
    if (supportsUserInvalid) {
      invalid = el.matches(":user-invalid");
    } else {
      const state = dirtyState.get(el);
      const engaged = Boolean(state?.interacted && state?.blurred);
      invalid = engaged && !el.validity.valid;
      el.classList.toggle("user-invalid-fallback", invalid);
      el.classList.toggle("user-valid-fallback", engaged && el.validity.valid);
    }

    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute("aria-invalid", "true");
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute("aria-invalid") !== "true") {
      el.setAttribute("aria-invalid", "false");
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        if (sharedAnnouncer) sharedAnnouncer.textContent = "";
      }
    }
  };

  form.querySelectorAll<ValidatableControl>(CONTROL_SELECTOR).forEach((el) => {
    if (!el.hasAttribute("aria-invalid")) {
      el.setAttribute("aria-invalid", "false");
    }
  });

  const onBlur = (e: Event) => {
    if (!isControl(e.target)) return;
    const state = dirtyState.get(e.target) ?? { interacted: false, blurred: false };
    state.blurred = true;
    dirtyState.set(e.target, state);
    syncControl(e.target, true);
  };

  const onInput = (e: Event) => {
    if (!isControl(e.target)) return;
    const state = dirtyState.get(e.target) ?? { interacted: false, blurred: false };
    state.interacted = true;
    dirtyState.set(e.target, state);
    if (e.target.hasAttribute("aria-invalid")) {
      syncControl(e.target, false);
    }
  };

  const onChange = (e: Event) => {
    if (!isControl(e.target)) return;
    const state = dirtyState.get(e.target) ?? { interacted: false, blurred: false };
    state.interacted = true;
    dirtyState.set(e.target, state);
    syncControl(e.target, true);
  };

  const onInvalid = (e: Event) => {
    if (!isControl(e.target)) return;
    dirtyState.set(e.target, { interacted: true, blurred: true });
    announced.add(e.target);
    syncControl(e.target, false);
  };

  const onReset = () => {
    setTimeout(() => {
      form.querySelectorAll<ValidatableControl>(CONTROL_SELECTOR).forEach((el) => {
        dirtyState.delete(el);
        el.classList.remove("user-invalid-fallback", "user-valid-fallback");
        syncControl(el, false);
      });
    });
  };

  form.addEventListener("blur", onBlur, true);
  form.addEventListener("input", onInput);
  form.addEventListener("change", onChange, true);
  form.addEventListener("invalid", onInvalid, true);
  form.addEventListener("reset", onReset, true);

  return () => {
    form.removeEventListener("blur", onBlur, true);
    form.removeEventListener("input", onInput);
    form.removeEventListener("change", onChange, true);
    form.removeEventListener("invalid", onInvalid, true);
    form.removeEventListener("reset", onReset, true);
  };
}
