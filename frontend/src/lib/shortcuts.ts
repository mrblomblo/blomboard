import { SHORTCUT_ACTION_IDS, type Keybindings, type ShortcutAction } from "@blomboard/shared";

export interface ShortcutMeta {
  id: ShortcutAction;
  label: string;
  description: string;
  adminOnly?: boolean;
}

export const SHORTCUT_METADATA: readonly ShortcutMeta[] = [
  {
    id: "focusOmnibox",
    label: "Focus Omnibox",
    description: "Jump straight to the search and command bar.",
  },
  {
    id: "toggleEditMode",
    label: "Toggle Layout Edit Mode",
    description: "Enter or exit drag-and-resize grid edit mode.",
    adminOnly: true,
  },
  {
    id: "openSettings",
    label: "Open Settings",
    description: "Open the Blomboard Settings dialog.",
    adminOnly: true,
  },
  {
    id: "openWidgetPicker",
    label: "Add Widget",
    description: "Open the Widget Picker dialog.",
    adminOnly: true,
  },
  {
    id: "toggleAuth",
    label: "Admin Sign-In / Account",
    description: "Open the Admin sign-in modal (or Account settings when signed in).",
  },
  {
    id: "toggleFavoritesOnly",
    label: "Toggle Favorites Filter",
    description: "Toggle Favorites Only mode in Bookmarks widgets.",
  },
];

const IGNORED_KEYS = new Set(["Control", "Alt", "Shift", "Meta", "Dead", "Unidentified"]);

function normalizeKeyName(rawKey: string): string {
  if (rawKey === " ") return "Space";
  if (rawKey.length === 1) return rawKey.toUpperCase();
  if (rawKey === "Escape") return "Esc";
  return rawKey;
}

/**
 * Converts a KeyboardEvent into a canonical shortcut combo string like "Ctrl+Shift+E", "Ctrl+,", or "/".
 */
export function eventToShortcut(e: KeyboardEvent): string | null {
  if (IGNORED_KEYS.has(e.key)) return null;
  const parts: string[] = [];
  const hasPrimaryMod = e.ctrlKey || e.metaKey || e.altKey;
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey && (parts.length > 0 || e.key.length > 1)) {
    parts.push("Shift");
  }

  let keyName = normalizeKeyName(e.key);
  if (hasPrimaryMod) {
    const codeLetter = /^Key([A-Z])$/.exec(e.code);
    if (codeLetter?.[1]) {
      keyName = codeLetter[1];
    }
  }

  parts.push(keyName);
  return parts.join("+");
}

export function hasShortcutModifier(combo: string): boolean {
  const norm = normalizeShortcut(combo);
  return norm.startsWith("Ctrl+") || norm.startsWith("Alt+");
}

export function normalizeShortcut(combo: string): string {
  const trimmed = combo.trim();
  if (!trimmed) return "";
  const rawParts = trimmed.split("+").map((p) => p.trim()).filter(Boolean);
  if (rawParts.length === 0) return "";

  const mods = new Set<string>();
  let mainKey = "";
  for (const part of rawParts) {
    const lower = part.toLowerCase();
    if (lower === "ctrl" || lower === "control" || lower === "cmd" || lower === "meta" || lower === "mod") {
      mods.add("Ctrl");
    } else if (lower === "alt" || lower === "option") {
      mods.add("Alt");
    } else if (lower === "shift") {
      mods.add("Shift");
    } else {
      mainKey = normalizeKeyName(part);
    }
  }

  if (!mainKey) return "";
  const ordered: string[] = [];
  if (mods.has("Ctrl")) ordered.push("Ctrl");
  if (mods.has("Alt")) ordered.push("Alt");
  if (mods.has("Shift")) ordered.push("Shift");
  ordered.push(mainKey);
  return ordered.join("+");
}

export function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
  const normalizedTarget = normalizeShortcut(combo);
  if (!normalizedTarget) return false;
  const actual = eventToShortcut(e);
  if (!actual) return false;
  return actual.toLowerCase() === normalizedTarget.toLowerCase();
}

/**
 * Detects duplicate shortcut assignments and returns a map of action -> conflicting action IDs.
 */
export function findShortcutConflicts(bindings: Keybindings): Partial<Record<ShortcutAction, ShortcutAction[]>> {
  const byCombo = new Map<string, ShortcutAction[]>();
  for (const action of SHORTCUT_ACTION_IDS) {
    const norm = normalizeShortcut(bindings[action] ?? "").toLowerCase();
    if (!norm) continue;
    const list = byCombo.get(norm) ?? [];
    list.push(action);
    byCombo.set(norm, list);
  }

  const conflicts: Partial<Record<ShortcutAction, ShortcutAction[]>> = {};
  for (const actions of byCombo.values()) {
    if (actions.length <= 1) continue;
    for (const action of actions) {
      conflicts[action] = actions.filter((other) => other !== action);
    }
  }
  return conflicts;
}
