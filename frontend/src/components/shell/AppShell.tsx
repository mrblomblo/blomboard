import type { ColorMode } from "@blomboard/shared";
import { createSignal, For, onSettled, Show, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { LoginModal } from "../auth/LoginModal";

const COLOR_MODE_CYCLE: ColorMode[] = ["auto", "dark", "light"];

export const AppShell: Component = () => {
  const app = useApp();
  const [busyAction, setBusyAction] = createSignal(false);
  const [feedback, setFeedback] = createSignal<string | null>(null);
  const [themeTrayOpen, setThemeTrayOpen] = createSignal(false);
  const [now, setNow] = createSignal(new Date());

  onSettled(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  });

  const formattedTime = () =>
    now().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

  const formattedDate = () =>
    now().toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });

  async function cycleColorMode(): Promise<void> {
    if (!app.state.auth?.authenticated) {
      app.openLoginModal();
      return;
    }
    const current = app.state.settings.colorMode;
    const next = COLOR_MODE_CYCLE[(COLOR_MODE_CYCLE.indexOf(current) + 1) % COLOR_MODE_CYCLE.length];
    setBusyAction(true);
    setFeedback(null);
    try {
      await app.updateSettings({ colorMode: next });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to update color mode.");
    } finally {
      setBusyAction(false);
    }
  }

  async function selectTheme(themeId: string): Promise<void> {
    if (!app.state.auth?.authenticated) {
      app.openLoginModal();
      return;
    }
    const theme = app.state.themes.find((t) => t.id === themeId);
    if (!theme) return;

    setBusyAction(true);
    setFeedback(null);
    try {
      await app.updateSettings(
        theme.mode === "dark"
          ? { darkThemeId: theme.id, colorMode: "dark" }
          : { lightThemeId: theme.id, colorMode: "light" },
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to switch theme.");
    } finally {
      setBusyAction(false);
    }
  }

  async function toggleSecureMode(): Promise<void> {
    if (!app.state.auth?.authenticated) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await app.updateSettings({ secureMode: !app.state.settings.secureMode });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to toggle Secure Mode.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSignOut(): Promise<void> {
    setBusyAction(true);
    setFeedback(null);
    try {
      await app.signOut();
      setThemeTrayOpen(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Sign out failed.");
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div class="relative min-h-screen bg-canvas text-main flex flex-col">
      {/* Quiet top-left board signature (no heavy navbar) */}
      <div class="fixed top-4 left-4 z-20 flex items-center gap-2 select-none pointer-events-none">
        <span class="inline-block w-2 h-2 bg-[var(--primary-color)]" />
        <span class="font-mono-bb text-[11px] tracking-wider uppercase text-secondary">
          {app.state.settings.siteTitle}
        </span>
        <Show when={app.state.auth?.demoMode}>
          <span class="font-mono-bb text-[10px] px-1.5 py-0.5 border border-primary text-primary">
            DEMO
          </span>
        </Show>
      </div>

      {/* Full-viewport startpage / board canvas */}
      <main class="flex-1 flex flex-col items-center justify-center px-6 py-16">
        <Show when={feedback()}>
          {(msg) => (
            <div role="alert" class="mb-6 w-full max-w-xl border border-danger border-l-2 bg-surface px-4 py-2.5 text-xs text-danger">
              {msg()}
            </div>
          )}
        </Show>

        {/* Clean frameless startpage hero preview (will become core.clock + grid widgets in Phase 2/3) */}
        <div class="w-full max-w-2xl flex flex-col items-center text-center">
          <div class="font-mono-bb text-5xl sm:text-6xl font-medium tracking-tight text-main tabular-nums">
            {formattedTime()}
          </div>
          <div class="mt-2 text-xs tracking-wide text-secondary uppercase font-mono-bb">
            {formattedDate()}
          </div>

          <div class="mt-10 w-full border border-line bg-surface p-5 text-left">
            <div class="flex items-center justify-between border-b border-line pb-2.5 mb-4">
              <span class="bb-mono-label text-primary">CANVAS // PHASE 1 READY</span>
              <span class="bb-mono-label">PRESET: {app.state.settings.layoutPreset}</span>
            </div>

            <div class="grid grid-cols-3 gap-px bg-[var(--border)] border border-line font-mono-bb text-xs">
              <div class="bg-canvas p-3">
                <div class="text-[10px] text-tertiary">ACCESS</div>
                <div class="mt-1 text-main">
                  {app.state.auth?.authenticated ? "ADMIN" : "VIEW ONLY"}
                </div>
              </div>
              <div class="bg-canvas p-3">
                <div class="text-[10px] text-tertiary">SECURE MODE</div>
                <div class="mt-1 text-main">
                  {app.state.settings.secureMode ? "ON" : "OFF"}
                </div>
              </div>
              <div class="bg-canvas p-3">
                <div class="text-[10px] text-tertiary">NEXT</div>
                <div class="mt-1 text-primary">BENTO GRID</div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Bottom-right docked corner control rail */}
      <div class="fixed bottom-4 right-4 z-30 flex flex-col items-end gap-2">
        <Show when={themeTrayOpen()}>
          <div class="bg-surface border border-line p-2.5 flex flex-col gap-2 min-w-80">
            <div class="flex items-center justify-between border-b border-line pb-1.5">
              <span class="bb-mono-label">PALETTE</span>
              <button
                type="button"
                disabled={busyAction()}
                onClick={() => void cycleColorMode()}
                class="font-mono-bb text-[10px] text-primary hover:underline"
              >
                MODE: {app.state.settings.colorMode.toUpperCase()}
              </button>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <For each={app.state.themes}>
                {(theme) => (
                  <button
                    type="button"
                    disabled={busyAction()}
                    onClick={() => void selectTheme(theme.id)}
                    class={[
                      "flex items-center gap-2 border px-2 py-1.5 text-left text-[11px] transition-colors",
                      {
                        "border-primary bg-surface-light text-main":
                          (app.state.settings.colorMode === "dark" &&
                            app.state.settings.darkThemeId === theme.id) ||
                          (app.state.settings.colorMode === "light" &&
                            app.state.settings.lightThemeId === theme.id),
                        "border-line bg-canvas text-secondary hover:text-main hover:border-[var(--text-tertiary)]":
                          !(
                            (app.state.settings.colorMode === "dark" &&
                              app.state.settings.darkThemeId === theme.id) ||
                            (app.state.settings.colorMode === "light" &&
                              app.state.settings.lightThemeId === theme.id)
                          ),
                      },
                    ]}
                  >
                    <span
                      class="inline-block w-2.5 h-2.5 shrink-0 border border-line"
                      style={{ "background-color": theme.variables.primaryColor }}
                    />
                    <span class="truncate">{theme.name}</span>
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>

        <nav class="bb-dock" aria-label="Board controls">
          <button
            type="button"
            class={["bb-dock-item", { "is-active": themeTrayOpen() }]}
            onClick={() => setThemeTrayOpen((open) => !open)}
          >
            THEME
          </button>

          <Show
            when={app.state.auth?.authenticated}
            fallback={
              <Show when={!app.state.auth?.demoMode}>
                <button
                  type="button"
                  class="bb-dock-item is-accent"
                  onClick={() => app.openLoginModal()}
                >
                  ADMIN
                </button>
              </Show>
            }
          >
            <button
              type="button"
              disabled={busyAction()}
              class={["bb-dock-item", { "is-active": app.state.settings.secureMode }]}
              onClick={() => void toggleSecureMode()}
            >
              SECURE:{app.state.settings.secureMode ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              disabled={busyAction()}
              class="bb-dock-item"
              onClick={() => void handleSignOut()}
            >
              SIGN OUT
            </button>
          </Show>
        </nav>
      </div>

      <LoginModal />
    </div>
  );
};
