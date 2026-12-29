import Dexie, { type Table } from 'dexie';
import {
  emailUpdateSchema,
  categoryLabels,
  type EmailUpdate,
  emailReviewSchema,
  type EmailReview,
} from '../domain/email/models';
import { statusChangeBlock } from '../domain/email/chronology';
import {
  applicationActivitySchema,
  jobApplicationSchema,
  type ApplicationActivity,
  type JobApplication,
} from '../domain/application';
import {
  backupSchema,
  type Backup,
  type CurrentBackup,
} from '../domain/backup';
import {
  emailMatchSchema,
  preferencesSchema,
  type EmailMatch,
  type Preferences,
} from '../domain/preferences';

export type Change = {
  before?: JobApplication;
  after: JobApplication;
  activity: ApplicationActivity;
};
export type Snapshot = Omit<CurrentBackup, 'version'>;
export type RestoreMode = 'merge' | 'replace';
export interface ApplicationRepository {
  list(): Promise<JobApplication[]>;
  activities(id: string): Promise<ApplicationActivity[]>;
  commit(
    changes: Change[],
    expectedApplications?: JobApplication[],
  ): Promise<void>;
  snapshot(): Promise<Snapshot>;
  importRecords(
    applications: JobApplication[],
    activities: ApplicationActivity[],
  ): Promise<number>;
}
type PreferenceRecord = { id: 'workspace'; value: Preferences };
export class CareerLensDatabase extends Dexie {
  applications!: Table<JobApplication, string>;
  activities!: Table<ApplicationActivity, string>;
  preferences!: Table<PreferenceRecord, string>;
  emailMatches!: Table<EmailMatch, string>;
  emailUpdates!: Table<EmailUpdate, string>;

  constructor(name = 'careerlens-db') {
    super(name);
    this.version(1).stores({
      applications: 'id, status, company, updatedAt, followUpDate',
      activities: 'id, applicationId, timestamp',
    });
    // Additive migration: preserve applications and activity history.
    this.version(2).stores({
      preferences: 'id',
      emailMatches: 'id, applicationId',
    });
    this.version(3).stores({
      emailUpdates:
        'id, &providerKey, fingerprint, threadKey, state, applicationId',
    });
    // Scrub explicitly identifiable credentials from previously saved vacancy URLs.
    this.version(4)
      .stores({})
      .upgrade(async (transaction) => {
        await transaction
          .table<JobApplication>('applications')
          .toCollection()
          .modify((record) => {
            const validated = jobApplicationSchema.parse(record);
            if (record.jobUrl !== validated.jobUrl)
              record.jobUrl = validated.jobUrl;
          });
      });
  }
}
const same = (first: unknown, second: unknown) =>
  JSON.stringify(first) === JSON.stringify(second);
const sameApplications = (
  first: JobApplication[],
  second: JobApplication[],
) => {
  const byId = (a: JobApplication, b: JobApplication) =>
    a.id.localeCompare(b.id);
  return same([...first].sort(byId), [...second].sort(byId));
};

export class IndexedDBApplicationRepository implements ApplicationRepository {
  constructor(
    private db = new CareerLensDatabase(),
    private defaults = preferencesSchema.parse({}),
  ) {}

  async list() {
    return (await this.db.applications.toArray()).map((value) =>
      jobApplicationSchema.parse(value),
    );
  }

  async activities(id: string) {
    return (
      await this.db.activities.where('applicationId').equals(id).toArray()
    )
      .map((value) => applicationActivitySchema.parse(value))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }

  async preferences() {
    const stored = await this.db.preferences.get('workspace');
    return preferencesSchema.parse(stored?.value ?? this.defaults);
  }

  async updatePreferences(patch: Partial<Preferences>) {
    return this.db.transaction('rw', this.db.preferences, async () => {
      const value = preferencesSchema.parse({
        ...(await this.preferences()),
        ...patch,
      });
      await this.db.preferences.put({ id: 'workspace', value });
      return value;
    });
  }

  async initialisePreferences() {
    return this.db.transaction('rw', this.db.preferences, async () => {
      const current = await this.preferences();
      if (!current.reminderStartedAt) {
        await this.db.preferences.put({
          id: 'workspace',
          value: { ...current, reminderStartedAt: new Date().toISOString() },
        });
      }
    });
  }

