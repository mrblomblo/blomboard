import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  type LayoutPreset,
} from "@blomboard/shared";
import { createSignal, For, Match, onSettled, Show, Switch, type Component } from "solid-js";
import { attachDeferredValidation } from "../../lib/formValidation";
import { useApp } from "../../stores/appStore";

interface PresetOption {
  id: LayoutPreset;
  code: string;
  title: string;
  description: string;
}

const PRESETS: PresetOption[] = [
  {
    id: "minimal",
    code: "01",
    title: "Minimal Startpage",
    description: "Frameless clock, omnibox, and bookmarks centered on an open canvas.",
  },
  {
    id: "blom-suite",
    code: "02",
    title: "Blom Suite Board",
    description: "Startpage core paired with Blombooru, Blombook, Blombrain, and health widgets.",
  },
  {
    id: "blank",
    code: "03",
    title: "Blank Grid",
    description: "Empty 12-column canvas ready to place widgets from scratch.",
  },
];

const PresetWireframe: Component<{ preset: LayoutPreset }> = (props) => {
  return (
    <div class="border border-line bg-canvas p-3 h-40 rounded-control flex flex-col justify-between">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-medium text-secondary capitalize">{props.preset}</span>
        <span class="text-[11px] text-tertiary">12 columns</span>
      </div>

      <Switch>
        <Match when={props.preset === "minimal"}>
          <div class="flex flex-col items-center justify-center gap-2 my-auto px-4">
            <div class="h-3 w-20 bg-surface-light border border-line" />
            <div class="h-5 w-full bg-surface border border-primary" />
            <div class="grid grid-cols-4 gap-1.5 w-full mt-1">
              <div class="h-6 bg-surface border border-line" />
              <div class="h-6 bg-surface border border-line" />
              <div class="h-6 bg-surface border border-line" />
              <div class="h-6 bg-surface border border-line" />
            </div>
          </div>
        </Match>

        <Match when={props.preset === "blom-suite"}>
          <div class="grid grid-cols-12 gap-1.5 my-auto">
            <div class="col-span-4 h-5 bg-surface border border-line" />
            <div class="col-span-8 h-5 bg-surface border border-primary" />
            <div class="col-span-4 h-16 bg-surface border border-line" />
            <div class="col-span-5 h-16 bg-surface border border-line flex flex-col justify-end p-1">
              <div class="h-1.5 w-10 bg-surface-light" />
            </div>
            <div class="col-span-3 h-16 flex flex-col gap-1.5">
              <div class="flex-1 bg-surface border border-line" />
              <div class="flex-1 bg-surface border border-line" />
            </div>
          </div>
        </Match>

        <Match when={props.preset === "blank"}>
          <div class="grid grid-cols-6 gap-1.5 my-auto h-20">
            <div class="border border-dashed border-line" />
            <div class="border border-dashed border-line" />
            <div class="border border-dashed border-line" />
            <div class="border border-dashed border-line" />
            <div class="border border-dashed border-line" />
            <div class="border border-dashed border-line" />
          </div>
        </Match>
      </Switch>

      <div class="flex justify-end">
        <div class="h-2 w-12 bg-surface-light border border-line" />
      </div>
    </div>
  );
};

