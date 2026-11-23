import { z } from "zod";
import { LayoutPresetSchema } from "./auth.js";

export const ColorModeSchema = z.enum(["auto", "light", "dark"]);
export type ColorMode = z.infer<typeof ColorModeSchema>;

export const ThemeVariablesSchema = z.object({
  primaryColor: z.string(),
  primaryHover: z.string(),
  primaryText: z.string(),
  background: z.string(),
  surface: z.string(),
  surfaceHover: z.string(),
  surfaceLight: z.string(),
  surfaceLightHover: z.string(),
  text: z.string(),
  textSecondary: z.string(),
  textTertiary: z.string(),
  tagText: z.string(),
  border: z.string(),
  green: z.string(),
  orange: z.string(),
  red: z.string(),
  blue: z.string(),
});
export type ThemeVariables = z.infer<typeof ThemeVariablesSchema>;

export const ThemeDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  mode: z.enum(["light", "dark"]),
  isBuiltin: z.boolean(),
  variables: ThemeVariablesSchema,
});
export type ThemeDefinition = z.infer<typeof ThemeDefinitionSchema>;

export const GeneralSettingsSchema = z.object({
  siteTitle: z.string().trim().min(1).max(60).default("Blomboard"),
  secureMode: z.boolean().default(false),
  colorMode: ColorModeSchema.default("auto"),
  lightThemeId: z.string().default("everforest-light-soft"),
  darkThemeId: z.string().default("autumn"),
  timezone: z.string().default(""),
  layoutPreset: LayoutPresetSchema.default("minimal"),
});
export type GeneralSettings = z.infer<typeof GeneralSettingsSchema>;

export const UpdateGeneralSettingsSchema = GeneralSettingsSchema.partial();
export type UpdateGeneralSettings = z.infer<typeof UpdateGeneralSettingsSchema>;