  async commit(changes: Change[], expectedApplications?: JobApplication[]) {
    const validated = changes.map((change) => ({
      before: change.before && jobApplicationSchema.parse(change.before),
      after: jobApplicationSchema.parse(change.after),
      activity: applicationActivitySchema.parse(change.activity),
    }));
    if (
      validated.some(
        (change) =>
          change.activity.applicationId !== change.after.id ||
          (change.before && change.before.id !== change.after.id),
      )
    )
      throw new Error('Invalid application activity relationship.');
    await this.db.transaction(
      'rw',
      this.db.applications,
      this.db.activities,
      async () => {
        if (
          expectedApplications &&
          !sameApplications(
            await this.list(),
            expectedApplications.map((record) =>
              jobApplicationSchema.parse(record),
            ),
          )
        ) {
          throw new Error(
            'Applications changed since the import preview. Review the file again.',
          );
        }
        for (const change of validated) {
          const current = await this.db.applications.get(change.after.id);
          if (
            !same(current && jobApplicationSchema.parse(current), change.before)
          ) {
            throw new Error(
              'This application changed in another operation. Refresh and try again.',
            );
          }
          await this.db.applications.put(change.after);
          await this.db.activities.add(change.activity);
        }
      },
    );
  }

  async emailUpdates() {
    return (await this.db.emailUpdates.toArray())
      .map((value) => emailUpdateSchema.parse(value))
      .sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  }

  private async duplicateEmail(update: EmailUpdate) {
    const exact =
      (await this.db.emailUpdates.get(update.id)) ??
      (update.providerKey
        ? await this.db.emailUpdates
            .where('providerKey')
            .equals(update.providerKey)
            .first()
        : undefined);
    if (exact) return exact;
    // Identical content with two different provider IDs can be two distinct
    // notifications (e.g. identical automated acknowledgements).
    return this.db.emailUpdates
      .where('fingerprint')
      .equals(update.fingerprint)
      .filter((candidate) => !candidate.providerKey || !update.providerKey)
      .first();
  }

  async saveEmailUpdate(input: EmailUpdate) {
    const update = emailUpdateSchema.parse(input);
    if (update.state !== 'pending')
      throw new Error('New email updates must be pending review.');
    return this.db.transaction(
      'rw',
      this.db.applications,
      this.db.emailUpdates,
      async () => {
        const previous = await this.duplicateEmail(update);
        if (previous) {
          const known = emailUpdateSchema.parse(previous);
          if (known.mailboxProvider !== update.mailboxProvider)
            return { update: known, duplicate: true };
          // A later .eml copy can supply identifiers unavailable during a paste.
          // Keep the original review ID and decision, and never change a confirmed date.
          const enriched = emailUpdateSchema.parse({
            ...known,
            // Re-importing the identical body is an explicit chance to refresh
            // a pending suggestion after classifier or matching improvements.
            ...(known.state === 'pending' &&
            (known.fingerprint === update.fingerprint ||
              (known.mailboxProvider &&
                known.providerKey === update.providerKey))
              ? {
                  category: update.category,
                  ...(known.mailboxProvider && known.id === known.providerKey
                    ? { fingerprint: update.fingerprint }
                    : {}),
                  suggestedStatus: update.suggestedStatus,
                  classificationEvidence: update.classificationEvidence,
                  candidates: update.candidates,
                  recommendedApplicationId: update.recommendedApplicationId,
                  ambiguous: update.ambiguous,
                }
              : {}),
            providerKey: known.providerKey ?? update.providerKey,
            mailboxReferenceKey:
              known.mailboxReferenceKey ?? update.mailboxReferenceKey,
            originalMessageUrl:
              update.originalMessageUrl ?? known.originalMessageUrl,
            threadKey: known.threadKey ?? update.threadKey,
            receivedAt:
              known.receivedAt ??
              (known.state === 'pending' ? update.receivedAt : undefined),
          });
          if (!same(known, enriched)) await this.db.emailUpdates.put(enriched);
          return { update: enriched, duplicate: true };
        }
        for (const candidate of update.candidates) {
          if (!(await this.db.applications.get(candidate.applicationId)))
            throw new Error(
              'Applications changed during matching. Import the message again.',
            );
        }
        await this.db.emailUpdates.add(update);
        return { update, duplicate: false };
      },
    );
  }

