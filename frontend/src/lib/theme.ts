import { BUILTIN_THEMES, type ColorMode, type ThemeDefinition, type ThemeVariables } from "@blomboard/shared";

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

export function resolveEffectiveMode(colorMode: ColorMode, systemPrefersDark: boolean): "light" | "dark" {
  if (colorMode === "light" || colorMode === "dark") {
    return colorMode;
  }
  return systemPrefersDark ? "dark" : "light";
}

export function applyThemeToDocument(
  colorMode: ColorMode,
  lightThemeId: string,
  darkThemeId: string,
  themes: ThemeDefinition[],
  systemPrefersDark: boolean,
): void {
  const root = document.documentElement;
  if (colorMode === "auto") {
    root.removeAttribute("data-color-mode");
  } else {
    root.setAttribute("data-color-mode", colorMode);
  }

  const effectiveMode = resolveEffectiveMode(colorMode, systemPrefersDark);
  const targetId = effectiveMode === "dark" ? darkThemeId : lightThemeId;
  const catalog = themes.length > 0 ? themes : BUILTIN_THEMES;
  const theme =
    catalog.find((t) => t.id === targetId) ??
    catalog.find((t) => t.mode === effectiveMode) ??
    BUILTIN_THEMES[0];

  if (!theme) return;

  for (const [key, cssVar] of Object.entries(CSS_VAR_MAP) as Array<[keyof ThemeVariables, string]>) {
    root.style.setProperty(cssVar, theme.variables[key]);
  }
}
