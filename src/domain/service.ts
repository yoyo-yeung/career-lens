import {
  jobApplicationSchema,
  type JobApplication,
  type Draft,
  type ApplicationRepository,
  type Snapshot,
  type Changes,
  type ApplicationActivity,
} from "./application";
import { withoutUrlCredentials } from "./url";
export const normalizeMatchText = (s?: string) =>
  s?.trim().toLowerCase().replace(/\s+/g, " ");
export function canonicalJobUrl(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href.replace(/\/$/, "");
  } catch {
    return;
  }
}
export function identityChanged(before: JobApplication, after: Draft) {
  return (
    normalizeMatchText(before.company) !== normalizeMatchText(after.company) ||
    normalizeMatchText(before.role) !== normalizeMatchText(after.role) ||
    normalizeMatchText(before.reference) !==
      normalizeMatchText(after.reference) ||
    canonicalJobUrl(before.url) !== canonicalJobUrl(after.url)
  );
}
export function duplicate(rows: JobApplication[], draft: Draft, id?: string) {
  const url = canonicalJobUrl(draft.url);
  return rows.find(
    (j) =>
      j.id !== id &&
      ((url && canonicalJobUrl(j.url) === url) ||
        (normalizeMatchText(j.company) === normalizeMatchText(draft.company) &&
          (normalizeMatchText(j.role) === normalizeMatchText(draft.role) ||
            (draft.reference &&
              normalizeMatchText(j.reference) ===
                normalizeMatchText(draft.reference))))),
  );
}
export function activity(
  job: JobApplication,
  type: ApplicationActivity["type"],
  description: string,
  source: ApplicationActivity["source"],
  previousStatus?: JobApplication["status"],
): ApplicationActivity {
  return {
    id: crypto.randomUUID(),
    applicationId: job.id,
    type,
    source,
    timestamp: job.updatedAt,
    description,
    previousStatus,
    newStatus: type === "edited" ? undefined : job.status,
  };
}
function check(current: Snapshot, targets: JobApplication[]) {
  const records = new Map(current.jobs.map((j) => [j.id, j]));
  if (
    targets.some((j) => JSON.stringify(records.get(j.id)) !== JSON.stringify(j))
  )
    throw new Error(
      "This record changed in another tab. Reload before continuing.",
    );
}
const nextTime = (j: JobApplication) =>
  new Date(Math.max(Date.now(), Date.parse(j.updatedAt) + 1)).toISOString();
export type Undo = () => Promise<void>;
export class ApplicationService {
  constructor(
    private repo: ApplicationRepository,
    private source: "demo" | "manual" = "manual",
  ) {}
  read() {
    return this.repo.read();
  }
  async applyPortability(
    expected: Snapshot,
    plan: (current: Snapshot) => Changes,
  ) {
    await this.repo.commit((current) => {
      if (JSON.stringify(current) !== JSON.stringify(expected))
        throw new Error(
          "Workspace changed since the preview. Close and reopen Data portability.",
        );
      return plan(current);
    });
  }
  async create(draft: Draft, allowDuplicate = false) {
    if (draft.url && withoutUrlCredentials(draft.url) !== draft.url)
      throw new Error("Remove embedded credentials from the job URL.");
    const now = new Date().toISOString();
    const job = jobApplicationSchema.parse({
      ...draft,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    });
    await this.repo.commit(({ jobs }) => {
      if (!allowDuplicate && duplicate(jobs, job))
        throw new Error(
          "Possible duplicate. Review the matching application before saving.",
        );
      return {
        save: [job],
        append: [activity(job, "created", "Application created", this.source)],
      };
    });
    return job;
  }
  async update(
    targets: JobApplication[],
    patch: Partial<Draft>,
    allowDuplicate = false,
  ): Promise<Undo | undefined> {
    if (patch.url && withoutUrlCredentials(patch.url) !== patch.url)
      throw new Error("Remove embedded credentials from the job URL.");
    const changed: JobApplication[] = [];
    await this.repo.commit((current) => {
      check(current, targets);
      const append: ApplicationActivity[] = [];
      const save = targets.map((old) => {
        const job = jobApplicationSchema.parse({
          ...old,
          ...patch,
          id: old.id,
          createdAt: old.createdAt,
          updatedAt: nextTime(old),
        });
        if (
          !allowDuplicate &&
          identityChanged(old, job) &&
          duplicate(current.jobs, job, old.id)
        )
          throw new Error("Review the possible duplicate before saving.");
        if (old.status !== job.status) {
          changed.push(job);
          append.push(
            activity(
              job,
              "status",
              old.status + " → " + job.status,
              this.source,
              old.status,
            ),
          );
        }
        const fields = (Object.keys(patch) as (keyof Draft)[]).filter(
          (k) =>
            k !== "status" && JSON.stringify(old[k]) !== JSON.stringify(job[k]),
        );
        if (fields.length)
          append.push(
            activity(
              job,
              "edited",
              "Updated " +
                fields
                  .map((k) =>
                    k === "cvVersion"
                      ? "CV version (" +
                        (old.cvVersion ?? "unset") +
                        " → " +
                        (job.cvVersion ?? "unset") +
                        ")"
                      : k,
                  )
                  .join(", "),
              this.source,
            ),
          );
        return job;
      });
      return { save, append };
    });
    if (changed.length)
      return async () => {
        await this.repo.commit((current) => {
          check(current, changed);
          const save = changed.map((j) => ({
            ...j,
            status: targets.find((t) => t.id === j.id)!.status,
            updatedAt: nextTime(j),
          }));
          return {
            save,
            append: save.map((j, i) =>
              activity(
                j,
                "status",
                changed[i]!.status + " → " + j.status,
                "undo",
                changed[i]!.status,
              ),
            ),
          };
        });
      };
  }
  async delete(targets: JobApplication[]): Promise<Undo> {
    const remove = targets.map((j) => j.id);
    let history: ApplicationActivity[] = [];
    let emailMatches: NonNullable<Snapshot["portable"]>["emailMatches"] = [];
    await this.repo.commit((current) => {
      check(current, targets);
      history = current.activities.filter((a) =>
        remove.includes(a.applicationId),
      );
      emailMatches =
        current.portable?.emailMatches.filter((m) =>
          remove.includes(m.applicationId),
        ) ?? [];
      return { remove };
    });
    return async () =>
      this.repo.commit((current) => {
        if (current.jobs.some((j) => remove.includes(j.id)))
          throw new Error("Application already exists.");
        const save = targets.map((j) => ({ ...j, updatedAt: nextTime(j) }));
        return {
          save,
          ...(emailMatches.length
            ? {
                portable: {
                  ...current.portable,
                  emailMatches: [
                    ...(current.portable?.emailMatches ?? []),
                    ...emailMatches,
                  ],
                },
              }
            : {}),
          append: [
            ...history,
            ...save.map((j) =>
              activity(j, "restored", "Deletion undone", "undo"),
            ),
          ],
        };
      });
  }
}
