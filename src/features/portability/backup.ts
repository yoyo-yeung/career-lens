import { z } from "zod";
import {
  jobApplicationSchema,
  applicationActivitySchema,
  type Snapshot,
  type Changes,
} from "../../domain/application";
import {
  portableStateSchema,
  type PortableState,
} from "../../domain/portable-state";
const recordsSchema = z.object({
  jobs: jobApplicationSchema.array(),
  activities: applicationActivitySchema.array(),
});
const legacySchema = recordsSchema.extend({
  format: z.literal("CareerLens"),
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
});
const backupSchema = recordsSchema.extend({
  format: z.literal("CareerLens"),
  version: z.literal(2),
  exportedAt: z.iso.datetime(),
  portable: portableStateSchema,
});
export type Backup = z.infer<typeof backupSchema>;
function unique(ids: string[], label: string) {
  if (new Set(ids).size !== ids.length)
    throw new Error("Duplicate " + label + " ID in backup.");
}
function checkMessageConflicts(
  retained: PortableState["emailMatches"],
  incoming: PortableState["emailMatches"],
) {
  const accountsByMessage = new Map<string, Set<string | undefined>>();
  for (const match of retained) {
    const key = JSON.stringify([match.provider, match.messageId]);
    const accounts = accountsByMessage.get(key) ?? new Set();
    accounts.add(match.accountKey);
    accountsByMessage.set(key, accounts);
  }
  for (const match of incoming) {
    const accounts = accountsByMessage.get(
      JSON.stringify([match.provider, match.messageId]),
    );
    if (
      accounts &&
      (accounts.has(match.accountKey) ||
        accounts.has(undefined) ||
        !match.accountKey)
    )
      throw new Error(
        "Email message is already matched to an unrelated local application.",
      );
  }
}
export function validateBackup(input: unknown): Backup {
  const version = z
    .object({ format: z.literal("CareerLens"), version: z.number() })
    .parse(input).version;
  if (version !== 1 && version !== 2)
    throw new Error("Unsupported backup version " + version);
  const backup =
    version === 1
      ? backupSchema.parse({
          ...legacySchema.parse(input),
          version: 2,
          portable: { emailMatches: [] },
        })
      : backupSchema.parse(input);
  unique(
    backup.jobs.map((j) => j.id),
    "application",
  );
  unique(
    backup.activities.map((a) => a.id),
    "activity",
  );
  unique(
    backup.portable.emailMatches.map((m) => m.id),
    "email match",
  );
  const ids = new Set(backup.jobs.map((j) => j.id));
  if (
    backup.activities.some((a) => !ids.has(a.applicationId)) ||
    backup.portable.emailMatches.some((m) => !ids.has(m.applicationId))
  )
    throw new Error("Backup contains a relationship to a missing application.");
  return backup;
}
export function exportBackup(
  snapshot: Snapshot,
  preferences?: PortableState["preferences"],
) {
  const portable = {
    ...snapshot.portable,
    emailMatches: snapshot.portable?.emailMatches ?? [],
    preferences: preferences ?? snapshot.portable?.preferences,
  };
  return JSON.stringify(
    validateBackup({
      format: "CareerLens",
      version: 2,
      exportedAt: new Date().toISOString(),
      jobs: snapshot.jobs,
      activities: snapshot.activities,
      portable,
    }),
    null,
    2,
  );
}
export function parseBackup(text: string) {
  return validateBackup(JSON.parse(text.replace(/^\uFEFF/, "")));
}
export function planRestore(
  current: Snapshot,
  input: Backup,
  mode: "merge" | "replace",
): Changes {
  const backup = validateBackup(input);
  const incoming = new Set(backup.jobs.map((j) => j.id));
  const remove = current.jobs
    .filter((j) => mode === "replace" || incoming.has(j.id))
    .map((j) => j.id);
  const removed = new Set(remove);
  const retained = current.activities.filter(
    (a) => !removed.has(a.applicationId),
  );
  const retainedIds = new Set(retained.map((a) => a.id));
  if (backup.activities.some((a) => retainedIds.has(a.id)))
    throw new Error(
      "Activity ID conflicts with an unrelated local application.",
    );
  const retainedMatches =
    mode === "merge"
      ? (current.portable?.emailMatches ?? []).filter(
          (m) => !removed.has(m.applicationId),
        )
      : [];
  const emailMatches = [...retainedMatches, ...backup.portable.emailMatches];
  unique(
    emailMatches.map((m) => m.id),
    "email match",
  );
  checkMessageConflicts(retainedMatches, backup.portable.emailMatches);
  return {
    remove,
    save: backup.jobs,
    append: backup.activities,
    portable: {
      preferences:
        backup.portable.preferences ??
        (mode === "merge" ? current.portable?.preferences : undefined),
      emailPreferences:
        backup.portable.emailPreferences ??
        (mode === "merge" ? current.portable?.emailPreferences : undefined),
      skillProfile:
        backup.portable.skillProfile ??
        (mode === "merge" ? current.portable?.skillProfile : undefined),
      emailMatches,
    },
  };
}
