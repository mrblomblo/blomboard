import { z } from "zod";
import { LayoutPresetSchema } from "./auth.js";

export const WidgetRendererSchema = z.enum(["module", "declarative"]);
export type WidgetRenderer = z.infer<typeof WidgetRendererSchema>;

export const WidgetSourceSchema = z.enum([
  "builtin",
  "zip",
  "url",
  "editor",
  "nocode",
]);
export type WidgetSource = z.infer<typeof WidgetSourceSchema>;

export const WidgetConfigOptionSchema = z.union([
  z.string(),
  z.object({
    value: z.string(),
    label: z.string(),
  }),
]);
export type WidgetConfigOption = z.infer<typeof WidgetConfigOptionSchema>;

export const WidgetConfigFieldSchema = z.object({
  type: z.enum(["string", "number", "boolean", "select", "textarea", "url", "secret", "color"]),
  label: z.string().min(1).max(80),
  description: z.string().max(240).optional(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
  placeholder: z.string().max(160).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  options: z.array(WidgetConfigOptionSchema).optional(),
  clientLocal: z.boolean().optional(),
});
export type WidgetConfigField = z.infer<typeof WidgetConfigFieldSchema>;

export const WidgetProxyRuleSchema = z.object({
  id: z.string().min(1).max(64),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
  path: z.string().optional(),
  pathPrefix: z.string().optional(),
  url: z.string().url().optional(),
  auth: z.enum(["none", "secret"]).default("none"),
  allowedQueryParams: z.array(z.string()).default([]),
  binary: z.boolean().default(false),
  cacheTtlSeconds: z.number().int().min(0).max(86400).default(0),
});
export type WidgetProxyRule = z.infer<typeof WidgetProxyRuleSchema>;

export const WidgetSizeSchema = z.object({
  w: z.number().min(0.5).max(24),
  h: z.number().min(0.5).max(24),
  minW: z.number().min(0.5).max(24).default(1),
  minH: z.number().min(0.5).max(24).default(1),
});
export type WidgetSize = z.infer<typeof WidgetSizeSchema>;

export const WidgetManifestSchema = z.object({
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9._-]{1,63}$/,
      "Widget ID must be lowercase alphanumeric with dots, hyphens, or underscores.",
    ),
  name: z.string().min(1).max(80),
  version: z.string().min(1).max(32),
  author: z.string().min(1).max(80).default("unknown"),
  description: z.string().max(300).default(""),
  category: z.string().min(1).max(40).default("custom"),
  renderer: WidgetRendererSchema.default("module"),
  entry: z.string().optional(),
  styles: z.string().optional(),
  defaultSize: WidgetSizeSchema,
  supportsFrameless: z.boolean().default(true),
  configSchema: z.record(z.string(), WidgetConfigFieldSchema).default({}),
  proxyRules: z.array(WidgetProxyRuleSchema).default([]),
});
export type WidgetManifest = z.infer<typeof WidgetManifestSchema>;

export const WidgetRegistryEntrySchema = z.object({
  id: z.string(),
  source: WidgetSourceSchema,
  manifest: WidgetManifestSchema,
  version: z.string(),
  enabled: z.boolean(),
  sourceUrl: z.string().nullable(),
  installedAt: z.number(),
});
export type WidgetRegistryEntry = z.infer<typeof WidgetRegistryEntrySchema>;

export const UpdateWidgetRegistryEntrySchema = z.object({
  enabled: z.boolean(),
});
export type UpdateWidgetRegistryEntry = z.infer<typeof UpdateWidgetRegistryEntrySchema>;

const halfStepNumber = (min: number, max: number) =>
  z
    .number()
    .min(min)
    .max(max)
    .refine((v) => Math.abs(v * 2 - Math.round(v * 2)) < 1e-6, "Must be in 0.5-unit increments.");

export const WidgetInstanceSchema = z.object({
  id: z.string(),
  widgetId: z.string(),
  titleOverride: z.string().nullable(),
  x: halfStepNumber(0, 23.5),
  y: halfStepNumber(0, 200),
  w: halfStepNumber(0.5, 24),
  h: halfStepNumber(0.5, 24),
  mobileOrder: z.number().int().min(0),
  frameless: z.boolean(),
  adminOnly: z.boolean(),
  config: z.record(z.string(), z.unknown()),
});
export type WidgetInstance = z.infer<typeof WidgetInstanceSchema>;

export const CreateWidgetInstanceSchema = z.object({
  widgetId: z.string().min(1),
  titleOverride: z.string().trim().max(80).nullable().optional(),
  x: halfStepNumber(0, 23.5).optional(),
  y: halfStepNumber(0, 200).optional(),
  w: halfStepNumber(0.5, 24).optional(),
  h: halfStepNumber(0.5, 24).optional(),
  mobileOrder: z.number().int().min(0).optional(),
  frameless: z.boolean().optional(),
  adminOnly: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});
export type CreateWidgetInstance = z.infer<typeof CreateWidgetInstanceSchema>;

export const UpdateWidgetInstanceSchema = z.object({
  titleOverride: z.string().trim().max(80).nullable().optional(),
  x: halfStepNumber(0, 23.5).optional(),
  y: halfStepNumber(0, 200).optional(),
  w: halfStepNumber(0.5, 24).optional(),
  h: halfStepNumber(0.5, 24).optional(),
  mobileOrder: z.number().int().min(0).optional(),
  frameless: z.boolean().optional(),
  adminOnly: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateWidgetInstance = z.infer<typeof UpdateWidgetInstanceSchema>;

export const LayoutItemPatchSchema = z.object({
  id: z.string().min(1),
  x: halfStepNumber(0, 23.5),
  y: halfStepNumber(0, 200),
  w: halfStepNumber(0.5, 24),
  h: halfStepNumber(0.5, 24),
  mobileOrder: z.number().int().min(0).optional(),
});
export type LayoutItemPatch = z.infer<typeof LayoutItemPatchSchema>;

export const BatchUpdateLayoutSchema = z.object({
  items: z.array(LayoutItemPatchSchema).max(200),
});
export type BatchUpdateLayout = z.infer<typeof BatchUpdateLayoutSchema>;

export const ApplyPresetSchema = z.object({
  preset: LayoutPresetSchema,
});
export type ApplyPresetRequest = z.infer<typeof ApplyPresetSchema>;

export const CustomPresetSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  widgetCount: z.number().int().min(0),
  gridColumns: z.number().int().min(4).max(24),
  subgridPositioning: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type CustomPresetSummary = z.infer<typeof CustomPresetSummarySchema>;

export const CreateCustomPresetSchema = z.object({
  name: z.string().trim().min(1, "Preset name is required.").max(60),
  description: z.string().trim().max(160).optional().default(""),
});
export type CreateCustomPresetRequest = z.input<typeof CreateCustomPresetSchema>;

export const UpdateCustomPresetSchema = z.object({
  name: z.string().trim().min(1, "Preset name is required.").max(60).optional(),
  description: z.string().trim().max(160).optional(),
  overwriteWithCurrent: z.boolean().optional(),
});
export type UpdateCustomPresetRequest = z.infer<typeof UpdateCustomPresetSchema>;

export const WidgetKvSetSchema = z.object({
  value: z.unknown(),
});
export type WidgetKvSetRequest = z.infer<typeof WidgetKvSetSchema>;

export function extractDefaultConfig(manifest: WidgetManifest): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(manifest.configSchema)) {
    if (field.default !== undefined) {
      defaults[key] = field.default;
    }
  }
  return defaults;
}
