import { skillProfileSchema } from "./skills";
import { z } from "zod";
export const preferencesSchema = z
  .object({ dark: z.boolean(), table: z.boolean() })
  .strict();
export const emailMatchSchema = z
  .object({
    id: z.string().min(1),
    applicationId: z.string().min(1),
    provider: z.enum(["gmail", "outlook", "manual", "demo"]),
    accountKey: z.string().min(1).optional(),
    messageId: z.string().min(1),
    matchedAt: z.iso.datetime(),
  })
  .strict();
export const emailPreferencesSchema = z
  .object({
    days: z.number().int().min(1).max(90),
    intervalMinutes: z.union([
      z.literal(0),
      z.literal(5),
      z.literal(15),
      z.literal(30),
    ]),
    syncOnConnect: z.boolean(),
  })
  .strict();
export type EmailPreferences = z.infer<typeof emailPreferencesSchema>;
export const portableStateSchema = z
  .object({
    preferences: preferencesSchema.optional(),
    emailPreferences: emailPreferencesSchema.optional(),
    skillProfile: skillProfileSchema.optional(),
    emailMatches: z.array(emailMatchSchema),
  })
  .strict();
export type PortableState = z.infer<typeof portableStateSchema>;
