import type { WidgetInstance, WidgetManifest } from "@blomboard/shared";
import { createEffect, createMemo, createSignal, onSettled, Show, type Component } from "solid-js";
import { useApp } from "../../stores/appStore";

export interface CoreWidgetProps {
  instance: WidgetInstance;
  manifest: WidgetManifest;
}

type GreetingZone = "earlyMorning" | "morning" | "afternoon" | "evening" | "night";

const GREETING_POOLS: Record<GreetingZone, readonly string[]> = {
  earlyMorning: [
    "Good morning",
    "Rise and shine",
    "Fresh start",
    "Early start today",
    "Quiet morning",
    "Hope your morning is gentle",
    "Coffee time",
    "New day ahead",
  ],
  morning: [
    "Good morning",
    "Have a productive morning",
    "Hope your day is off to a good start",
    "Make today count",
    "Ready for the day",
    "Steady morning",
    "What's on the agenda?",
    "Good to see you",
  ],
  afternoon: [
    "Good afternoon",
    "Hope your afternoon is going smoothly",
    "Midday check-in",
    "Keep up the momentum",
    "Halfway through the day",
    "Take a breather if you need one",
    "Steady afternoon",
    "What's next?",
  ],
  evening: [
    "Good evening",
    "Time to wind down",
    "Hope today treated you well",
    "Cozy evening",
    "Unwind a little",
    "Nice work today",
    "Calm evening ahead",
    "Welcome back",
  ],
  night: [
    "Good night",
    "Burning the midnight oil?",
    "Quiet hours",
    "Late night focus",
    "Night owl mode",
    "Rest up soon",
    "Still up?",
    "Peaceful night",
  ],
};

const AUTO_GREETING_ROTATE_MS = 15 * 60 * 1000; // Rotate every 15 minutes within active zone

function getGreetingZone(hour: number): GreetingZone {
  if (hour >= 5 && hour < 9) return "earlyMorning";
  if (hour >= 9 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

function pickRandomGreeting(zone: GreetingZone, exclude?: string): string {
  const pool = GREETING_POOLS[zone];
  const candidates = exclude ? pool.filter((g) => g !== exclude) : pool;
  const source = candidates.length > 0 ? candidates : pool;
  return source[Math.floor(Math.random() * source.length)]!;
}

function getHourInTimezone(date: Date, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hour12: false,
      ...(tz ? { timeZone: tz } : {}),
    }).formatToParts(date);
    const hourPart = parts.find((p) => p.type === "hour")?.value;
    const h = Number(hourPart);
    return Number.isFinite(h) ? h % 24 : date.getHours();
  } catch {
    return date.getHours();
  }
}

