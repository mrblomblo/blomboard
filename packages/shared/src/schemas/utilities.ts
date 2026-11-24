import { z } from "zod";

export const NoteTodoItemSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().max(400),
  done: z.boolean(),
});
export type NoteTodoItem = z.infer<typeof NoteTodoItemSchema>;

export const NoteSketchItemSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(120).default("Sketch"),
  svg: z.string().max(256 * 1024),
  updatedAt: z.number(),
});
export type NoteSketchItem = z.infer<typeof NoteSketchItemSchema>;

export const NoteDataSchema = z.object({
  instanceId: z.string(),
  title: z.string().max(120).default(""),
  content: z.string().max(128 * 1024).default(""),
  todos: z.array(NoteTodoItemSchema).max(500).default([]),
  sketches: z.array(NoteSketchItemSchema).max(30).default([]),
  updatedAt: z.number(),
});
export type NoteData = z.infer<typeof NoteDataSchema>;

export const UpdateNoteSchema = z.object({
  title: z.string().max(120).optional(),
  content: z.string().max(128 * 1024).optional(),
  todos: z.array(NoteTodoItemSchema).max(500).optional(),
  sketches: z.array(NoteSketchItemSchema).max(30).optional(),
});
export type UpdateNoteRequest = z.infer<typeof UpdateNoteSchema>;

export const HealthCheckTargetSchema = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().min(1).max(512),
});
export type HealthCheckTarget = z.infer<typeof HealthCheckTargetSchema>;

export const HealthCheckRequestSchema = z.object({
  targets: z.array(HealthCheckTargetSchema).max(30),
});
export type HealthCheckRequest = z.infer<typeof HealthCheckRequestSchema>;

export interface HealthCheckResult {
  name: string;
  url: string;
  status: "up" | "degraded" | "down";
  statusCode: number | null;
  latencyMs: number | null;
  error: string | null;
  checkedAt: number;
}

export interface WeatherForecastDay {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipProb?: number;
  sunrise?: string;
  sunset?: string;
}

export interface WeatherPayload {
  locationName: string;
  country: string;
  units: "celsius" | "fahrenheit";
  current: {
    temp: number;
    feelsLike: number;
    weatherCode: number;
    windSpeed: number;
    humidity: number;
    isDay?: boolean;
    precipitation?: number;
  };
  daily: WeatherForecastDay[];
  fetchedAt: number;
  stale: boolean;
}

export const RssFetchRequestSchema = z.object({
  feeds: z.array(z.string().trim().url()).min(1).max(15),
  limit: z.number().int().min(1).max(50).default(10),
});
export type RssFetchRequest = z.infer<typeof RssFetchRequestSchema>;

export interface RssFeedItem {
  title: string;
  link: string;
  source: string;
  publishedAt: number | null;
}

export interface RssFeedResponse {
  items: RssFeedItem[];
  errors: string[];
}
