import { z } from "zod";

const bangSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^!+/, ""))
  .refine(
    (v) => v.length === 0 || /^[a-z0-9][a-z0-9_-]{0,15}$/.test(v),
    "Bang must be 1 to 16 lowercase letters, numbers, hyphens, or underscores.",
  )
  .transform((v) => (v.length === 0 ? null : v));

const searchUrlTemplateSchema = z
  .string()
  .trim()
  .min(1, "Search URL template is required.")
  .max(1024)
  .refine(
    (v) => /^https?:\/\//i.test(v) && v.includes("%s"),
    "URL template must start with http:// or https:// and contain %s for the query.",
  );

export const SearchEngineSchema = z.object({
  id: z.string(),
  name: z.string(),
  urlTemplate: z.string(),
  bang: z.string().nullable(),
  isDefault: z.boolean(),
  sortOrder: z.number().int(),
});
export type SearchEngine = z.infer<typeof SearchEngineSchema>;

export const CreateSearchEngineSchema = z.object({
  name: z.string().trim().min(1, "Engine name is required.").max(60),
  urlTemplate: searchUrlTemplateSchema,
  bang: bangSchema.nullable().optional(),
  isDefault: z.boolean().optional(),
});
export type CreateSearchEngineRequest = z.infer<typeof CreateSearchEngineSchema>;

export const UpdateSearchEngineSchema = z.object({
  name: z.string().trim().min(1, "Engine name is required.").max(60).optional(),
  urlTemplate: searchUrlTemplateSchema.optional(),
  bang: bangSchema.nullable().optional(),
  isDefault: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateSearchEngineRequest = z.infer<typeof UpdateSearchEngineSchema>;

const CurrencyProviderFields = {
  mode: z.enum(["frankfurter", "custom"]),
  customUrl: z.string().trim().max(1024),
  baseField: z.string().trim().max(64),
  ratesPath: z.string().trim().max(128),
  apiKeyHeader: z.string().trim().max(64),
  apiKeyQueryParam: z.string().trim().max(64),
  ttlHours: z.number().int().min(1).max(168),
};

export const CurrencyProviderConfigSchema = z.object({
  mode: CurrencyProviderFields.mode.default("frankfurter"),
  customUrl: CurrencyProviderFields.customUrl.default(""),
  baseField: CurrencyProviderFields.baseField.default("base"),
  ratesPath: CurrencyProviderFields.ratesPath.default("rates"),
  apiKeyHeader: CurrencyProviderFields.apiKeyHeader.default(""),
  apiKeyQueryParam: CurrencyProviderFields.apiKeyQueryParam.default(""),
  ttlHours: CurrencyProviderFields.ttlHours.default(12),
});
export type CurrencyProviderConfig = z.infer<typeof CurrencyProviderConfigSchema>;

export const UpdateCurrencyProviderConfigSchema = z
  .object({
    ...CurrencyProviderFields,
    apiKey: z.string().max(512).nullable(),
  })
  .partial();
export type UpdateCurrencyProviderConfigRequest = z.infer<
  typeof UpdateCurrencyProviderConfigSchema
>;

export const CurrencyRatesPayloadSchema = z.object({
  base: z.string(),
  rates: z.record(z.string(), z.number()),
  fetchedAt: z.number(),
  provider: z.string(),
  stale: z.boolean(),
});
export type CurrencyRatesPayload = z.infer<typeof CurrencyRatesPayloadSchema>;

export const AutocompleteProviderSchema = z.enum([
  "duckduckgo",
  "google",
  "wikipedia",
  "brave",
  "custom",
]);
export type AutocompleteProvider = z.infer<typeof AutocompleteProviderSchema>;

export const AutocompleteAuthTypeSchema = z.enum(["none", "bearer", "header", "query"]);
export type AutocompleteAuthType = z.infer<typeof AutocompleteAuthTypeSchema>;

export const AutocompleteResponseFormatSchema = z.enum(["auto", "opensearch", "json-path"]);
export type AutocompleteResponseFormat = z.infer<typeof AutocompleteResponseFormatSchema>;

const AutocompleteConfigFields = {
  enabled: z.boolean(),
  provider: AutocompleteProviderSchema,
  customUrl: z.string().trim().max(1024),
  responseFormat: AutocompleteResponseFormatSchema,
  resultsPath: z.string().trim().max(128),
  itemField: z.string().trim().max(64),
  authType: AutocompleteAuthTypeSchema,
  apiKeyHeader: z.string().trim().max(64),
  apiKeyQueryParam: z.string().trim().max(64),
  maxSuggestions: z.number().int().min(1).max(10),
};

export const SearchAutocompleteConfigSchema = z.object({
  enabled: AutocompleteConfigFields.enabled.default(false),
  provider: AutocompleteConfigFields.provider.default("duckduckgo"),
  customUrl: AutocompleteConfigFields.customUrl.default(""),
  responseFormat: AutocompleteConfigFields.responseFormat.default("auto"),
  resultsPath: AutocompleteConfigFields.resultsPath.default(""),
  itemField: AutocompleteConfigFields.itemField.default(""),
  authType: AutocompleteConfigFields.authType.default("none"),
  apiKeyHeader: AutocompleteConfigFields.apiKeyHeader.default(""),
  apiKeyQueryParam: AutocompleteConfigFields.apiKeyQueryParam.default(""),
  maxSuggestions: AutocompleteConfigFields.maxSuggestions.default(5),
});
export type SearchAutocompleteConfig = z.infer<typeof SearchAutocompleteConfigSchema>;

export const UpdateSearchAutocompleteConfigSchema = z
  .object({
    ...AutocompleteConfigFields,
    apiKey: z.string().max(512).nullable(),
  })
  .partial();
export type UpdateSearchAutocompleteConfigRequest = z.infer<
  typeof UpdateSearchAutocompleteConfigSchema
>;

export const SearchAutocompleteResponseSchema = z.object({
  enabled: z.boolean(),
  provider: AutocompleteProviderSchema,
  suggestions: z.array(z.string()),
});
export type SearchAutocompleteResponse = z.infer<typeof SearchAutocompleteResponseSchema>;
