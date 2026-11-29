import {
  formatClock,
  nextPhaseState,
  parseTagLines,
  phaseLabel,
  resolveDurations,
  sanitizeStats,
} from "./lib/timerEngine.js";

const CIRCUMFERENCE = 2 * Math.PI * 38;

export async function mount(container, sdk) {
  const cfg = sdk.config();
  const durations = resolveDurations(cfg);
  const tags = parseTagLines(cfg.customTags);

  let phase = "work";
  let completedWorkCount = 0;
  let totalSec = durations.work * 60;
  let remainingSec = totalSec;
  let running = false;
  let activeTag = tags[0] || "";
  let tickTimer = null;
  let audioCtx = null;
  let activeAudio = null;
  let disposed = false;
  let compactMode = false;
  let stats = sanitizeStats(null);

  const volumeLevel = (() => {
    const raw = Number(cfg.soundVolume ?? 60);
    if (!Number.isFinite(raw)) return 0.6;
    return Math.max(0, Math.min(1, raw / 100));
  })();

  const customSoundUrl =
    typeof cfg.customSound === "string" && cfg.customSound.startsWith("/api/uploads/audio-")
      ? cfg.customSound
      : "";

  try {
    const saved = await sdk.store.get("stats");
    if (!disposed) {
      stats = sanitizeStats(saved);
    }
  } catch (err) {
    console.warn("Pomodoro stats could not be loaded:", err);
  }

  function durationFor(p) {
    if (p === "short") return durations.short * 60;
    if (p === "long") return durations.long * 60;
    return durations.work * 60;
  }

  function playSynthChime(vol) {
    if (typeof window === "undefined") return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      if (!audioCtx) audioCtx = new AudioCtor();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.18);
      const peakGain = Math.max(0.005, 0.25 * vol);
      gain.gain.setValueAtTime(peakGain, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0005, audioCtx.currentTime + 0.36);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.38);
    } catch {
      // Ignore audio autoplay blocks
    }
  }

  function playChime() {
    if (!cfg.soundEnabled || volumeLevel <= 0 || typeof window === "undefined") return;

    if (customSoundUrl) {
      try {
        if (activeAudio) {
          activeAudio.pause();
          activeAudio.currentTime = 0;
        }
        const audio = new Audio(customSoundUrl);
        audio.volume = volumeLevel;
        activeAudio = audio;
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => playSynthChime(volumeLevel));
        }
        return;
      } catch {
        // Fall back to built-in chime
      }
    }

    playSynthChime(volumeLevel);
  }

  async function persistStats() {
    if (!sdk.isAdmin()) return;
    try {
      await sdk.store.set("stats", stats);
    } catch (err) {
      console.warn("Failed to persist Pomodoro stats:", err);
    }
  }

  function stopTicker() {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
    running = false;
  }

  function finishCurrentPhase() {
    stopTicker();
    playChime();

    if (phase === "work") {
      const mins = Math.round(totalSec / 60);
      stats = {
        ...stats,
        completedToday: stats.completedToday + 1,
        minutesToday: stats.minutesToday + mins,
        totalSessions: stats.totalSessions + 1,
        recent: [
          {
            at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            tag: activeTag || phaseLabel("work", cfg.sessionLabel),
            minutes: mins,
          },
          ...stats.recent,
        ].slice(0, 12),
      };
      void persistStats();
    }

    const next = nextPhaseState(phase, completedWorkCount);
    phase = next.phase;
    completedWorkCount = next.completedWorkCount;
    totalSec = durationFor(phase);
    remainingSec = totalSec;
    render();
  }

  function toggleStartPause() {
    if (running) {
      stopTicker();
      render();
      return;
    }
    running = true;
    tickTimer = window.setInterval(() => {
      if (disposed) return;
      remainingSec -= 1;
      if (remainingSec <= 0) {
        finishCurrentPhase();
      } else {
        updateClockOnly();
      }
    }, 1000);
    render();
  }

  function resetCurrentPhase() {
    stopTicker();
    totalSec = durationFor(phase);
    remainingSec = totalSec;
    render();
  }

  function switchPhase(targetPhase) {
    stopTicker();
    phase = targetPhase;
    totalSec = durationFor(phase);
    remainingSec = totalSec;
    render();
  }

  async function selectPreset(presetId) {
    if (!sdk.isAdmin()) return;
    try {
      await sdk.setConfig({ activePreset: presetId });
    } catch (err) {
      console.error("Could not update preset:", err);
    }
  }

  let timeNode = null;
  let circleNode = null;

  function updateClockOnly() {
    if (timeNode) timeNode.textContent = formatClock(remainingSec);
    if (circleNode) {
      const ratio = totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / totalSec)) : 0;
      circleNode.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE * (1 - ratio)));
    }
  }

  function render() {
    if (disposed) return;
    const root = document.createElement("div");
    root.className = "pomo-root";
    root.tabIndex = 0;

    const main = document.createElement("div");
    main.className = "pomo-main";

    // Progress Ring
    const ringWrap = document.createElement("div");
    ringWrap.className = running ? "pomo-ring-wrap is-running" : "pomo-ring-wrap";
    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", "0 0 88 88");

    const track = document.createElementNS(svgNs, "circle");
    track.setAttribute("cx", "44");
    track.setAttribute("cy", "44");
    track.setAttribute("r", "38");
    track.setAttribute("class", "pomo-ring-track");

    const progress = document.createElementNS(svgNs, "circle");
    progress.setAttribute("cx", "44");
    progress.setAttribute("cy", "44");
    progress.setAttribute("r", "38");
    progress.setAttribute("class", "pomo-ring-progress");
    progress.setAttribute("stroke-dasharray", String(CIRCUMFERENCE));
    const ratio = totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / totalSec)) : 0;
    progress.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE * (1 - ratio)));
    circleNode = progress;

    svg.appendChild(track);
    svg.appendChild(progress);
    ringWrap.appendChild(svg);

    const timeEl = document.createElement("span");
    timeEl.className = "pomo-time";
    timeEl.textContent = formatClock(remainingSec);
    timeNode = timeEl;
    ringWrap.appendChild(timeEl);

    // Controls & Metadata
    const meta = document.createElement("div");
    meta.className = "pomo-meta";

    const phaseRow = document.createElement("div");
    phaseRow.className = "pomo-phase-row";
    const icon = document.createElement("span");
    icon.className = "pomo-phase-icon";
    icon.setAttribute("aria-hidden", "true");
    const iconUrl = `/api/widgets/assets/${encodeURIComponent(sdk.manifest.id)}/assets/timer-badge.svg`;
    icon.style.webkitMaskImage = `url("${iconUrl}")`;
    icon.style.maskImage = `url("${iconUrl}")`;
    const phaseTitle = document.createElement("span");
    phaseTitle.className = "pomo-phase-name";
    phaseTitle.textContent = phaseLabel(phase, cfg.sessionLabel);
    phaseRow.appendChild(icon);
    phaseRow.appendChild(phaseTitle);
    meta.appendChild(phaseRow);

    const sub = document.createElement("div");
    sub.className = "pomo-sub";
    sub.textContent = `${durations.work}m focus / ${durations.short}m break${activeTag ? ` | ${activeTag}` : ""}`;
    meta.appendChild(sub);

    const controls = document.createElement("div");
    controls.className = "pomo-controls";

    const startBtn = document.createElement("button");
    startBtn.type = "button";
    startBtn.className = "pomo-btn is-primary";
    startBtn.textContent = running ? "Pause" : "Start";
    startBtn.onclick = toggleStartPause;
    controls.appendChild(startBtn);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "pomo-btn";
    resetBtn.textContent = "Reset";
    resetBtn.onclick = resetCurrentPhase;
    controls.appendChild(resetBtn);

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "pomo-btn";
    skipBtn.textContent = "Skip";
    skipBtn.onclick = () => finishCurrentPhase();
    controls.appendChild(skipBtn);

    meta.appendChild(controls);

    if (!compactMode) {
      const presetBar = document.createElement("div");
      presetBar.className = "pomo-presets";

      const phases = [
        { id: "work", label: "Focus" },
        { id: "short", label: "Short" },
        { id: "long", label: "Long" },
      ];
      for (const p of phases) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = phase === p.id ? "pomo-chip is-active" : "pomo-chip";
        chip.textContent = p.label;
        chip.onclick = () => switchPhase(p.id);
        presetBar.appendChild(chip);
      }

      if (sdk.isAdmin()) {
        for (const preset of ["classic", "sprint", "deep"]) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = cfg.activePreset === preset ? "pomo-chip is-active" : "pomo-chip";
          btn.textContent = preset;
          btn.title = `Switch widget preset to ${preset}`;
          btn.onclick = () => void selectPreset(preset);
          presetBar.appendChild(btn);
        }
      }

      meta.appendChild(presetBar);
    }

    main.appendChild(ringWrap);
    main.appendChild(meta);
    root.appendChild(main);

    if (tags.length > 1 && !compactMode) {
      const tagRow = document.createElement("div");
      tagRow.className = "pomo-presets";
      for (const tag of tags) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = activeTag === tag ? "pomo-chip is-active" : "pomo-chip";
        chip.textContent = tag;
        chip.onclick = () => {
          activeTag = tag;
          render();
        };
        tagRow.appendChild(chip);
      }
      root.appendChild(tagRow);
    }

    const footer = document.createElement("div");
    footer.className = "pomo-footer";
    const todaySpan = document.createElement("span");
    todaySpan.textContent = `Today: ${stats.completedToday} sessions (${stats.minutesToday}m)`;
    const totalSpan = document.createElement("span");
    totalSpan.textContent = sdk.isAdmin() ? `All-time: ${stats.totalSessions}` : "Viewer mode";
    footer.appendChild(todaySpan);
    footer.appendChild(totalSpan);
    root.appendChild(footer);

    container.replaceChildren(
      sdk.ui.WidgetShell({
        title: sdk.title(),
        frameless: sdk.frameless(),
        badge: running ? sdk.ui.Badge({ text: "Active", tone: "primary" }) : undefined,
        content: root,
      }),
    );
  }

  const onKeyDown = (e) => {
    if (e.code === "Space" && container.contains(document.activeElement)) {
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag !== "button" && tag !== "input" && tag !== "textarea") {
        e.preventDefault();
        toggleStartPause();
      }
    }
  };
  window.addEventListener("keydown", onKeyDown);

  let resizeObserver = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const nextCompact = rect.height < 155 || rect.width < 220;
      if (nextCompact !== compactMode) {
        compactMode = nextCompact;
        render();
      }
    });
    resizeObserver.observe(container);
  }

  render();

  return () => {
    disposed = true;
    stopTicker();
    window.removeEventListener("keydown", onKeyDown);
    resizeObserver?.disconnect();
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
    if (audioCtx && typeof audioCtx.close === "function") {
      void audioCtx.close().catch(() => {});
    }
  };
}
