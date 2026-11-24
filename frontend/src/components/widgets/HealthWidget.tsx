import type { HealthCheckResult, HealthCheckTarget } from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, onSettled, Show, type Component } from "solid-js";
import { api } from "../../lib/api";
import type { CoreWidgetProps } from "./ClockWidget";

function parseTargets(rawText: string): HealthCheckTarget[] {
  return rawText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length >= 2) {
        return { name: parts[0] || parts[1]!, url: parts[1]! };
      }
      return { name: line.replace(/^https?:\/\//i, ""), url: line };
    })
    .filter((t) => t.url.length > 0);
}

export const HealthWidget: Component<CoreWidgetProps> = (props) => {
  const [results, setResults] = createSignal<HealthCheckResult[]>([]);
  const [checking, setChecking] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const cfg = () => props.instance.config;
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;
  const intervalSeconds = () => {
    const raw = cfg().intervalSeconds;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 10 && n <= 3600 ? n : 60;
  };

  const targets = createMemo<HealthCheckTarget[]>(() => {
    const raw = cfg().targetsText;
    const text = typeof raw === "string" ? raw : "";
    const parsed = parseTargets(text);
    return parsed.length > 0
      ? parsed
      : [{ name: "Blomboard", url: `${window.location.origin}/api/health` }];
  });

  async function runChecks(): Promise<void> {
    const list = targets();
    if (list.length === 0) return;
    setChecking(true);
    setError(null);
    try {
      const res = await api.checkHealth(list);
      setResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Health check failed.");
    } finally {
      setChecking(false);
    }
  }

  let intervalHandle: number | undefined;

  createEffect(
    () => ({ targetsKey: JSON.stringify(targets()), interval: intervalSeconds() }),
    ({ interval }) => {
      window.clearInterval(intervalHandle);
      void runChecks();
      intervalHandle = window.setInterval(() => void runChecks(), interval * 1000);
      return () => window.clearInterval(intervalHandle);
    },
  );

  onSettled(() => () => window.clearInterval(intervalHandle));

  return (
    <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
          </div>
          <button
            type="button"
            class="bb-ui-icon-btn"
            disabled={checking()}
            title="Check now"
            aria-label="Check services now"
            onClick={() => void runChecks()}
          >
            ↻
          </button>
        </header>
      </Show>

      <div class="bb-widget-body flex flex-col gap-2">
        <Show when={error()}>
          {(msg) => (
            <div class="bb-ui-error" role="alert">
              <p class="bb-ui-error-title">Check failed</p>
              <p class="bb-ui-error-msg">{msg()}</p>
            </div>
          )}
        </Show>

        <ul class="bb-ui-item-list bb-ui-item-list--compact">
          <For each={results()}>
            {(res) => {
              const isHttp = /^https?:\/\//i.test(res.url);
              const metaText = () => {
                if (res.status === "up") return res.latencyMs !== null ? `${res.latencyMs}ms` : "Up";
                if (res.status === "degraded") return res.error ?? "Degraded";
                return res.error ?? "Down";
              };
              const content = (
                <>
                  <span class="bb-ui-status">
                    <span class={`bb-ui-status-dot bb-ui-status-dot--${res.status}`} aria-hidden="true" />
                  </span>
                  <div class="bb-ui-item-main">
                    <span class="bb-ui-item-title">{res.name}</span>
                    <span class="bb-ui-item-subtitle">{res.url}</span>
                  </div>
                  <div class="bb-ui-item-aside">
                    <span class="bb-ui-item-meta">{metaText()}</span>
                  </div>
                </>
              );

              return (
                <li class="bb-ui-item-list-entry">
                  <Show
                    when={isHttp}
                    fallback={<div class="bb-ui-item-row">{content}</div>}
                  >
                    <a
                      href={res.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="bb-ui-item-row"
                    >
                      {content}
                    </a>
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
      </div>
    </article>
  );
};
