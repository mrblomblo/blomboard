import { z } from "zod";

const bookmarkUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required.")
  .max(2048)
  .refine(
    (val) => /^https?:\/\//i.test(val),
    "URL must start with http:// or https://.",
  );

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  sortOrder: z.number().int(),
  isHidden: z.boolean(),
});
export type Category = z.infer<typeof CategorySchema>;

export const CreateCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required.").max(60),
  isHidden: z.boolean().optional(),
});
export type CreateCategoryRequest = z.infer<typeof CreateCategorySchema>;

export const UpdateCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required.").max(60).optional(),
  isHidden: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateCategoryRequest = z.infer<typeof UpdateCategorySchema>;

export const ReorderIdsSchema = z.object({
  ids: z.array(z.string().min(1)).max(2000),
});
export type ReorderIdsRequest = z.infer<typeof ReorderIdsSchema>;

export const BookmarkSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  iconPath: z.string().nullable(),
  isFavorite: z.boolean(),
  sortOrder: z.number().int(),
  categoryIds: z.array(z.string()),
  createdAt: z.number(),
});
export type Bookmark = z.infer<typeof BookmarkSchema>;

export const CreateBookmarkSchema = z.object({
  name: z.string().trim().min(1, "Bookmark name is required.").max(120),
  url: bookmarkUrlSchema,
  iconPath: z.string().max(512).nullable().optional(),
  isFavorite: z.boolean().optional(),
  categoryIds: z.array(z.string()).optional(),
  fetchFavicon: z.boolean().optional(),
});
export type CreateBookmarkRequest = z.infer<typeof CreateBookmarkSchema>;

export const UpdateBookmarkSchema = z.object({
  name: z.string().trim().min(1, "Bookmark name is required.").max(120).optional(),
  url: bookmarkUrlSchema.optional(),
  iconPath: z.string().max(512).nullable().optional(),
  isFavorite: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  categoryIds: z.array(z.string()).optional(),
});
export type UpdateBookmarkRequest = z.infer<typeof UpdateBookmarkSchema>;

export const FetchFaviconSchema = z.object({
  url: bookmarkUrlSchema,
});
export type FetchFaviconRequest = z.infer<typeof FetchFaviconSchema>;

export const ImportBookmarksHtmlSchema = z.object({
  html: z.string().min(1, "HTML content is required.").max(5 * 1024 * 1024),
});
export type ImportBookmarksHtmlRequest = z.infer<typeof ImportBookmarksHtmlSchema>;
