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

export const WallpaperTypeSchema = z.enum(["none", "upload", "url"]);
export type WallpaperType = z.infer<typeof WallpaperTypeSchema>;

export const WallpaperConfigSchema = z.object({
  type: WallpaperTypeSchema.default("none"),
  value: z.string().trim().max(2000).default(""),
  blurPx: z.number().int().min(0).max(24).default(0),
  dimOpacity: z.number().min(0).max(0.85).default(0.35),
});
export type WallpaperConfig = z.infer<typeof WallpaperConfigSchema>;

export const DEFAULT_WALLPAPER: WallpaperConfig = {
  type: "none",
  value: "",
  blurPx: 0,
  dimOpacity: 0.35,
};

export const SHORTCUT_ACTION_IDS = [
  "focusOmnibox",
  "toggleEditMode",
  "openSettings",
  "openWidgetPicker",
  "toggleAuth",
  "toggleFavoritesOnly",
] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTION_IDS)[number];

export const DEFAULT_KEYBINDINGS: Record<ShortcutAction, string> = {
  focusOmnibox: "/",
  toggleEditMode: "Ctrl+Shift+E",
  openSettings: "Ctrl+,",
  openWidgetPicker: "Ctrl+Shift+A",
  toggleAuth: "Ctrl+Shift+L",
  toggleFavoritesOnly: "Ctrl+Shift+F",
};

export const KeybindingsSchema = z.object({
  focusOmnibox: z.string().trim().max(32).default(DEFAULT_KEYBINDINGS.focusOmnibox),
  toggleEditMode: z.string().trim().max(32).default(DEFAULT_KEYBINDINGS.toggleEditMode),
  openSettings: z.string().trim().max(32).default(DEFAULT_KEYBINDINGS.openSettings),
  openWidgetPicker: z.string().trim().max(32).default(DEFAULT_KEYBINDINGS.openWidgetPicker),
  toggleAuth: z.string().trim().max(32).default(DEFAULT_KEYBINDINGS.toggleAuth),
  toggleFavoritesOnly: z.string().trim().max(32).default(DEFAULT_KEYBINDINGS.toggleFavoritesOnly),
});
export type Keybindings = z.infer<typeof KeybindingsSchema>;

const CssColorString = z.string().trim().min(1).max(64);

export const ThemeVariablesSchema = z.object({
  primaryColor: CssColorString,
  primaryHover: CssColorString,
  primaryText: CssColorString,
  background: CssColorString,
  surface: CssColorString,
  surfaceHover: CssColorString,
  surfaceLight: CssColorString,
  surfaceLightHover: CssColorString,
  text: CssColorString,
  textSecondary: CssColorString,
  textTertiary: CssColorString,
  tagText: CssColorString,
  border: CssColorString,
  green: CssColorString,
  orange: CssColorString,
  red: CssColorString,
  blue: CssColorString,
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

export const CreateThemeSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9_-]{1,47}$/, "Theme ID must be lowercase alphanumeric with hyphens or underscores.")
    .optional(),
  name: z.string().trim().min(1, "Theme name is required.").max(60),
  mode: z.enum(["light", "dark"]),
  variables: ThemeVariablesSchema,
});
export type CreateThemeRequest = z.infer<typeof CreateThemeSchema>;

export const UpdateThemeSchema = z.object({
  name: z.string().trim().min(1, "Theme name is required.").max(60).optional(),
  mode: z.enum(["light", "dark"]).optional(),
  variables: ThemeVariablesSchema.optional(),
});
export type UpdateThemeRequest = z.infer<typeof UpdateThemeSchema>;

export const ThemeImportSchema = z.object({
  name: z.string().trim().min(1, "Theme name is required.").max(60),
  mode: z.enum(["light", "dark"]),
  variables: ThemeVariablesSchema,
});
export type ThemeImportRequest = z.infer<typeof ThemeImportSchema>;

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
  wallpaper: WallpaperConfigSchema,
  customCss: z.string().max(32 * 1024),
  keybindings: KeybindingsSchema,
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
  wallpaper: WallpaperConfigSchema.default(DEFAULT_WALLPAPER),
  customCss: GeneralSettingsFields.customCss.default(""),
  keybindings: KeybindingsSchema.default(DEFAULT_KEYBINDINGS),
});
export type GeneralSettings = z.infer<typeof GeneralSettingsSchema>;

// Keep update schema free of .default() so partial patches never overwrite omitted fields
export const UpdateGeneralSettingsSchema = z.object({
  siteTitle: GeneralSettingsFields.siteTitle.optional(),
  secureMode: GeneralSettingsFields.secureMode.optional(),
  activeThemeId: GeneralSettingsFields.activeThemeId.optional(),
  borderRadius: GeneralSettingsFields.borderRadius.optional(),
  gridColumns: GeneralSettingsFields.gridColumns.optional(),
  subgridPositioning: GeneralSettingsFields.subgridPositioning.optional(),
  bookmarkSortMode: GeneralSettingsFields.bookmarkSortMode.optional(),
  timezone: GeneralSettingsFields.timezone.optional(),
  layoutPreset: GeneralSettingsFields.layoutPreset.optional(),
  wallpaper: WallpaperConfigSchema.partial().optional(),
  customCss: GeneralSettingsFields.customCss.optional(),
  keybindings: KeybindingsSchema.partial().optional(),
});
export type UpdateGeneralSettings = z.infer<typeof UpdateGeneralSettingsSchema>;
