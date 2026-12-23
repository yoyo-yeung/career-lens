import { portableStateSchema } from "../domain/portable-state";
import Dexie from "dexie";
import {
  applicationSchema,
  jobApplicationSchema,
  applicationActivitySchema,
  type ApplicationRepository,
  type Snapshot,
  type Changes,
  type Application,
  type JobApplication,
  type ApplicationActivity,
} from "../domain/application";
import { activity } from "../domain/service";

function upgradeJob(old: Application) {
  const timestamp = new Date().toISOString();
  return jobApplicationSchema.parse({
    ...old,
    status: old.stage,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
}
export class IndexedDBApplicationRepository implements ApplicationRepository {
  private db: Dexie;
  constructor(
    name = "careerlens:applications",
    seed: JobApplication[] = [],
    seedActivities: ApplicationActivity[] = [],
  ) {
    const db = (this.db = new Dexie(name));
    db.version(1).stores({ applications: "id, applied" });
    db.version(2)
      .stores({
        applications: "id, applied, status",
        activities: "id, applicationId",
      })
      .upgrade(async (tx) => {
        const table = tx.table("applications");
        const jobs = applicationSchema
          .array()
          .parse(await table.toArray())
          .map(upgradeJob);
        await table.bulkPut(jobs);
        await tx
          .table("activities")
          .bulkAdd(
            jobs.map((j) =>
              activity(j, "migrated", "Imported from version 1", "migration"),
            ),
          );
      });
    db.version(3).stores({ settings: "id" });
    if (seed.length)
      db.on("populate", async (tx) => {
        const jobs = jobApplicationSchema.array().parse(seed);
        await tx.table("applications").bulkAdd(jobs);
        await tx
          .table("activities")
          .bulkAdd(
            seedActivities.length
              ? applicationActivitySchema.array().parse(seedActivities)
              : jobs.map((j) =>
                  activity(j, "created", "Sample application", "demo"),
                ),
          );
      });
  }
  close() {
    this.db.close();
  }
  private async snapshot() {
    const jobs = jobApplicationSchema
      .array()
      .parse(await this.db.table("applications").toArray());
    const activities = applicationActivitySchema
      .array()
      .parse(await this.db.table("activities").toArray());
    const entry = await this.db.table("settings").get("portable");
    return {
      jobs,
      activities,
      ...(entry ? { portable: portableStateSchema.parse(entry.value) } : {}),
    };
  }
  read() {
    return this.db.transaction("r", this.db.tables, () => this.snapshot());
  }
  commit(plan: (current: Snapshot) => Changes) {
    return this.db.transaction("rw", this.db.tables, async () => {
      const current = await this.snapshot();
      const { portable, save = [], remove = [], append = [] } = plan(current);
      const jobs = this.db.table("applications"),
        events = this.db.table("activities");
      await jobs.bulkDelete(remove);
      if (remove.length)
        await events.where("applicationId").anyOf(remove).delete();
      await jobs.bulkPut(jobApplicationSchema.array().parse(save));
      await events.bulkAdd(applicationActivitySchema.array().parse(append));
      const state = portable ?? current.portable;
      if (state) {
        const removed = new Set(
          remove.filter((id) => !save.some((j) => j.id === id)),
        );
        await this.db.table("settings").put({
          id: "portable",
          value: portableStateSchema.parse({
            ...state,
            emailMatches: state.emailMatches.filter(
              (m) => !removed.has(m.applicationId),
            ),
          }),
        });
      }
    });
  }
}
