import Dexie, { type Table } from 'dexie';
import {
  applicationActivitySchema,
  jobApplicationSchema,
  type ApplicationActivity,
  type JobApplication,
} from '../domain/application';

export type Change = {
  before?: JobApplication;
  after: JobApplication;
  activity: ApplicationActivity;
};
export interface ApplicationRepository {
  list(): Promise<JobApplication[]>;
  activities(id: string): Promise<ApplicationActivity[]>;
  commit(changes: Change[]): Promise<void>;
  snapshot(): Promise<{
    applications: JobApplication[];
    activities: ApplicationActivity[];
  }>;
  importRecords(
    applications: JobApplication[],
    activities: ApplicationActivity[],
  ): Promise<number>;
}

export class CareerLensDatabase extends Dexie {
  applications!: Table<JobApplication, string>;
  activities!: Table<ApplicationActivity, string>;

  constructor(name = 'careerlens-db') {
    super(name);
    // Keep each released version intact; add future versions with explicit upgrade callbacks.
    this.version(1).stores({
      applications: 'id, status, company, updatedAt, followUpDate',
      activities: 'id, applicationId, timestamp',
    });
  }
}

export class IndexedDBApplicationRepository implements ApplicationRepository {
  constructor(private db = new CareerLensDatabase()) {}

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

  async commit(changes: Change[]) {
    await this.db.transaction(
      'rw',
      this.db.applications,
      this.db.activities,
      async () => {
        for (const change of changes) {
          const current = await this.db.applications.get(change.after.id);
          // Normalize both records to schema field order and defaults before comparing.
          const actual = current && jobApplicationSchema.parse(current);
          const expected =
            change.before && jobApplicationSchema.parse(change.before);
          if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            throw new Error(
              'This application changed in another operation. Refresh and try again.',
            );
          }
          await this.db.applications.put(
            jobApplicationSchema.parse(change.after),
          );
          await this.db.activities.add(
            applicationActivitySchema.parse(change.activity),
          );
        }
      },
    );
  }

  async snapshot() {
    return this.db.transaction(
      'r',
      this.db.applications,
      this.db.activities,
      async () => ({
        applications: await this.list(),
        activities: (await this.db.activities.toArray()).map((value) =>
          applicationActivitySchema.parse(value),
        ),
      }),
    );
  }

  async importRecords(
    applications: JobApplication[],
    activities: ApplicationActivity[],
  ) {
    const validated = applications.map((value) =>
      jobApplicationSchema.parse(value),
    );
    const events = activities.map((value) =>
      applicationActivitySchema.parse(value),
    );
    return this.db.transaction(
      'rw',
      this.db.applications,
      this.db.activities,
      async () => {
        const added = new Set<string>();
        for (const record of validated) {
          if (await this.db.applications.get(record.id)) continue;
          await this.db.applications.add(record);
          added.add(record.id);
        }
        for (const event of events) {
          if (added.has(event.applicationId))
            await this.db.activities.add(event);
        }
        return added.size;
      },
    );
  }
}
