import type { Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { LoginForm } from "./LoginForm";

export const SecureLockView: Component = () => {
  const app = useApp();

  return (
    <main class="min-h-dvh bg-canvas flex items-center justify-center p-6">
      <section class="w-full max-w-sm bb-panel">
        <div class="border-b border-line px-6 py-4">
          <h1 class="text-base font-semibold text-main">
            {app.state.auth?.siteTitle ?? "Blomboard"}
          </h1>
          <p class="mt-1 text-xs text-secondary">
            Sign in to view this board.
          </p>
        </div>
        <div class="p-6">
          <LoginForm idPrefix="secure-login" autofocusUsername={true} />
        </div>
      </section>
    </main>
  );
};
