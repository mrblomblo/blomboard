import { z } from "zod";

export const ConnectionTypeSchema = z.enum([
  "blombooru",
  "blombook",
  "blombrain",
  "generic",
]);
export type ConnectionType = z.infer<typeof ConnectionTypeSchema>;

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

export const WidgetProxyRuleSchema = z.object({
  id: z.string().min(1).max(64),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
  path: z.string().optional(),
  pathPrefix: z.string().optional(),
  url: z.string().url().optional(),
  auth: z.enum(["none", "connection", "secret"]).default("none"),
  allowedQueryParams: z.array(z.string()).default([]),
  binary: z.boolean().default(false),
  cacheTtlSeconds: z.number().int().min(0).max(86400).default(0),
});
export type WidgetProxyRule = z.infer<typeof WidgetProxyRuleSchema>;

export const WidgetSizeSchema = z.object({
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(24),
  minW: z.number().int().min(1).max(12).default(1),
  minH: z.number().int().min(1).max(24).default(1),
});
export type WidgetSize = z.infer<typeof WidgetSizeSchema>;

export const WidgetManifestSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{1,63}$/, "Widget ID must be lowercase alphanumeric with dots, hyphens, or underscores."),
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
  connectionType: ConnectionTypeSchema.optional(),
  configSchema: z.record(z.string(), z.unknown()).default({}),
  proxyRules: z.array(WidgetProxyRuleSchema).default([]),
});
export type WidgetManifest = z.infer<typeof WidgetManifestSchema>;
