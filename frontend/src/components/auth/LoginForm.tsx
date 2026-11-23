import { createSignal, onSettled, Show, type Component } from "solid-js";
import { attachDeferredValidation } from "../../lib/formValidation";
import { useApp } from "../../stores/appStore";

export interface LoginFormProps {
  idPrefix: string;
  autofocusUsername?: boolean;
  onSuccess?: () => void;
}

export const LoginForm: Component<LoginFormProps> = (props) => {
  const app = useApp();
  const [username, setUsername] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [showPassword, setShowPassword] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);

  let formEl: HTMLFormElement | undefined;

  onSettled(() => {
    if (!formEl) return;
    return attachDeferredValidation(formEl);
  });

  async function handleSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!formEl?.reportValidity()) return;

    setSubmitting(true);
    setErrorMessage(null);
    try {
      await app.submitLogin({
        username: username().trim(),
        password: password(),
      });
      setPassword("");
      props.onSuccess?.();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form ref={(el) => (formEl = el)} onSubmit={handleSubmit} class="flex flex-col gap-4">
      <Show when={errorMessage()}>
        {(msg) => (
          <div role="alert" class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger">
            {msg()}
          </div>
        )}
      </Show>

      <div class="bb-field">
        <label for={`${props.idPrefix}-username`} class="block text-xs font-medium text-secondary mb-1.5">
          Username
        </label>
        <input
          id={`${props.idPrefix}-username`}
          name="username"
          type="text"
          class="bb-input"
          autocomplete="username"
          spellcheck={false}
          {...({ autocorrect: "off", autocapitalize: "none", enterkeyhint: "next" } as Record<string, string>)}
          required
          autofocus={props.autofocusUsername}
          data-error={`${props.idPrefix}-username-error`}
          value={username()}
          onInput={(e) => setUsername(e.currentTarget.value)}
        />
        <div id={`${props.idPrefix}-username-error`} class="bb-error-msg">
          Error: Enter your admin username.
        </div>
      </div>

      <div class="bb-field">
        <div class="flex items-center justify-between mb-1.5">
          <label for={`${props.idPrefix}-password`} class="block text-xs font-medium text-secondary">
            Password
          </label>
          <button
            type="button"
            class="font-mono-bb text-[11px] text-tertiary hover:text-primary transition-colors"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-pressed={showPassword() ? "true" : "false"}
          >
            {showPassword() ? "[hide]" : "[show]"}
          </button>
        </div>
        <input
          id={`${props.idPrefix}-password`}
          name="password"
          type={showPassword() ? "text" : "password"}
          class="bb-input"
          autocomplete="current-password"
          {...({ enterkeyhint: "done" } as Record<string, string>)}
          required
          data-error={`${props.idPrefix}-password-error`}
          value={password()}
          onInput={(e) => setPassword(e.currentTarget.value)}
        />
        <div id={`${props.idPrefix}-password-error`} class="bb-error-msg">
          Error: Enter your admin password.
        </div>
      </div>

      <button type="submit" disabled={submitting()} class="bb-btn-primary w-full py-2.5 mt-1">
        {submitting() ? "Signing in..." : "Sign In"}
      </button>

      <p class="text-[11px] text-tertiary leading-relaxed">
        Password recovery: <code>npm run auth:reset -- --reset-password</code>
      </p>
    </form>
  );
};