export const OnboardingView: Component = () => {
  const app = useApp();
  const [siteTitle, setSiteTitle] = createSignal("Blomboard");
  const [username, setUsername] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [showPassword, setShowPassword] = createSignal(false);
  const [layoutPreset, setLayoutPreset] = createSignal<LayoutPreset>("minimal");
  const [secureMode, setSecureMode] = createSignal(false);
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
      await app.submitOnboarding({
        siteTitle: siteTitle().trim() || "Blomboard",
        username: username().trim(),
        password: password(),
        secureMode: secureMode(),
        layoutPreset: layoutPreset(),
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to complete setup.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main class="min-h-screen bg-canvas bb-canvas-grid flex items-center justify-center p-4 sm:p-8">
      <div class="w-full max-w-4xl bg-surface border border-line grid md:grid-cols-[17rem_1fr]">
        {/* Left specification rail */}
        <aside class="border-b md:border-b-0 md:border-r border-line p-6 flex flex-col justify-between gap-6 bg-canvas/50">
          <div>
            <div class="flex items-center gap-2.5 mb-4">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="0" y="0" width="11" height="11" fill="var(--primary-color)" />
                <rect x="13" y="0" width="11" height="6" fill="var(--border)" />
                <rect x="13" y="8" width="11" height="16" fill="var(--primary-color)" opacity="0.45" />
                <rect x="0" y="13" width="11" height="11" fill="var(--border)" />
              </svg>
              <span class="font-mono-bb text-xs font-bold tracking-wider text-main uppercase">
                Blomboard
              </span>
            </div>

            <h1 class="text-xl font-bold text-main leading-snug">
              Initialize your board
            </h1>
            <p class="mt-2 text-xs text-secondary leading-relaxed">
              Configure your admin account and choose a starting canvas. Every element on the board is a widget you can move, resize, or strip back to minimal mode later.
            </p>
          </div>

          <div class="flex flex-col gap-4">
            <PresetWireframe preset={layoutPreset()} />

            <dl class="grid grid-cols-2 gap-px bg-[var(--border)] border border-line text-[11px] font-mono-bb">
              <div class="bg-surface p-2">
                <dt class="text-tertiary">STORAGE</dt>
                <dd class="text-main mt-0.5">SQLITE WAL</dd>
              </div>
              <div class="bg-surface p-2">
                <dt class="text-tertiary">AUTH</dt>
                <dd class="text-main mt-0.5">SINGLE ADMIN</dd>
              </div>
            </dl>
          </div>
        </aside>

        {/* Right setup form */}
        <form ref={(el) => (formEl = el)} onSubmit={handleSubmit} class="p-6 sm:p-8 flex flex-col gap-6">
          <Show when={errorMessage()}>
            {(msg) => (
              <div role="alert" class="border border-danger border-l-2 bg-canvas px-3 py-2 text-xs text-danger">
                {msg()}
              </div>
            )}
          </Show>

          {/* Section 1: Board & Admin */}
          <div class="flex flex-col gap-4">
            <div class="flex items-center justify-between border-b border-line pb-2">
              <span class="text-xs font-semibold text-main">Admin account</span>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div class="bb-field">
                <label for="onboard-site-title" class="block text-xs font-medium text-secondary mb-1">
                  Board Title
                </label>
                <span id="onboard-title-hint" class="block text-[11px] text-tertiary mb-1.5">
                  Shown in the browser tab.
                </span>
                <input
                  id="onboard-site-title"
                  name="siteTitle"
                  type="text"
                  class="bb-input"
                  {...({ enterkeyhint: "next" } as Record<string, string>)}
                  required
                  maxlength={60}
                  aria-describedby="onboard-title-hint"
                  data-error="onboard-title-error"
                  value={siteTitle()}
                  onInput={(e) => setSiteTitle(e.currentTarget.value)}
                />
                <div id="onboard-title-error" class="bb-error-msg">
                  Error: Enter a board title.
                </div>
              </div>

              <div class="bb-field">
                <label for="onboard-username" class="block text-xs font-medium text-secondary mb-1">
                  Admin Username
                </label>
                <span id="onboard-username-hint" class="block text-[11px] text-tertiary mb-1.5">
                  1 to {USERNAME_MAX_LENGTH} characters.
                </span>
                <input
                  id="onboard-username"
                  name="username"
                  type="text"
                  class="bb-input"
                  autocomplete="username"
                  spellcheck={false}
                  {...({ autocorrect: "off", autocapitalize: "none", enterkeyhint: "next" } as Record<string, string>)}
                  required
                  autofocus
                  maxlength={USERNAME_MAX_LENGTH}
                  aria-describedby="onboard-username-hint"
                  data-error="onboard-username-error"
                  value={username()}
                  onInput={(e) => setUsername(e.currentTarget.value)}
                />
                <div id="onboard-username-error" class="bb-error-msg">
                  Error: Enter an admin username (1 to {USERNAME_MAX_LENGTH} characters).
                </div>
              </div>
            </div>

            <div class="bb-field">
              <div class="flex items-center justify-between mb-1">
                <label for="onboard-password" class="block text-xs font-medium text-secondary">
                  Admin Password
                </label>
                <button
                  type="button"
                  class="text-xs text-tertiary hover:text-primary transition-colors"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword() ? "true" : "false"}
                >
                  {showPassword() ? "Hide" : "Show"}
                </button>
              </div>
              <span id="onboard-password-hint" class="block text-[11px] text-tertiary mb-1.5">
                {PASSWORD_MIN_LENGTH} to {PASSWORD_MAX_LENGTH} characters. Password managers and pasting are supported.
              </span>
              <input
                id="onboard-password"
                name="new-password"
                type={showPassword() ? "text" : "password"}
                class="bb-input"
                autocomplete="new-password"
                {...({ enterkeyhint: "done" } as Record<string, string>)}
                required
                minlength={PASSWORD_MIN_LENGTH}
                maxlength={PASSWORD_MAX_LENGTH}
                aria-describedby="onboard-password-hint"
                data-error="onboard-password-error"
                value={password()}
                onInput={(e) => setPassword(e.currentTarget.value)}
              />
              <div id="onboard-password-error" class="bb-error-msg">
                Error: Password must be between {PASSWORD_MIN_LENGTH} and {PASSWORD_MAX_LENGTH} characters.
              </div>
            </div>
          </div>

          {/* Section 2: Starting Layout */}
          <div class="flex flex-col gap-3">
            <div class="flex items-center justify-between border-b border-line pb-2">
              <span class="text-xs font-semibold text-main">Starting layout</span>
            </div>

            <fieldset>
              <legend class="sr-only">Starting Layout Preset</legend>
              <div class="grid gap-2 sm:grid-cols-3">
                <For each={PRESETS}>
                  {(preset) => (
                    <label
                      class={[
                        "block cursor-pointer border p-3 transition-colors",
                        {
                          "border-primary bg-surface-light border-t-2": layoutPreset() === preset.id,
                          "border-line bg-canvas hover:border-[var(--text-tertiary)]": layoutPreset() !== preset.id,
                        },
                      ]}
                    >
                      <input
                        type="radio"
                        name="layoutPreset"
                        value={preset.id}
                        class="sr-only"
                        checked={layoutPreset() === preset.id}
                        onChange={() => setLayoutPreset(preset.id)}
                      />
                      <span
                        class={[
                          "font-mono-bb text-[10px] block mb-1",
                          {
                            "text-primary": layoutPreset() === preset.id,
                            "text-tertiary": layoutPreset() !== preset.id,
                          },
                        ]}
                      >
                        {preset.code}
                      </span>
                      <span class="block text-xs font-bold text-main mb-1">{preset.title}</span>
                      <span class="block text-[11px] text-secondary leading-snug">
                        {preset.description}
                      </span>
                    </label>
                  )}
                </For>
              </div>
            </fieldset>
          </div>

          {/* Section 3: Access */}
          <div class="flex flex-col gap-3">
            <div class="flex items-center justify-between border-b border-line pb-2">
              <span class="text-xs font-semibold text-main">Access</span>
            </div>

            <label class="flex items-start gap-3 border border-line bg-canvas p-3 cursor-pointer hover:border-[var(--text-tertiary)] transition-colors">
              <input
                type="checkbox"
                name="secureMode"
                class="mt-0.5"
                checked={secureMode()}
                onChange={(e) => setSecureMode(e.currentTarget.checked)}
              />
              <span>
                <span class="block text-xs font-bold text-main">Require sign-in to view board (Secure Mode)</span>
                <span class="block text-[11px] text-secondary mt-0.5">
                  Leave unchecked for instant startpage viewing with Admin Mode protecting edits, settings, and widgets marked admin-only.
                </span>
              </span>
            </label>
          </div>

          <div class="pt-2 flex items-center justify-end border-t border-line">
            <button type="submit" disabled={submitting()} class="bb-btn-primary w-full sm:w-auto px-6 py-2.5">
              {submitting() ? "Initializing..." : "Create Admin & Launch Board"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
};
