import { z } from "zod";
import { LayoutPresetSchema } from "./auth.js";

export const BookmarkSortModeSchema = z.enum(["manual", "alphabetical"]);
export type BookmarkSortMode = z.infer<typeof BookmarkSortModeSchema>;

export const BORDER_RADIUS_PRESETS = [
  { label: "Sharp", value: 0 },
  { label: "Subtle", value: 4 },
  { label: "Rounded", value: 8 },
  { label: "Soft", value: 12 },
  { label: "Plush", value: 16 },
] as const;

export const GRID_COLUMN_OPTIONS = [6, 8, 10, 12, 16, 20, 24] as const;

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

const GeneralSettingsFields = {
  siteTitle: z.string().trim().min(1).max(60),
  secureMode: z.boolean(),
  activeThemeId: z.string().min(1),
  borderRadius: z.number().int().min(0).max(24),
  gridColumns: z.number().int().min(4).max(24),
  subgridPositioning: z.boolean(),
  bookmarkSortMode: BookmarkSortModeSchema,
  timezone: z.string(),
  layoutPreset: LayoutPresetSchema,
};

export const GeneralSettingsSchema = z.object({
  siteTitle: GeneralSettingsFields.siteTitle.default("Blomboard"),
  secureMode: GeneralSettingsFields.secureMode.default(false),
  activeThemeId: GeneralSettingsFields.activeThemeId.default("autumn"),
  borderRadius: GeneralSettingsFields.borderRadius.default(0),
  gridColumns: GeneralSettingsFields.gridColumns.default(12),
  subgridPositioning: GeneralSettingsFields.subgridPositioning.default(false),
  bookmarkSortMode: GeneralSettingsFields.bookmarkSortMode.default("manual"),
  timezone: GeneralSettingsFields.timezone.default(""),
  layoutPreset: GeneralSettingsFields.layoutPreset.default("minimal"),
});
export type GeneralSettings = z.infer<typeof GeneralSettingsSchema>;

// Keep update schema free of .default() so partial patches never overwrite omitted fields
export const UpdateGeneralSettingsSchema = z.object(GeneralSettingsFields).partial();
export type UpdateGeneralSettings = z.infer<typeof UpdateGeneralSettingsSchema>;
