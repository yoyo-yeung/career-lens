import { z } from "zod";
export const preferencesSchema = z
  .object({ dark: z.boolean(), table: z.boolean() })
  .strict();
export const emailMatchSchema = z
  .object({
    id: z.string().min(1),
    applicationId: z.string().min(1),
    provider: z.enum(["gmail", "outlook"]),
    messageId: z.string().min(1),
    matchedAt: z.iso.datetime(),
  })
  .strict();
export const portableStateSchema = z
  .object({
    preferences: preferencesSchema.optional(),
    emailMatches: z.array(emailMatchSchema),
  })
  .strict();
export type PortableState = z.infer<typeof portableStateSchema>;
