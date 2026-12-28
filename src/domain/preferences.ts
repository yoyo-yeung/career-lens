import { z } from 'zod';
import { freeModelSchema, summaryModeSchema } from './jobs/captureSchema';

export const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark']).default('light'),
  aiEnabled: z.boolean().default(false),
  aiExtraction: z.boolean().default(false),
  summaryMode: summaryModeSchema.default('disabled'),
  openRouterModel: freeModelSchema.default('openrouter/free'),
  backupReminderDays: z
    .union([z.literal(0), z.literal(7), z.literal(30), z.literal(90)])
    .default(30),
  lastBackupAt: z.string().datetime().optional(),
  reminderStartedAt: z.string().datetime().optional(),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export function backupReminderDue(preferences: Preferences, now = new Date()) {
  if (!preferences.backupReminderDays) return false;
  const baseline = preferences.lastBackupAt ?? preferences.reminderStartedAt;
  return Boolean(
    baseline &&
    now.getTime() - Date.parse(baseline) >=
      preferences.backupReminderDays * 86400000,
  );
}

// Only matching decisions and application links are portable. No mailbox content,
// provider credentials, message bodies or authentication state are represented.
export const emailMatchSchema = z.object({
  id: z.string().min(1),
  applicationId: z.string().min(1),
  matchedAt: z.string().datetime(),
  decision: z.enum(['suggested', 'confirmed', 'dismissed']),
  confidence: z.number().min(0).max(1).optional(),
});
export type EmailMatch = z.infer<typeof emailMatchSchema>;