  async dismissEmailUpdate(id: string) {
    return this.db.transaction('rw', this.db.emailUpdates, async () => {
      const current = emailUpdateSchema.parse(
        await this.db.emailUpdates.get(id),
      );
      if (current.state === 'dismissed') return current;
      if (current.state !== 'pending')
        throw new Error('This message has already been reviewed.');
      const update = emailUpdateSchema.parse({
        ...current,
        state: 'dismissed',
        reviewedAt: new Date().toISOString(),
      });
      await this.db.emailUpdates.put(update);
      return update;
    });
  }

  async confirmEmailUpdate(id: string, input: EmailReview) {
    const review = emailReviewSchema.parse(input);
    return this.db.transaction(
      'rw',
      this.db.applications,
      this.db.activities,
      this.db.emailMatches,
      this.db.emailUpdates,
      async () => {
        const current = emailUpdateSchema.parse(
          await this.db.emailUpdates.get(id),
        );
        if (current.state !== 'pending')
          throw new Error('This message has already been reviewed.');
        const now = new Date().toISOString();
        const receivedAt =
          review.receivedAt === null
            ? undefined
            : (review.receivedAt ?? current.receivedAt);
        let before: JobApplication | undefined;
        let after: JobApplication;
        if (review.action === 'create') {
          if (current.category !== 'acknowledgement')
            throw new Error(
              'Only an acknowledgement can create a new application here.',
            );
          after = jobApplicationSchema.parse({
            company: review.company,
            jobTitle: review.jobTitle,
            jobReference: review.jobReference,
            dateApplied: review.dateApplied,
            applicationSource: 'Email acknowledgement',
            status: 'Acknowledged',
            fictional: current.fictional,
            id: crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
          });
        } else {
          const stored = await this.db.applications.get(review.applicationId);
          if (!stored || stored.deletedAt)
            throw new Error(
              'The selected application is unavailable. Choose another application.',
            );
          before = jobApplicationSchema.parse(stored);
          if (current.fictional && !before.fictional)
            throw new Error(
              'Choose a fictional application for this demo message.',
            );
          const blocked = statusChangeBlock(
            before,
            await this.activities(before.id),
            receivedAt,
            review.status,
          );
          if (blocked) throw new Error(blocked);
          after = {
            ...before,
            status: review.status ?? before.status,
            updatedAt: now,
          };
        }
        const reviewedStatus =
          review.action === 'create' ? after.status : review.status;
        const activity = applicationActivitySchema.parse({
          id: current.mailboxProvider
            ? crypto.randomUUID()
            : 'email-' + current.id,
          applicationId: after.id,
          type: before ? 'email-update' : 'created',
          source: 'email',
          description:
            categoryLabels[current.category] +
            (before
              ? ' confirmed from imported email'
              : ' confirmed; application created from email'),
          timestamp: now,
          emailReceivedAt: receivedAt,
          ...(reviewedStatus
            ? { previousStatus: before?.status, newStatus: after.status }
            : {}),
        });
        await this.commit([{ ...(before ? { before } : {}), after, activity }]);
        await this.db.emailMatches.add(
          emailMatchSchema.parse({
            id: current.id,
            applicationId: after.id,
            matchedAt: now,
            decision: 'confirmed',
          }),
        );
        const update = emailUpdateSchema.parse({
          ...current,
          receivedAt,
          state: 'confirmed',
          applicationId: after.id,
          activityId: activity.id,
          reviewedAt: now,
          appliedStatus: reviewedStatus,
        });
        await this.db.emailUpdates.put(update);
        return update;
      },
    );
  }

  async dashboardSnapshot() {
    return this.db.transaction(
      'r',
      this.db.applications,
      this.db.emailUpdates,
      async () => ({
        applications: await this.list(),
        emailUpdates: (
          await this.db.emailUpdates.where('state').equals('pending').toArray()
        )
          .map((update) => emailUpdateSchema.parse(update))
          .sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
      }),
    );
  }

  async snapshot(): Promise<Snapshot> {
    return this.db.transaction(
      'r',
      this.db.applications,
      this.db.activities,
      this.db.preferences,
      this.db.emailMatches,
      this.db.emailUpdates,
      async () => ({
        applications: await this.list(),
        activities: (await this.db.activities.toArray()).map((value) =>
          applicationActivitySchema.parse(value),
        ),
        preferences: await this.preferences(),
        emailMatches: (await this.db.emailMatches.toArray()).map((value) =>
          emailMatchSchema.parse(value),
        ),
        emailUpdates: await this.emailUpdates(),
      }),
    );
  }

