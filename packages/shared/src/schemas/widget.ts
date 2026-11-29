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
  type: z.enum([
    "string",
    "number",
    "range",
    "boolean",
    "select",
    "textarea",
    "url",
    "secret",
    "color",
    "audio",
  ]),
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
  authHeader: z.string().trim().max(64).optional(),
  authQueryParam: z.string().trim().max(64).optional(),
  allowedQueryParams: z.array(z.string()).default([]),
  binary: z.boolean().default(false),
  cacheTtlSeconds: z.number().int().min(0).max(86400).default(0),
});
export type WidgetProxyRule = z.infer<typeof WidgetProxyRuleSchema>;

export const DeclarativeTemplateSchema = z.enum([
  "stat-grid",
  "item-list",
  "media-grid",
  "key-value",
]);
export type DeclarativeTemplate = z.infer<typeof DeclarativeTemplateSchema>;

export const DeclarativeToneSchema = z.enum([
  "default",
  "primary",
  "success",
  "warning",
  "danger",
  "info",
]);
export type DeclarativeTone = z.infer<typeof DeclarativeToneSchema>;

export const DeclarativeFieldMappingSchema = z.object({
  label: z.string().trim().min(1).max(60),
  path: z.string().trim().max(200),
  suffix: z.string().max(24).optional().default(""),
  tone: DeclarativeToneSchema.optional().default("default"),
});
export type DeclarativeFieldMapping = z.infer<typeof DeclarativeFieldMappingSchema>;

export const DeclarativeWidgetSpecSchema = z.object({
  template: DeclarativeTemplateSchema.default("stat-grid"),
  ruleId: z.string().min(1).max(64).default("fetch"),
  refreshSeconds: z.number().int().min(0).max(86400).default(60),
  fields: z.array(DeclarativeFieldMappingSchema).max(20).default([]),
  itemsPath: z.string().trim().max(200).default(""),
  maxItems: z.number().int().min(1).max(50).default(8),
  titlePath: z.string().trim().max(120).default("title"),
  subtitlePath: z.string().trim().max(120).default(""),
  metaPath: z.string().trim().max(120).default(""),
  linkPath: z.string().trim().max(120).default("url"),
  imagePath: z.string().trim().max(120).default("image"),
  badgePath: z.string().trim().max(120).default(""),
  emptyMessage: z.string().trim().max(160).default("No data returned."),
});
export type DeclarativeWidgetSpec = z.infer<typeof DeclarativeWidgetSpecSchema>;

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
  declarative: DeclarativeWidgetSpecSchema.optional(),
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

export const WidgetInstallUrlSchema = z.object({
  url: z.string().trim().url("Enter a valid http:// or https:// URL."),
});
export type WidgetInstallUrlRequest = z.infer<typeof WidgetInstallUrlSchema>;

export interface WidgetPermissionReview {
  manifest: WidgetManifest;
  resolvedSourceType: "manifest" | "zip";
  resolvedUrl: string;
  alreadyInstalled: boolean;
  isBuiltinConflict: boolean;
  permissions: {
    renderer: WidgetRenderer;
    executesJavaScript: boolean;
    proxyDomains: string[];
    usesSecrets: boolean;
    proxyRules: WidgetProxyRule[];
  };
}

export const SaveWidgetFilesSchema = z.object({
  manifestJson: z.string().min(2).max(128 * 1024),
  entryCode: z.string().max(512 * 1024).optional().default(""),
  styleCss: z.string().max(256 * 1024).optional().default(""),
});
export type SaveWidgetFilesRequest = z.input<typeof SaveWidgetFilesSchema>;

export const ForkWidgetSchema = z.object({
  newId: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9][a-z0-9._-]{1,63}$/,
      "Widget ID must be lowercase alphanumeric with dots, hyphens, or underscores.",
    ),
  newName: z.string().trim().min(1, "Widget name is required.").max(80),
});
export type ForkWidgetRequest = z.infer<typeof ForkWidgetSchema>;

export const CreateNoCodeWidgetSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9][a-z0-9._-]{1,63}$/,
      "Widget ID must be lowercase alphanumeric with dots, hyphens, or underscores.",
    ),
  name: z.string().trim().min(1, "Widget name is required.").max(80),
  description: z.string().trim().max(300).optional().default(""),
  targetUrl: z.string().trim().url("Enter a valid http:// or https:// API URL."),
  authMode: z.enum(["none", "bearer", "header", "query"]).default("none"),
  authHeader: z.string().trim().max(64).optional().default(""),
  authQueryParam: z.string().trim().max(64).optional().default(""),
  cacheTtlSeconds: z.number().int().min(0).max(86400).default(60),
  defaultW: z.number().min(1).max(24).default(4),
  defaultH: z.number().min(1).max(24).default(3),
  declarative: DeclarativeWidgetSpecSchema,
});
export type CreateNoCodeWidgetRequest = z.input<typeof CreateNoCodeWidgetSchema>;

export const TestNoCodeEndpointSchema = z.object({
  url: z.string().trim().url("Enter a valid http:// or https:// API URL."),
  authMode: z.enum(["none", "bearer", "header", "query"]).default("none"),
  authHeader: z.string().trim().max(64).optional().default(""),
  authQueryParam: z.string().trim().max(64).optional().default(""),
  apiKey: z.string().max(512).optional().default(""),
});
export type TestNoCodeEndpointRequest = z.input<typeof TestNoCodeEndpointSchema>;

export interface WidgetFilesPayload {
  id: string;
  source: WidgetSource;
  manifest: WidgetManifest;
  manifestJson: string;
  entryCode: string;
  styleCss: string;
}

export function extractDefaultConfig(manifest: WidgetManifest): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(manifest.configSchema)) {
    if (field.default !== undefined) {
      defaults[key] = field.default;
    }
  }
  return defaults;
}
