import { BUILTIN_THEMES, type ThemeDefinition, type ThemeVariables } from "@blomboard/shared";
import type { WidgetThemeContext } from "@blomboard/widget-sdk";

const THEME_CACHE_KEY = "blomboard_theme_cache";

const CSS_VAR_MAP: Record<keyof ThemeVariables, string> = {
  primaryColor: "--primary-color",
  primaryHover: "--primary-hover",
  primaryText: "--primary-text",
  background: "--background",
  surface: "--surface",
  surfaceHover: "--surface-hover",
  surfaceLight: "--surface-light",
  surfaceLightHover: "--surface-light-hover",
  text: "--text",
  textSecondary: "--text-secondary",
  textTertiary: "--text-tertiary",
  tagText: "--tag-text",
  border: "--border",
  green: "--green",
  orange: "--orange",
  red: "--red",
  blue: "--blue",
};

export function resolveActiveTheme(
  activeThemeId: string,
  themes: ThemeDefinition[],
  borderRadius = 0,
): WidgetThemeContext {
  const catalog = themes.length > 0 ? themes : BUILTIN_THEMES;
  const theme = catalog.find((t) => t.id === activeThemeId) ?? catalog[0] ?? BUILTIN_THEMES[0]!;

  return {
    id: theme.id,
    mode: theme.mode,
    borderRadius,
    variables: theme.variables,
  };
}

export function buildBoardFaviconSvg(
  variables: Pick<ThemeVariables, "background" | "surfaceLight" | "border" | "primaryColor">,
  borderRadius = 0,
): string {
  const clamped = Math.max(0, Math.min(24, Math.round(borderRadius)));
  const outerRx = Math.round(Math.min(14, clamped * 0.75));
  const innerRx = Math.round(Math.min(6, clamped * 0.35));

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect x="2" y="2" width="60" height="60" rx="${outerRx}" fill="${variables.background}" stroke="${variables.border}" stroke-width="4"/>` +
    `<rect x="10" y="10" width="22" height="24" rx="${innerRx}" fill="${variables.primaryColor}"/>` +
    `<rect x="36" y="10" width="18" height="14" rx="${innerRx}" fill="${variables.surfaceLight}" stroke="${variables.border}" stroke-width="2.5"/>` +
    `<rect x="36" y="28" width="18" height="26" rx="${innerRx}" fill="${variables.border}"/>` +
    `<rect x="10" y="38" width="22" height="16" rx="${innerRx}" fill="${variables.surfaceLight}" stroke="${variables.border}" stroke-width="2.5"/>` +
    `</svg>`
  );
}

export function updateDocumentFavicon(
  variables: Pick<ThemeVariables, "background" | "surfaceLight" | "border" | "primaryColor">,
  borderRadius = 0,
): void {
  if (typeof document === "undefined") return;
  let link = document.getElementById("bb-favicon") as HTMLLinkElement | null;
  if (!link) {
    link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  }
  if (!link) {
    link = document.createElement("link");
    link.id = "bb-favicon";
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.type = "image/svg+xml";
  link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    buildBoardFaviconSvg(variables, borderRadius),
  )}`;
}

export function applyThemeToDocument(
  activeThemeId: string,
  themes: ThemeDefinition[],
  borderRadius = 0,
  persistCache = true,
): WidgetThemeContext {
  const root = document.documentElement;
  const clampedRadius = Math.max(0, Math.min(24, Math.round(borderRadius)));
  const resolved = resolveActiveTheme(activeThemeId, themes, clampedRadius);

  root.setAttribute("data-color-mode", resolved.mode);
  root.style.setProperty("--radius-base", `${clampedRadius}px`);

  const varsRecord: Record<string, string> = {};
  for (const [key, cssVar] of Object.entries(CSS_VAR_MAP) as Array<[keyof ThemeVariables, string]>) {
    root.style.setProperty(cssVar, resolved.variables[key]);
    varsRecord[cssVar] = resolved.variables[key];
  }

  updateDocumentFavicon(resolved.variables, clampedRadius);

  if (persistCache) {
    try {
      localStorage.setItem(
        THEME_CACHE_KEY,
        JSON.stringify({
          mode: resolved.mode,
          borderRadius: clampedRadius,
          vars: varsRecord,
        }),
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  return resolved;
}

/**
 * Applies theme variables directly to the document without persisting cache (used for live Theme Editor preview).
 */
export function applyThemeVariablesPreview(
  variables: ThemeVariables,
  mode: "light" | "dark",
  borderRadius = 0,
): void {
  const root = document.documentElement;
  const clampedRadius = Math.max(0, Math.min(24, Math.round(borderRadius)));
  root.setAttribute("data-color-mode", mode);
  root.style.setProperty("--radius-base", `${clampedRadius}px`);
  for (const [key, cssVar] of Object.entries(CSS_VAR_MAP) as Array<[keyof ThemeVariables, string]>) {
    root.style.setProperty(cssVar, variables[key]);
  }
  updateDocumentFavicon(variables, clampedRadius);
}

const CUSTOM_CSS_EL_ID = "blomboard-custom-css";

/**
 * Injects or updates admin-defined Custom CSS inside a dedicated <style> element.
 */
export function applyCustomCss(css: string): void {
  if (typeof document === "undefined") return;
  const trimmed = css.trim();
  let el = document.getElementById(CUSTOM_CSS_EL_ID) as HTMLStyleElement | null;
  if (!trimmed) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("style");
    el.id = CUSTOM_CSS_EL_ID;
    document.head.appendChild(el);
  }
  el.textContent = trimmed;
}
