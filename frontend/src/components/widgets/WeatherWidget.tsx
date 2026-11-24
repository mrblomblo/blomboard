import type { WeatherPayload } from "@blomboard/shared";
import { createEffect, createMemo, createSignal, For, Match, Show, Switch, type Component } from "solid-js";
import { api } from "../../lib/api";
import { useApp } from "../../stores/appStore";
import { useBoard } from "../../stores/boardStore";
import type { CoreWidgetProps } from "./ClockWidget";

type WeatherKind =
  | "clear"
  | "partly-cloudy"
  | "cloudy"
  | "fog"
  | "rain"
  | "snow"
  | "thunder";

function classifyWmoCode(code: number): WeatherKind {
  if (code === 0) return "clear";
  if (code <= 2) return "partly-cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "thunder";
  return "cloudy";
}

function describeWmoCode(code: number): string {
  if (code === 0) return "Clear sky";
  if (code === 1) return "Mainly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code >= 85 && code <= 86) return "Snow showers";
  if (code >= 95) return "Thunderstorm";
  return "Cloudy";
}

function shortDayLabel(isoDate: string, idx: number): string {
  if (idx === 0) return "Today";
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

function formatSunTime(isoDateTime: string | undefined): string | null {
  if (!isoDateTime) return null;
  const match = isoDateTime.match(/T(\d{2}:\d{2})/);
  return match ? match[1]! : null;
}

const WeatherIcon: Component<{ code: number; isDay?: boolean; size?: number }> = (props) => {
  const kind = () => classifyWmoCode(props.code);
  const sz = () => props.size ?? 36;
  const day = () => props.isDay !== false;

  return (
    <svg
      viewBox="0 0 24 24"
      width={sz()}
      height={sz()}
      fill="none"
      stroke="currentColor"
      stroke-width="1.65"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="shrink-0"
      aria-hidden="true"
    >
      <Switch>
        <Match when={kind() === "clear" && day()}>
          <circle cx="12" cy="12" r="4.2" style={{ stroke: "var(--orange)" }} />
          <path
            d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"
            style={{ stroke: "var(--orange)" }}
          />
        </Match>

        <Match when={kind() === "clear" && !day()}>
          <path
            d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z"
            style={{ stroke: "var(--primary-color)" }}
          />
        </Match>

        <Match when={kind() === "partly-cloudy" && day()}>
          <circle cx="15.5" cy="8.5" r="3" style={{ stroke: "var(--orange)" }} />
          <path
            d="M15.5 3.3v1.2M20.7 8.5h-1.2M19.1 4.9l-.9.9M11.9 4.9l.9.9"
            style={{ stroke: "var(--orange)" }}
          />
          <path
            d="M7 18.5h8.2a3.3 3.3 0 0 0 .5-6.5 4.5 4.5 0 0 0-8.6 1.1A2.8 2.8 0 0 0 7 18.5Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
        </Match>

        <Match when={kind() === "partly-cloudy" && !day()}>
          <path
            d="M18.8 9.2A4.2 4.2 0 0 1 13.3 4a4.2 4.2 0 0 0 5.5 5.2Z"
            style={{ stroke: "var(--primary-color)" }}
          />
          <path
            d="M6.8 18.5h8.4a3.3 3.3 0 0 0 .5-6.5 4.5 4.5 0 0 0-8.6 1.1A2.8 2.8 0 0 0 6.8 18.5Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
        </Match>

        <Match when={kind() === "cloudy"}>
          <path
            d="M6.5 18h10a3.5 3.5 0 0 0 .6-6.9 5 5 0 0 0-9.6-1A3.3 3.3 0 0 0 6.5 18Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
        </Match>

        <Match when={kind() === "fog"}>
          <path
            d="M6.5 14h10.5a3 3 0 0 0 .4-6 4.4 4.4 0 0 0-8.4-.7A2.8 2.8 0 0 0 6.5 14Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
          <path d="M5 17.2h14M7 20h10" style={{ stroke: "var(--text-tertiary)" }} />
        </Match>

        <Match when={kind() === "rain"}>
          <path
            d="M6.5 14.2h10a3.3 3.3 0 0 0 .5-6.5 4.6 4.6 0 0 0-8.9-.8 3 3 0 0 0-1.6 7.3Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
          <path d="M8.5 17.2l-1 2.8M12.5 17.2l-1 2.8M16.5 17.2l-1 2.8" style={{ stroke: "var(--blue)" }} />
        </Match>

        <Match when={kind() === "snow"}>
          <path
            d="M6.5 14.2h10a3.3 3.3 0 0 0 .5-6.5 4.6 4.6 0 0 0-8.9-.8 3 3 0 0 0-1.6 7.3Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
          <circle cx="8.5" cy="18.2" r="0.8" fill="var(--blue)" stroke="none" />
          <circle cx="12" cy="19.5" r="0.8" fill="var(--blue)" stroke="none" />
          <circle cx="15.5" cy="18.2" r="0.8" fill="var(--blue)" stroke="none" />
        </Match>

        <Match when={kind() === "thunder"}>
          <path
            d="M6.5 14.2h10a3.3 3.3 0 0 0 .5-6.5 4.6 4.6 0 0 0-8.9-.8 3 3 0 0 0-1.6 7.3Z"
            style={{ stroke: "var(--text-secondary)" }}
          />
          <path d="M12.5 14.5l-2 3.5h2.5l-1.5 3.5" style={{ stroke: "var(--orange)" }} />
        </Match>
      </Switch>
    </svg>
  );
};

export const WeatherWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const board = useBoard();
  const [data, setData] = createSignal<WeatherPayload | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const cfg = () => props.instance.config;
  const location = () => {
    const raw = cfg().location;
    return typeof raw === "string" ? raw.trim() : "";
  };
  const units = (): "celsius" | "fahrenheit" =>
    cfg().units === "fahrenheit" ? "fahrenheit" : "celsius";
  const showForecast = () => cfg().showForecast !== false;
  const unitSymbol = () => (units() === "fahrenheit" ? "°F" : "°C");
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;

  async function loadWeather(): Promise<void> {
    if (!location()) return;
    setLoading(true);
    setError(null);
    try {
      const payload = await api.getWeather(location(), units());
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load weather.");
    } finally {
      setLoading(false);
    }
  }

  createEffect(
    () => ({ loc: location(), u: units() }),
    ({ loc }) => {
      if (loc) {
        void loadWeather();
      } else {
        setData(null);
        setError(null);
      }
    },
  );

  const forecastBounds = createMemo(() => {
    const days = data()?.daily ?? [];
    if (days.length === 0) return { min: 0, max: 1, span: 1 };
    let min = Infinity;
    let max = -Infinity;
    for (const d of days) {
      if (d.tempMin < min) min = d.tempMin;
      if (d.tempMax > max) max = d.tempMax;
    }
    const span = Math.max(1, max - min);
    return { min, max, span };
  });

  const metricCardClass = () =>
    [
      "flex flex-col justify-between gap-0.5 px-2.5 py-1.5 border border-line rounded-control min-w-0",
      frameless() ? "bg-surface" : "bg-surface-light",
    ].join(" ");

  return (
    <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
            <Show when={data()}>
              {(d) => (
                <span class="bb-widget-subtitle">
                  {d().locationName}
                  {d().country ? `, ${d().country}` : ""}
                </span>
              )}
            </Show>
          </div>
          <Show when={location()}>
            <button
              type="button"
              class="bb-ui-icon-btn"
              onClick={() => void loadWeather()}
              title="Refresh"
              aria-label="Refresh weather"
            >
              ↻
            </button>
          </Show>
        </header>
      </Show>

      <div
        class={[
          "bb-widget-body flex flex-col gap-3",
          showForecast() ? "justify-between" : "justify-center",
        ]}
      >
        <Show
          when={location()}
          fallback={
            <div class="bb-ui-empty">
              <p class="bb-ui-empty-title">Set a location</p>
              <p class="bb-ui-empty-desc">Enter a city name in widget options for live weather.</p>
              <Show when={app.state.auth?.authenticated}>
                <button
                  type="button"
                  class="bb-btn-primary mt-1"
                  onClick={() => board.openInstanceSettings(props.instance.id)}
                >
                  Open options
                </button>
              </Show>
            </div>
          }
        >
          <Show when={error()}>
            {(msg) => (
              <div class="bb-ui-error" role="alert">
                <p class="bb-ui-error-title">Weather unavailable</p>
                <p class="bb-ui-error-msg">{msg()}</p>
                <button type="button" class="bb-ui-btn" onClick={() => void loadWeather()}>
                  Retry
                </button>
              </div>
            )}
          </Show>

          <Show when={loading() && !data() && !error()}>
            <div class="bb-ui-skeleton" aria-busy="true">
              <div class="bb-ui-skeleton-block" />
              <div class="bb-ui-skeleton-block" />
            </div>
          </Show>

          <Show when={data()}>
            {(wx) => {
              const today = () => wx().daily[0];
              const fourthMetric = () => {
                const t = today();
                if (typeof t?.precipProb === "number") {
                  return { label: "Precip", value: `${t.precipProb}%` };
                }
                const sun = wx().current.isDay === false
                  ? formatSunTime(t?.sunrise)
                  : formatSunTime(t?.sunset);
                if (sun) {
                  return {
                    label: wx().current.isDay === false ? "Sunrise" : "Sunset",
                    value: sun,
                  };
                }
                return {
                  label: "Rain",
                  value: `${wx().current.precipitation ?? 0} mm`,
                };
              };

              return (
                <>
                  {/* Hero Current Conditions + Structured 2x2 Metrics */}
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                      <WeatherIcon
                        code={wx().current.weatherCode}
                        isDay={wx().current.isDay}
                        size={42}
                      />
                      <div class="min-w-0">
                        <div class="font-mono-bb text-3xl font-semibold text-main tabular-nums leading-none">
                          {wx().current.temp}
                          {unitSymbol()}
                        </div>
                        <div class="text-xs text-secondary mt-1 truncate">
                          {describeWmoCode(wx().current.weatherCode)}
                        </div>
                        <Show when={today()}>
                          {(t) => (
                            <div class="font-mono-bb text-[10px] text-tertiary tabular-nums mt-0.5 flex items-center gap-2">
                              <span>H {t().tempMax}°</span>
                              <span>L {t().tempMin}°</span>
                            </div>
                          )}
                        </Show>
                      </div>
                    </div>

                    <div class="grid grid-cols-2 gap-1.5 min-w-[160px] flex-1 max-w-[230px]">
                      <div class={metricCardClass()}>
                        <span class="text-[9px] uppercase tracking-wider text-tertiary">Feels</span>
                        <span class="font-mono-bb text-xs font-medium text-main tabular-nums">
                          {wx().current.feelsLike}
                          {unitSymbol()}
                        </span>
                      </div>
                      <div class={metricCardClass()}>
                        <span class="text-[9px] uppercase tracking-wider text-tertiary">Humidity</span>
                        <span class="font-mono-bb text-xs font-medium text-main tabular-nums">
                          {wx().current.humidity}%
                        </span>
                      </div>
                      <div class={metricCardClass()}>
                        <span class="text-[9px] uppercase tracking-wider text-tertiary">Wind</span>
                        <span class="font-mono-bb text-xs font-medium text-main tabular-nums">
                          {wx().current.windSpeed} km/h
                        </span>
                      </div>
                      <div class={metricCardClass()}>
                        <span class="text-[9px] uppercase tracking-wider text-tertiary">
                          {fourthMetric().label}
                        </span>
                        <span class="font-mono-bb text-xs font-medium text-main tabular-nums">
                          {fourthMetric().value}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Multi-day Forecast Strip */}
                  <Show when={showForecast()}>
                    <div class="grid grid-cols-5 gap-1.5 pt-2.5 border-t border-line">
                      <For each={wx().daily}>
                        {(day, idx) => {
                          const barStyle = () => {
                            const { min, span } = forecastBounds();
                            const leftPct = Math.max(0, Math.min(100, ((day.tempMin - min) / span) * 100));
                            const widthPct = Math.max(12, Math.min(100 - leftPct, ((day.tempMax - day.tempMin) / span) * 100));
                            return {
                              "margin-inline-start": `${leftPct}%`,
                              "inline-size": `${widthPct}%`,
                            };
                          };
                          return (
                            <div
                              class={[
                                "flex flex-col items-center justify-between gap-1 py-2 px-1.5 border border-line rounded-control text-center min-w-0",
                                frameless() ? "bg-surface" : "bg-surface-light",
                              ]}
                              title={describeWmoCode(day.weatherCode)}
                            >
                              <span class="text-[10px] font-medium text-secondary truncate max-w-full">
                                {shortDayLabel(day.date, idx())}
                              </span>
                              <WeatherIcon code={day.weatherCode} isDay={true} size={18} />
                              <div class="w-full h-1 bg-canvas border border-line rounded-sm-bb overflow-hidden">
                                <div
                                  class="h-full bg-primary rounded-sm-bb"
                                  style={barStyle()}
                                />
                              </div>
                              <div class="flex items-center justify-center gap-1 font-mono-bb text-[11px] tabular-nums">
                                <span class="font-semibold text-main">{day.tempMax}°</span>
                                <span class="text-tertiary">{day.tempMin}°</span>
                              </div>
                              <Show when={typeof day.precipProb === "number" && day.precipProb > 0}>
                                <span
                                  class="font-mono-bb text-[9px] tabular-nums leading-none"
                                  style={{ color: "var(--blue)" }}
                                >
                                  {day.precipProb}%
                                </span>
                              </Show>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                </>
              );
            }}
          </Show>
        </Show>
      </div>
    </article>
  );
};
