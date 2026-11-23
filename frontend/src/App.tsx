import { Errored, Match, Switch, type Component } from "solid-js";
import { SecureLockView } from "./components/auth/SecureLockView";
import { OnboardingView } from "./components/onboarding/OnboardingView";
import { AppShell } from "./components/shell/AppShell";
import { AppProvider, useApp } from "./stores/appStore";

const AppRouter: Component = () => {
  const app = useApp();

  return (
    <Switch fallback={<AppShell />}>
      <Match when={app.state.loading}>
        <main class="min-h-screen bg-canvas flex items-center justify-center p-6">
          <span class="bb-mono-label">LOADING // BLOMBOARD</span>
        </main>
      </Match>
      <Match when={app.state.error}>
        <main class="min-h-screen bg-canvas bb-canvas-grid flex items-center justify-center p-6">
          <section class="w-full max-w-md bg-surface border border-line border-t-2 border-t-[var(--danger)] p-6">
            <span class="bb-mono-label text-danger block">ERROR // CONNECTION</span>
            <h1 class="text-sm font-bold text-main mt-1 mb-2">Unable to reach backend</h1>
            <p class="text-xs text-secondary mb-4">{app.state.error}</p>
            <button type="button" onClick={() => void app.refreshAll()} class="bb-btn-primary">
              Retry
            </button>
          </section>
        </main>
      </Match>
      <Match when={app.state.auth && !app.state.auth.onboarded}>
        <OnboardingView />
      </Match>
      <Match when={app.state.auth && app.state.auth.secureMode && !app.state.auth.authenticated}>
        <SecureLockView />
      </Match>
    </Switch>
  );
};

export const App: Component = () => {
  return (
    <Errored
      fallback={(err, reset) => (
        <main class="min-h-screen bg-canvas bb-canvas-grid flex items-center justify-center p-6">
          <section class="w-full max-w-md bg-surface border border-line border-t-2 border-t-[var(--danger)] p-6">
            <span class="bb-mono-label text-danger block">ERROR // RUNTIME</span>
            <h1 class="text-sm font-bold text-main mt-1 mb-2">Application error</h1>
            <p class="mb-4 text-xs text-secondary">
              <code>{String(err())}</code>
            </p>
            <button type="button" onClick={reset} class="bb-btn-primary">
              Try Again
            </button>
          </section>
        </main>
      )}
    >
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </Errored>
  );
};