  async importRecords(
    applications: JobApplication[],
    activities: ApplicationActivity[],
  ) {
    const result = await this.restoreBackup(
      { version: 1, applications, activities },
      'merge',
    );
    return result.added;
  }

  async restoreBackup(
    input: Backup,
    mode: RestoreMode,
    useBackupPreferences = false,
    expected?: Snapshot,
  ) {
    const backup = backupSchema.parse(input);
    return this.db.transaction(
      'rw',
      this.db.applications,
      this.db.activities,
      this.db.preferences,
      this.db.emailMatches,
      this.db.emailUpdates,
      async () => {
        const current = await this.snapshot();
        if (expected && !same(current, expected))
          throw new Error(
            'Workspace changed since the restore preview. Review the backup again.',
          );
        if (mode === 'replace') {
          await this.db.emailUpdates.clear();
          await this.db.emailMatches.clear();
          await this.db.activities.clear();
          await this.db.applications.clear();
          await this.db.applications.bulkAdd(backup.applications);
          await this.db.activities.bulkAdd(backup.activities);
          if (backup.version === 2) {
            await this.db.emailMatches.bulkAdd(backup.emailMatches);
            await this.db.emailUpdates.bulkAdd(backup.emailUpdates ?? []);
            await this.db.preferences.put({
              id: 'workspace',
              value: backup.preferences,
            });
          }
          return {
            added: backup.applications.length,
            skipped: 0,
            conflicts: 0,
            activitiesAdded: backup.activities.length,
            matchesAdded: backup.version === 2 ? backup.emailMatches.length : 0,
            emailUpdatesAdded:
              backup.version === 2 ? (backup.emailUpdates?.length ?? 0) : 0,
          };
        }

        const existing = new Map(
          current.applications.map((record) => [record.id, record]),
        );
        const eligible = new Set<string>();
        let added = 0;
        let conflicts = 0;
        for (const record of backup.applications) {
          const previous = existing.get(record.id);
          if (!previous) {
            await this.db.applications.add(record);
            added++;
            eligible.add(record.id);
          } else if (same(previous, record)) {
            eligible.add(record.id);
          } else {
            conflicts++;
          }
        }
        // Preserve local review decisions and skip incoming activities/matches
        // associated with skipped duplicate email updates.
        const incomingUpdates =
          backup.version === 2 ? (backup.emailUpdates ?? []) : [];
        const skippedActivityIds = new Set<string>();
        const skippedMatchIds = new Set<string>();
        let emailUpdatesAdded = 0;
        for (const update of incomingUpdates) {
          const previous = await this.duplicateEmail(update);
          if (
            previous ||
            (update.applicationId && !eligible.has(update.applicationId))
          ) {
            if (!previous || !same(emailUpdateSchema.parse(previous), update)) {
              if (update.activityId) skippedActivityIds.add(update.activityId);
              skippedMatchIds.add(update.id);
            }
            continue;
          }
          await this.db.emailUpdates.add(update);
          emailUpdatesAdded++;
        }
        let activitiesAdded = 0;
        for (const event of backup.activities) {
          if (skippedActivityIds.has(event.id)) continue;
          if (!eligible.has(event.applicationId)) continue;
          const previous = await this.db.activities.get(event.id);
          if (previous) {
            if (!same(applicationActivitySchema.parse(previous), event))
              throw new Error(
                'Activity ID conflict. Merge would overwrite a different activity.',
              );
          } else {
            await this.db.activities.add(event);
            activitiesAdded++;
          }
        }
        let matchesAdded = 0;
        if (backup.version === 2) {
          for (const match of backup.emailMatches) {
            if (
              !eligible.has(match.applicationId) ||
              skippedMatchIds.has(match.id)
            )
              continue;
            const previous = await this.db.emailMatches.get(match.id);
            if (previous) {
              if (!same(emailMatchSchema.parse(previous), match))
                throw new Error(
                  'Email match ID conflict. Merge would overwrite a different match.',
                );
            } else {
              await this.db.emailMatches.add(match);
              matchesAdded++;
            }
          }
          if (useBackupPreferences)
            await this.db.preferences.put({
              id: 'workspace',
              value: backup.preferences,
            });
        }
        return {
          added,
          skipped: backup.applications.length - added,
          conflicts,
          activitiesAdded,
          matchesAdded,
          emailUpdatesAdded,
        };
      },
    );
  }
}
