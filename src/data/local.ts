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
    db.version(4)
      .stores({ settings: "id" })
      .upgrade(async (tx) => {
        const table = tx.table("applications");
        const records = await table.toArray();
        const sanitized = records.flatMap((raw) => {
          const parsed = jobApplicationSchema.parse(raw);
          return parsed.url !== raw.url ||
            parsed.provenance?.url?.text !== raw.provenance?.url?.text
            ? [parsed]
            : [];
        });
        await table.bulkPut(sanitized);
      });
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
      const validatedJobs = jobApplicationSchema.array().parse(save);
      const validatedEvents = applicationActivitySchema.array().parse(append);
      const savedIds = new Set(validatedJobs.map((job) => job.id));
      const removedIds = new Set(remove);
      const remainingIds = new Set(
        current.jobs
          .filter((job) => !removedIds.has(job.id))
          .map((job) => job.id),
      );
      for (const id of savedIds) remainingIds.add(id);
      if (savedIds.size !== validatedJobs.length)
        throw new Error("Duplicate application ID in write.");
      if (
        validatedEvents.some((event) => !remainingIds.has(event.applicationId))
      )
        throw new Error("Activity references a missing application.");
      await jobs.bulkDelete(remove);
      if (remove.length)
        await events.where("applicationId").anyOf(remove).delete();
      await jobs.bulkPut(validatedJobs);
      await events.bulkAdd(validatedEvents);
      const state = portable ?? current.portable;
      if (state) {
        const removed = new Set(remove.filter((id) => !savedIds.has(id)));
        const emailMatches = state.emailMatches.filter(
          (m) => !removed.has(m.applicationId),
        );
        if (
          emailMatches.some((match) => !remainingIds.has(match.applicationId))
        )
          throw new Error("Email reference refers to a missing application.");
        await this.db.table("settings").put({
          id: "portable",
          value: portableStateSchema.parse({
            ...state,
            emailMatches,
          }),
        });
      }
    });
  }
}
