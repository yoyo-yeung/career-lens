import { z } from 'zod';
import { applicationActivitySchema, jobApplicationSchema } from './application';
import { emailMatchSchema, preferencesSchema } from './preferences';
import { emailUpdateSchema } from './email/models';

const backupData = z.object({
  applications: z.array(jobApplicationSchema),
  activities: z.array(applicationActivitySchema),
});
export const backupSchema = z
  .discriminatedUnion('version', [
    backupData.extend({ version: z.literal(1) }),
    backupData.extend({
      version: z.literal(2),
      preferences: preferencesSchema,
      emailMatches: z.array(emailMatchSchema),
      emailUpdates: z.array(emailUpdateSchema).optional(),
    }),
  ])
  .superRefine((backup, context) => {
    const ids = new Set(backup.applications.map((record) => record.id));
    const related =
      backup.version === 2
        ? [...backup.activities, ...backup.emailMatches]
        : backup.activities;
    const updates = backup.version === 2 ? (backup.emailUpdates ?? []) : [];
    const activityById = new Map(
      backup.activities.map((activity) => [activity.id, activity]),
    );
    const providerKeys = updates.flatMap((update) =>
      update.providerKey ? [update.providerKey] : [],
    );
    const unkeyedFingerprints = new Set(
      updates
        .filter((update) => !update.providerKey)
        .map((update) => update.fingerprint),
    );
    const duplicateContent = updates.some(
      (update) =>
        update.providerKey && unkeyedFingerprints.has(update.fingerprint),
    );
    if (
      new Set(updates.map((update) => update.id)).size !== updates.length ||
      new Set(providerKeys).size !== providerKeys.length ||
      duplicateContent ||
      updates.some(
        (update) =>
          update.candidates.some(
            (candidate) => !ids.has(candidate.applicationId),
          ) ||
          (update.applicationId && !ids.has(update.applicationId)) ||
          (update.activityId &&
            activityById.get(update.activityId)?.applicationId !==
              update.applicationId),
      )
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Backup contains duplicate or orphaned email update references',
      });
    }
    if (
      ids.size !== backup.applications.length ||
      new Set(backup.activities.map((event) => event.id)).size !==
        backup.activities.length ||
      (backup.version === 2 &&
        new Set(backup.emailMatches.map((match) => match.id)).size !==
          backup.emailMatches.length) ||
      related.some((record) => !ids.has(record.applicationId))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Backup contains duplicate IDs or orphaned related records',
      });
    }
  });
export type Backup = z.infer<typeof backupSchema>;
export type CurrentBackup = Extract<Backup, { version: 2 }>;

export function parseBackup(text: string): Backup {
  const value: unknown = JSON.parse(text);
  if (
    typeof value === 'object' &&
    value !== null &&
    'version' in value &&
    value.version !== 1 &&
    value.version !== 2
  ) {
    throw new Error(
      'Unsupported backup version. Use a compatible CareerLens backup.',
    );
  }
  return backupSchema.parse(value);
}
