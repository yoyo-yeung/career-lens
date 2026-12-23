// @vitest-environment node
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { test, expect, afterEach } from "vitest";
import { IndexedDBApplicationRepository } from "./local";
import { ApplicationService, duplicate } from "../domain/service";
import {
  jobApplicationSchema,
  applicationActivitySchema,
  type Draft,
} from "../domain/application";
import { selectJobs } from "../features/workspace/query";
const draft: Draft = {
  company: "Acme",
  role: "Designer",
  status: "Saved",
  url: "https://example.org/job",
  reference: "A1",
  tags: ["design"],
  location: "Boston",
  source: "Referral",
  arrangement: "Hybrid",
  applied: "2026-01-02",
};
const name = "careerlens:test";
let repo: IndexedDBApplicationRepository;
function open() {
  repo = new IndexedDBApplicationRepository(name);
  return new ApplicationService(repo);
}
afterEach(async () => {
  repo?.close();
  await Dexie.delete(name);
});
test("create, non-linear changes, undo, edit, reopen, delete and restore with history", async () => {
  let api = open();
  const job = await api.create(draft);
  const reverse = await api.update([job], { status: "Accepted" });
  await reverse!();
  const saved = (await api.read()).jobs[0]!;
  await api.update([saved], { notes: "Follow up", cvVersion: "2" });
  repo.close();
  api = open();
  const snapshot = await api.read();
  const current = snapshot.jobs[0]!;
  expect(current).toMatchObject({
    status: "Saved",
    notes: "Follow up",
    cvVersion: "2",
  });
  expect(snapshot.activities.filter((a) => a.type === "status")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        previousStatus: "Saved",
        newStatus: "Accepted",
      }),
      expect.objectContaining({
        previousStatus: "Accepted",
        newStatus: "Saved",
        source: "undo",
      }),
    ]),
  );
  const undo = await api.delete([current]);
  expect(await api.read()).toEqual({ jobs: [], activities: [] });
  await undo();
  expect((await api.read()).activities).toHaveLength(5);
});
test("duplicate warning uses role, reference and URL and excludes self", async () => {
  const api = open();
  const job = await api.create(draft);
  expect(duplicate([job], draft, job.id)).toBeUndefined();
  expect(
    duplicate([job], {
      ...draft,
      url: undefined,
      company: " acME ",
      reference: undefined,
    }),
  ).toBe(job);
  expect(duplicate([job], { ...draft, url: undefined, role: "Another" })).toBe(
    job,
  );
  await expect(
    api.create({ ...draft, company: "Other", url: draft.url + "#apply" }),
  ).rejects.toThrow(/duplicate/);
});
test("combined inclusive filters, tag search and sorting", async () => {
  const api = open();
  await api.create(draft);
  await api.create({ company: "Zebra", role: "Writer", status: "Applied" });
  const { jobs } = await api.read();
  const filters = {
    search: "DESIGN",
    company: "Acme",
    location: "Boston",
    source: "Referral",
    status: "Saved",
    arrangement: "Hybrid",
    from: "2026-01-02",
    to: "2026-01-02",
  };
  expect(selectJobs(jobs, filters, "company", false)).toHaveLength(1);
  for (const k of Object.keys(filters))
    expect(
      selectJobs(
        jobs,
        { ...filters, [k]: k === "to" ? "2000-01-01" : "zzzzz" },
        "company",
        true,
      ),
    ).toHaveLength(0);
  expect(selectJobs(jobs, {}, "company", true).map((j) => j.company)).toEqual([
    "Zebra",
    "Acme",
  ]);
});
test("reject invalid data, roll back when history fails and detect stale updates", async () => {
  const api = open();
  const job = await api.create(draft);
  for (const patch of [
    { url: "javascript:alert(1)" },
    { salaryMin: 5, salaryMax: 2 },
    { status: "pending" },
    { followUp: "2026-02-30" },
    { role: "  " },
  ]) {
    expect(jobApplicationSchema.safeParse({ ...job, ...patch }).success).toBe(
      false,
    );
  }
  const event = (await api.read()).activities[0]!;
  expect(
    applicationActivitySchema.safeParse({ ...event, type: "status" }).success,
  ).toBe(false);
  await expect(
    repo.commit(() => ({
      save: [{ ...job, status: "Rejected" }],
      append: [event],
    })),
  ).rejects.toThrow();
  expect((await api.read()).jobs[0]?.status).toBe("Saved");
  await api.update([job], { status: "Applied" });
  await expect(api.delete([job])).rejects.toThrow(/another tab/);
});
test("version 1 records acquire status and migration event", async () => {
  const db = new Dexie(name);
  db.version(1).stores({ applications: "id, applied" });
  await db.table("applications").add({
    id: "abc",
    company: "Acme",
    role: "Writer",
    stage: "Interview",
    applied: "2025-10-02",
    source: "manual",
  });
  db.close();
  const api = open();
  const data = await api.read();
  expect(data.jobs[0]).toMatchObject({
    id: "abc",
    status: "Interview",
    applied: "2025-10-02",
    source: "manual",
  });
  expect(data.activities[0]).toMatchObject({
    applicationId: "abc",
    type: "migrated",
    newStatus: "Interview",
  });
});

test("stale edits after same-version restore and orphan activities are rejected atomically", async () => {
  const api = open();
  const job = await api.create(draft);
  await repo.commit(() => ({ save: [{ ...job, notes: "Restored notes" }] }));
  const snapshot = await api.read();
  await expect(api.update([job], { status: "Offer" })).rejects.toThrow(
    /another tab/,
  );
  const event = {
    ...snapshot.activities[0]!,
    id: "orphan",
    applicationId: "missing",
  };
  await expect(repo.commit(() => ({ append: [event] }))).rejects.toThrow(
    /missing application/,
  );
  expect(await api.read()).toEqual(snapshot);
});

test("confirmed duplicate records can be edited without repeated identity confirmation", async () => {
  const api = open();
  await api.create(draft);
  const second = await api.create(draft, true);
  await api.update([second], { ...draft, notes: "Reviewed separately" });
  expect(
    (await api.read()).jobs.find((job) => job.id === second.id)?.notes,
  ).toBe("Reviewed separately");
});

test("version 3 upgrades remove embedded URL credentials and URL evidence without deleting records", async () => {
  const db = new Dexie(name);
  db.version(3).stores({
    applications: "id, applied, status",
    activities: "id, applicationId",
    settings: "id",
  });
  const url = "https://synthetic-user:synthetic-password@example.invalid/job";
  const job = {
    ...jobApplicationSchema.parse({
      ...draft,
      id: "old",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    }),
    url,
    provenance: {
      url: {
        method: "manual",
        text: url,
        explicit: true,
        reviewed: true,
        modified: false,
      },
    },
  };
  await db.table("applications").add(job);
  db.close();
  const api = open();
  const snapshot = await api.read();
  expect(snapshot.jobs[0]).toMatchObject({
    id: "old",
    url: "https://example.invalid/job",
    provenance: {
      url: { text: "https://example.invalid/job", modified: true },
    },
  });
  expect(await repo.read()).toEqual(snapshot);
  await expect(api.create({ ...draft, url })).rejects.toThrow(
    /embedded credentials/,
  );
  repo.close();
  const raw = new Dexie(name);
  raw.version(4).stores({
    applications: "id, applied, status",
    activities: "id, applicationId",
    settings: "id",
  });
  expect(
    JSON.stringify(await raw.table("applications").toArray()),
  ).not.toContain("synthetic-password");
  raw.close();
});
