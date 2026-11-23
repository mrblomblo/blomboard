import { z } from "zod";

export const USERNAME_MIN_LENGTH = 1;
export const USERNAME_MAX_LENGTH = 50;
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 50;

export const LayoutPresetSchema = z.enum(["minimal", "blom-suite", "blank"]);
export type LayoutPreset = z.infer<typeof LayoutPresetSchema>;

export const UsernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN_LENGTH, `Username must be at least ${USERNAME_MIN_LENGTH} character.`)
  .max(USERNAME_MAX_LENGTH, `Username must be at most ${USERNAME_MAX_LENGTH} characters.`);

export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);

export const OnboardingRequestSchema = z.object({
  username: UsernameSchema,
  password: PasswordSchema,
  secureMode: z.boolean().default(false),
  layoutPreset: LayoutPresetSchema.default("minimal"),
  siteTitle: z.string().trim().min(1).max(60).default("Blomboard"),
});
export type OnboardingRequest = z.infer<typeof OnboardingRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1, "Username is required."),
  password: z.string().min(1, "Password is required."),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthStatusSchema = z.object({
  onboarded: z.boolean(),
  authenticated: z.boolean(),
  username: z.string().nullable(),
  secureMode: z.boolean(),
  demoMode: z.boolean(),
  siteTitle: z.string(),
  layoutPreset: LayoutPresetSchema,
});
export type AuthStatus = z.infer<typeof AuthStatusSchema>;