export const ClockWidget: Component<CoreWidgetProps> = (props) => {
  const app = useApp();
  const [now, setNow] = createSignal(new Date());
  const [timeFontPx, setTimeFontPx] = createSignal(36);
  const [metaFontPx, setMetaFontPx] = createSignal(12);
  const [stackGapPx, setStackGapPx] = createSignal(4);

  let stageEl: HTMLDivElement | undefined;
  let greetingEl: HTMLDivElement | undefined;
  let timeEl: HTMLTimeElement | undefined;
  let dateEl: HTMLDivElement | undefined;
  let rafId = 0;

  const cfg = () => props.instance.config;
  const use24h = () => cfg().use24h !== false;
  const showSeconds = () => cfg().showSeconds !== false;
  const showDate = () => cfg().showDate !== false;
  const dateFormat = () => {
    const raw = cfg().dateFormat;
    return raw === "short" || raw === "iso" || raw === "weekday" ? raw : "long";
  };
  const timezone = () => {
    const raw = cfg().timezone;
    const widgetTz = typeof raw === "string" ? raw.trim() : "";
    return widgetTz || app.state.settings.timezone.trim();
  };
  const align = () => {
    const a = cfg().align;
    return a === "left" || a === "right" ? a : "center";
  };
  const frameless = () => props.manifest.supportsFrameless && props.instance.frameless;
  const title = () => props.instance.titleOverride || props.manifest.name;

  const activeZone = createMemo<GreetingZone>(() =>
    getGreetingZone(getHourInTimezone(now(), timezone())),
  );
  const [autoGreetingText, setAutoGreetingText] = createSignal<string>(
    pickRandomGreeting(getGreetingZone(new Date().getHours())),
  );

  // Immediately pick a new greeting whenever the active time-of-day zone changes
  createEffect(
    () => activeZone(),
    (zone) => {
      setAutoGreetingText((prev) => pickRandomGreeting(zone, prev));
    },
  );

  const customGreeting = () => {
    const raw = cfg().greeting;
    return typeof raw === "string" ? raw.trim() : "";
  };
  const isAutoGreeting = () => !customGreeting() && cfg().autoGreeting === true;

  const greetingText = () => {
    if (customGreeting()) return customGreeting();
    if (cfg().autoGreeting === true) return autoGreetingText();
    return "";
  };

  function rotateAutoGreeting(): void {
    setAutoGreetingText((prev) => pickRandomGreeting(activeZone(), prev));
  }

  const formattedTime = () => {
    const d = now();
    const tz = timezone();
    const opts: Intl.DateTimeFormatOptions = {
      hour: "2-digit",
      minute: "2-digit",
      ...(showSeconds() ? { second: "2-digit" } : {}),
      hour12: !use24h(),
      ...(tz ? { timeZone: tz } : {}),
    };
    try {
      return d.toLocaleTimeString([], opts);
    } catch {
      return d.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        ...(showSeconds() ? { second: "2-digit" } : {}),
        hour12: !use24h(),
      });
    }
  };

  const formattedDate = () => {
    const d = now();
    const tz = timezone();
    const fmt = dateFormat();
    try {
      if (fmt === "iso") {
        const parts = new Intl.DateTimeFormat("en-CA", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          ...(tz ? { timeZone: tz } : {}),
        }).formatToParts(d);
        const y = parts.find((p) => p.type === "year")?.value ?? d.getFullYear();
        const m = parts.find((p) => p.type === "month")?.value ?? "01";
        const day = parts.find((p) => p.type === "day")?.value ?? "01";
        return `${y}-${m}-${day}`;
      }
      if (fmt === "weekday") {
        return d.toLocaleDateString(undefined, {
          weekday: "long",
          ...(tz ? { timeZone: tz } : {}),
        });
      }
      if (fmt === "short") {
        return d.toLocaleDateString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
          ...(tz ? { timeZone: tz } : {}),
        });
      }
      return d.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        ...(tz ? { timeZone: tz } : {}),
      });
    } catch {
      return `Invalid timezone: ${tz}`;
    }
  };

  function fitClock(): void {
    if (!stageEl || !timeEl) return;
    const availW = stageEl.clientWidth;
    const availH = stageEl.clientHeight;
    if (availW < 8 || availH < 8) return;

    const hasGreeting = Boolean(greetingText());
    const hasDate = showDate();
    const extraCount = (hasGreeting ? 1 : 0) + (hasDate ? 1 : 0);

    const nextMetaPx =
      availH < 48 ? 10 : Math.max(11, Math.min(18, Math.round(availH * 0.11)));
    const nextGapPx =
      availH < 48 ? 1 : Math.max(2, Math.min(8, Math.round(availH * 0.04)));

    if (greetingEl) greetingEl.style.fontSize = `${nextMetaPx}px`;
    if (dateEl) dateEl.style.fontSize = `${nextMetaPx}px`;
    stageEl.style.gap = `${nextGapPx}px`;

    const greetingH = hasGreeting && greetingEl ? greetingEl.getBoundingClientRect().height : 0;
    const dateH = hasDate && dateEl ? dateEl.getBoundingClientRect().height : 0;
    const extrasH = greetingH + dateH + nextGapPx * extraCount;
    const maxTimeH = Math.max(10, availH - extrasH);

    // Measure natural width/height ratio at a clean probe size in the same layout turn
    const probeSize = 64;
    timeEl.style.fontSize = `${probeSize}px`;
    const probeW = timeEl.scrollWidth;
    const probeH = timeEl.getBoundingClientRect().height;

    if (probeW > 0 && probeH > 0) {
      const maxByW = (availW * 0.98) * (probeSize / probeW);
      const maxByH = (maxTimeH * 0.96) * (probeSize / probeH);
      let fitted = Math.max(10, Math.floor(Math.min(maxByW, maxByH)));
      timeEl.style.fontSize = `${fitted}px`;

      // Guard against subpixel rounding or glyph overhang
      const finalW = timeEl.scrollWidth;
      const finalH = timeEl.getBoundingClientRect().height;
      if (finalW > availW || finalH > maxTimeH) {
        const shrink = Math.min(
          finalW > 0 ? Math.max(0.1, (availW - 1) / finalW) : 1,
          finalH > 0 ? Math.max(0.1, (maxTimeH - 1) / finalH) : 1,
        );
        fitted = Math.max(10, Math.floor(fitted * shrink));
        timeEl.style.fontSize = `${fitted}px`;
      }

      setTimeFontPx(fitted);
    }

    setMetaFontPx(nextMetaPx);
    setStackGapPx(nextGapPx);
  }

  function scheduleFit(): void {
    window.cancelAnimationFrame(rafId);
    rafId = window.requestAnimationFrame(() => fitClock());
  }

  onSettled(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    const greetingTimer = window.setInterval(() => {
      if (isAutoGreeting()) {
        rotateAutoGreeting();
      }
    }, AUTO_GREETING_ROTATE_MS);

    const ro = new ResizeObserver(() => fitClock());
    if (stageEl) ro.observe(stageEl);
    scheduleFit();

    if (typeof document !== "undefined" && "fonts" in document) {
      void document.fonts.ready.then(() => scheduleFit());
    }

    return () => {
      window.clearInterval(timer);
      window.clearInterval(greetingTimer);
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  });

  createEffect(
    () => ({
      len: formattedTime().length,
      dateOn: showDate(),
      dateFmt: dateFormat(),
      greet: greetingText(),
      frame: frameless(),
      w: props.instance.w,
      h: props.instance.h,
    }),
    () => {
      scheduleFit();
    },
  );

  const alignItems = () =>
    align() === "left" ? "flex-start" : align() === "right" ? "flex-end" : "center";

  return (
    <article class="bb-widget-shell" data-frameless={frameless() ? "true" : "false"}>
      <Show when={!frameless()}>
        <header class="bb-widget-header">
          <div class="bb-widget-title-group">
            <h2 class="bb-widget-title">{title()}</h2>
          </div>
          <Show when={timezone()}>
            <span class="text-[11px] text-tertiary font-mono-bb">{timezone()}</span>
          </Show>
        </header>
      </Show>

      <div class="bb-widget-body bb-clock-body flex flex-col justify-center">
        <div
          ref={(el) => (stageEl = el)}
          class="flex flex-col justify-center w-full h-full min-w-0 min-h-0 overflow-hidden"
          style={{
            "text-align": align(),
            "align-items": alignItems(),
            gap: `${stackGapPx()}px`,
          }}
        >
          <Show when={greetingText()}>
            <div
              ref={(el) => (greetingEl = el)}
              class={[
                "text-secondary leading-tight truncate max-w-full shrink-0",
                { "cursor-pointer hover:text-main transition-colors": isAutoGreeting() },
              ]}
              style={{ "font-size": `${metaFontPx()}px` }}
              title={isAutoGreeting() ? "Click for another greeting" : undefined}
              onClick={() => {
                if (isAutoGreeting()) rotateAutoGreeting();
              }}
            >
              {greetingText()}
            </div>
          </Show>
          <time
            ref={(el) => (timeEl = el)}
            class="font-mono-bb text-main tabular-nums font-medium leading-[0.95] tracking-tight whitespace-nowrap shrink-0"
            style={{ "font-size": `${timeFontPx()}px` }}
            datetime={now().toISOString()}
          >
            {formattedTime()}
          </time>
          <Show when={showDate()}>
            <div
              ref={(el) => (dateEl = el)}
              class="text-secondary leading-tight truncate max-w-full shrink-0"
              style={{ "font-size": `${metaFontPx()}px` }}
            >
              {formattedDate()}
            </div>
          </Show>
        </div>
      </div>
    </article>
  );
};
