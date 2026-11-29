export const PRESET_DURATIONS = {
  classic: { work: 25, short: 5, long: 15 },
  sprint: { work: 15, short: 3, long: 10 },
  deep: { work: 50, short: 10, long: 25 },
};

export function resolveDurations(config) {
  const presetKey = typeof config.activePreset === "string" ? config.activePreset : "classic";
  if (presetKey !== "custom" && PRESET_DURATIONS[presetKey]) {
    return PRESET_DURATIONS[presetKey];
  }
  const clamp = (val, fallback, min, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  return {
    work: clamp(config.workMinutes, 25, 1, 120),
    short: clamp(config.shortBreakMinutes, 5, 1, 30),
    long: clamp(config.longBreakMinutes, 15, 5, 60),
  };
}

export function formatClock(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function nextPhaseState(currentPhase, completedWorkCount) {
  if (currentPhase === "work") {
    const nextCount = completedWorkCount + 1;
    const isLong = nextCount % 4 === 0;
    return {
      phase: isLong ? "long" : "short",
      completedWorkCount: nextCount,
    };
  }
  return {
    phase: "work",
    completedWorkCount,
  };
}

export function phaseLabel(phase, customLabel) {
  if (phase === "work") {
    return typeof customLabel === "string" && customLabel.trim() ? customLabel.trim() : "Deep work";
  }
  if (phase === "short") return "Short break";
  return "Long break";
}

export function parseTagLines(raw) {
  if (typeof raw !== "string") return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 6);
}

export function sanitizeStats(raw) {
  const today = getTodayKey();
  if (!raw || typeof raw !== "object") {
    return { date: today, completedToday: 0, minutesToday: 0, totalSessions: 0, recent: [] };
  }
  const sameDay = raw.date === today;
  return {
    date: today,
    completedToday: sameDay && Number.isFinite(raw.completedToday) ? Math.max(0, raw.completedToday) : 0,
    minutesToday: sameDay && Number.isFinite(raw.minutesToday) ? Math.max(0, raw.minutesToday) : 0,
    totalSessions: Number.isFinite(raw.totalSessions) ? Math.max(0, raw.totalSessions) : 0,
    recent: Array.isArray(raw.recent) ? raw.recent.slice(0, 12) : [],
  };
}
