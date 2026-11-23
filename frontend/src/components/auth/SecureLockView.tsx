import type { Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { LoginForm } from "./LoginForm";

export const SecureLockView: Component = () => {
  const app = useApp();

  return (
    <main class="min-h-screen bg-canvas bb-canvas-grid flex items-center justify-center p-6">
      <section class="w-full max-w-sm bg-surface border border-line border-t-2 border-t-[var(--primary-color)]">
        <div class="border-b border-line px-6 py-4">
          <span class="bb-mono-label block text-primary">LOCKED // SECURE MODE</span>
          <h1 class="mt-1 text-lg font-bold text-main">
            {app.state.auth?.siteTitle ?? "Blomboard"}
          </h1>
          <p class="mt-1 text-xs text-secondary">
            Authentication is required to view this board.
          </p>
        </div>
        <div class="p-6">
          <LoginForm idPrefix="secure-login" autofocusUsername={true} />
        </div>
      </section>
    </main>
  );
};
