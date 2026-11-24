import { Show, type Component } from "solid-js";
import type { CoreWidgetProps } from "./ClockWidget";

interface PlaceholderConfig {
  heading: string;
  description: string;
}

function createBlombookPlaceholder(copy: PlaceholderConfig): Component<CoreWidgetProps> {
  return (props) => {
    const baseUrl = () => {
      const raw = props.instance.config.baseUrl;
      return typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
    };
    const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
    const title = () => props.instance.titleOverride || props.manifest.name;

    return (
      <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
        <Show when={!frameless()}>
          <header class="bb-widget-header">
            <div class="bb-widget-title-group">
              <h2 class="bb-widget-title">{title()}</h2>
            </div>
            <span class="bb-ui-badge">Placeholder</span>
          </header>
        </Show>

        <div class="bb-widget-body flex flex-col justify-center">
          <div class="bb-ui-empty">
            <p class="bb-ui-empty-title">{copy.heading}</p>
            <p class="bb-ui-empty-desc">{copy.description}</p>
            <Show when={baseUrl()}>
              {(href) => (
                <a
                  href={href()}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="bb-btn mt-2 no-underline"
                >
                  Open Blombook
                </a>
              )}
            </Show>
          </div>
        </div>
      </article>
    );
  };
}

export const BlombookContinueWidget = createBlombookPlaceholder({
  heading: "Blombook integration pending",
  description: "Live reading progress will be enabled once Blombook exposes an authenticated API.",
});

export const BlombookLibraryWidget = createBlombookPlaceholder({
  heading: "Blombook integration pending",
  description: "Library counters will be enabled once Blombook exposes an authenticated API.",
});
