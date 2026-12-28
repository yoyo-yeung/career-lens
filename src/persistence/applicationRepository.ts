import Dexie, { type Table } from 'dexie';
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
} from '../domain/portability';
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

  async snapshot(): Promise<Snapshot> {
    return this.db.transaction(
      'r',
      this.db.applications,
      this.db.activities,
      this.db.preferences,
      this.db.emailMatches,
      async () => ({
        applications: await this.list(),
        activities: (await this.db.activities.toArray()).map((value) =>
          applicationActivitySchema.parse(value),
        ),
        preferences: await this.preferences(),
        emailMatches: (await this.db.emailMatches.toArray()).map((value) =>
          emailMatchSchema.parse(value),
        ),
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
      async () => {
        const current = await this.snapshot();
        if (expected && !same(current, expected))
          throw new Error(
            'Workspace changed since the restore preview. Review the backup again.',
          );
        if (mode === 'replace') {
          await this.db.emailMatches.clear();
          await this.db.activities.clear();
          await this.db.applications.clear();
          await this.db.applications.bulkAdd(backup.applications);
          await this.db.activities.bulkAdd(backup.activities);
          if (backup.version === 2) {
            await this.db.emailMatches.bulkAdd(backup.emailMatches);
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
        let activitiesAdded = 0;
        for (const event of backup.activities) {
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
            if (!eligible.has(match.applicationId)) continue;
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
        };
      },
    );
  }
}
