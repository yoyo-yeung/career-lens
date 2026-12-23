// @vitest-environment node
import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, test } from "vitest";
import { IndexedDBApplicationRepository } from "../../data/local";
import { ApplicationService } from "../../domain/service";
import {
  jobApplicationSchema,
  type JobApplication,
  type ApplicationActivity,
} from "../../domain/application";
import {
  exportCsv,
  exportActivities,
  parseCsv,
  previewCsv,
  planImport,
  matches,
} from "./csv";
import { exportBackup, parseBackup, planRestore } from "./backup";
const now = "2026-01-03T12:00:00.000Z";
const job = jobApplicationSchema.parse({
  id: "a",
  company: "株式会社 Café",
  role: 'Engineer, "Senior"',
  description: 'Line one\nLine two, "quote"',
  status: "Interview",
  salaryMin: 20000,
  salaryMax: 40000,
  currency: "GBP",
  salaryPeriod: "year",
  expectedSalary: 35000,
  url: "https://example.com/jobs/1",
  reference: "A1",
  location: "東京",
  arrangement: "Hybrid",
  employmentType: "Permanent",
  experienceLevel: "Senior",
  requiredSkills: ["C++", "SQL, advanced"],
  desirableSkills: ["日本語"],
  visaSponsorship: "Unknown",
  source: "Referral",
  deadline: "2026-03-01",
  applied: "2026-01-01",
  followUp: "2026-01-09",
  cvVersion: "v2",
  notes: '=HYPERLINK("x")',
  tags: ["'literal", "@team"],
  createdAt: now,
  updatedAt: now,
});
let repo: IndexedDBApplicationRepository;
const name = "careerlens:port-test";
function open() {
  repo = new IndexedDBApplicationRepository(name);
  return new ApplicationService(repo);
}
afterEach(async () => {
  repo?.close();
  await Dexie.delete(name);
});
function rows(csv: string) {
  const p = parseCsv(csv);
  expect(p.errors).toEqual([]);
  return previewCsv(p, p.mapping, "DMY", now);
}
test("CSV round trip through cleared database restores all application fields including Unicode and formulas", async () => {
  const api = open();
  await repo.commit(() => ({ save: [job] }));
  const csv = exportCsv((await api.read()).jobs);
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain("'=HYPERLINK");
  expect(csv).toContain('"' + 'Engineer, ""Senior""' + '"');
  const undo = await api.delete([job]);
  expect(undo).toBeDefined();
  const incoming = rows(csv);
  expect(incoming[0]?.job).toEqual(job);
  await repo.commit((current) => planImport(current, incoming, "review"));
  expect((await api.read()).jobs).toEqual([job]);
  expect((await api.read()).activities[0]).toMatchObject({
    source: "csv",
    applicationId: "a",
  });
  const redacted = rows(exportCsv([job], ["notes", "expectedSalary"]))[0]?.job;
  expect(redacted?.notes).toBeUndefined();
  expect(redacted?.expectedSalary).toBeUndefined();
  expect(rows(exportCsv([]))).toEqual([]);
  expect(exportActivities((await api.read()).activities)).toContain(
    "Imported from CSV",
  );
});
test("external aliases, semicolon delimiter, dates, salary, malformed and missing columns", () => {
  const external = parseCsv(
    "Employer;Job title;Date applied;Min salary;Stage\nAcme;Engineer;31/01/2026;£21,500;interview",
  );
  expect(external.delimiter).toBe(";");
  expect(
    previewCsv(external, external.mapping, "DMY", now)[0]?.job,
  ).toMatchObject({
    company: "Acme",
    role: "Engineer",
    salaryMin: 21500,
    applied: "2026-01-31",
    status: "Interview",
  });
  expect(
    rows("Company,Title,Applied\nAcme,Engineer,31/02/2026")[0]?.errors.length,
  ).toBeGreaterThan(0);
  expect(rows("Company,Notes\nAcme,hello")[0]?.errors.length).toBeGreaterThan(
    0,
  );
  expect(
    parseCsv('Company,Title\n"unterminated,Engineer').errors.length,
  ).toBeGreaterThan(0);
  expect(
    rows("Company,Title\nAcme,Engineer,extra")[0]?.errors.length,
  ).toBeGreaterThan(0);
});
test("conflict strategies preserve distinct vacancies and review uncertain matches", async () => {
  const api = open();
  await repo.commit(() => ({ save: [job] }));
  const current = await api.read();
  const exact = rows(exportCsv([{ ...job, status: "Offer" }]));
  expect(matches(current.jobs, exact[0]!)[0]?.strong).toBe(true);
  expect(planImport(current, exact, "skip").save).toEqual([]);
  expect(planImport(current, exact, "update").append?.[0]).toMatchObject({
    previousStatus: "Interview",
    newStatus: "Offer",
  });
  expect(planImport(current, exact, "separate").save?.[0]?.id).not.toBe(job.id);
  const weak = rows(
    exportCsv([
      { ...job, id: "b", reference: "B2", url: "https://example.com/jobs/2" },
    ]),
  );
  expect(matches(current.jobs, weak[0]!)[0]?.strong).toBe(false);
  expect(() => planImport(current, weak, "update")).toThrow(/Review/);
  expect(
    planImport(current, weak, "review", { 2: { action: "separate" } }).save?.[0]
      ?.id,
  ).toBe("b");
  expect(() =>
    planImport(
      { jobs: [], activities: [] },
      [...exact, ...exact.map((r) => ({ ...r, line: 3 }))],
      "review",
    ),
  ).toThrow(/row 3/);
});
test("large CSV import commits all rows atomically", async () => {
  const api = open();
  const jobs: JobApplication[] = Array.from({ length: 1500 }, (_, i) => ({
    ...job,
    id: "j" + i,
    company: "Company " + i,
    reference: "R" + i,
    url: undefined,
  }));
  const incoming = rows(exportCsv(jobs));
  await repo.commit((current) => planImport(current, incoming, "review"));
  expect((await api.read()).jobs).toHaveLength(1500);
  expect((await api.read()).activities).toHaveLength(1500);
});
test("JSON round trip restores history, relationships, preferences and minimal matches; rejects malformed and unsupported versions", async () => {
  const api = open();
  const created = await api.create(job);
  await api.update([created], { status: "Offer" });
  await repo.commit(() => ({
    portable: {
      preferences: { dark: true, table: true },
      emailMatches: [
        {
          id: "m",
          applicationId: created.id,
          provider: "gmail",
          messageId: "provider-message-id",
          matchedAt: now,
        },
      ],
    },
  }));
  const before = await api.read();
  const text = exportBackup(before);
  const parsed = parseBackup(text);
  expect(() =>
    parseBackup(text.replace('"version": 2', '"version": 99')),
  ).toThrow(/Unsupported/);
  expect(() => parseBackup("{")).toThrow();
  expect(() => parseBackup(JSON.stringify({ ...parsed, jobs: [] }))).toThrow(
    /missing application/,
  );
  expect(() =>
    parseBackup(
      JSON.stringify({ ...parsed, jobs: [...parsed.jobs, ...parsed.jobs] }),
    ),
  ).toThrow(/Duplicate/);
  expect(
    parseBackup(JSON.stringify({ ...parsed, version: 1 })).portable
      .emailMatches,
  ).toEqual([]);
  const injected = JSON.stringify({
    ...parsed,
    apiKey: "SECRET",
    jobs: parsed.jobs.map((j) => ({ ...j, password: "SECRET" })),
  });
  expect(exportBackup(parseBackup(injected))).not.toContain("SECRET");
  await repo.commit((current) =>
    planRestore(
      current,
      { ...parsed, jobs: [], activities: [], portable: { emailMatches: [] } },
      "replace",
    ),
  );
  expect((await api.read()).jobs).toEqual([]);
  await repo.commit((current) => planRestore(current, parsed, "replace"));
  expect(await api.read()).toEqual(before);
  const unrelated = await api.create({
    company: "Other",
    role: "Tester",
    status: "Saved",
  });
  await repo.commit((current) => planRestore(current, parsed, "merge"));
  expect((await api.read()).jobs.map((j) => j.id)).toContain(unrelated.id);
  const snapshot = await api.read();
  await expect(
    repo.commit((current) =>
      planRestore(
        current,
        { ...parsed, activities: [...parsed.activities, ...parsed.activities] },
        "replace",
      ),
    ),
  ).rejects.toThrow();
  expect(await api.read()).toEqual(snapshot);
});

test("version 2 upgrade preserves records and a failed replacement rolls back settings and history", async () => {
  const db = new Dexie(name);
  db.version(2).stores({
    applications: "id, applied, status",
    activities: "id, applicationId",
  });
  await db.table("applications").add(job);
  const event: ApplicationActivity = {
    id: "evt",
    applicationId: job.id,
    type: "created",
    description: "Created",
    source: "manual",
    newStatus: job.status,
    timestamp: now,
  };
  await db.table("activities").add(event);
  db.close();
  const api = open();
  expect(await api.read()).toEqual({ jobs: [job], activities: [event] });
  await repo.commit(() => ({
    portable: { preferences: { dark: false, table: true }, emailMatches: [] },
  }));
  const before = await api.read();
  await expect(
    repo.commit(() => ({
      remove: [job.id],
      save: [job],
      append: [event, event],
      portable: { preferences: { dark: true, table: false }, emailMatches: [] },
    })),
  ).rejects.toThrow();
  expect(await api.read()).toEqual(before);
});

test("native CSV round trips scientific notation and full-width formula prefixes", () => {
  const unusual = { ...job, salaryMin: 1e-7, salaryMax: 1e21, notes: "＝1+1" };
  const csv = exportCsv([unusual]);
  expect(csv).toContain("'＝1+1");
  expect(rows(csv)[0]?.job).toEqual(unusual);
});

test("external CSV derives explicit advertised currency and rejects contradictory bounds", () => {
  expect(
    rows(
      "Company,Title,Min salary,Max salary\nAcme,Engineer,£12000,20000 GBP",
    )[0]?.job,
  ).toMatchObject({ currency: "GBP", salaryMin: 12000, salaryMax: 20000 });
  expect(
    rows(
      "Company,Title,Min salary,Max salary\nAcme,Engineer,£12000,20000 EUR",
    )[0]?.errors.join(" "),
  ).toMatch(/different currencies/);
  expect(
    rows(
      "Company,Title,Min salary,Currency\nAcme,Engineer,£12000,USD",
    )[0]?.errors.join(" "),
  ).toMatch(/conflicts/);
});

test("merge refuses a second application match for the same provider message and rolls back", async () => {
  const api = open();
  const match = {
    id: "local-match",
    applicationId: job.id,
    provider: "gmail" as const,
    accountKey: "account",
    messageId: "message",
    matchedAt: now,
  };
  await repo.commit(() => ({
    save: [job],
    portable: { emailMatches: [match] },
  }));
  const before = await api.read();
  const other = { ...job, id: "other" };
  const backup = parseBackup(
    exportBackup({
      jobs: [other],
      activities: [],
      portable: {
        emailMatches: [
          { ...match, id: "incoming-match", applicationId: other.id },
        ],
      },
    }),
  );
  await expect(
    repo.commit((current) => planRestore(current, backup, "merge")),
  ).rejects.toThrow(/already matched/);
  expect(await api.read()).toEqual(before);
  await repo.commit((current) => planRestore(current, backup, "replace"));
  expect((await api.read()).jobs).toEqual([other]);
});

test("CSV partial updates cannot silently relabel a retained salary bound", () => {
  const current = { jobs: [job], activities: [] };
  const incoming = rows("id,Company,Title,Min salary\na,Acme,Engineer,€25000");
  expect(() => planImport(current, incoming, "update")).toThrow(
    /Currency changed/,
  );
});

test("credential-bearing job URLs and URL provenance are sanitised in backups and exports", () => {
  const url = "https://synthetic-user:synthetic-password@example.invalid/job";
  const record: JobApplication = {
    ...job,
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
  const csv = exportCsv([record]);
  const json = exportBackup({ jobs: [record], activities: [] });
  for (const exported of [csv, json])
    expect(exported).not.toContain("synthetic-password");
  expect(parseBackup(json).jobs[0]?.url).toBe("https://example.invalid/job");
  expect(
    rows("Company,Role,URL\nAcme,Engineer," + url)[0]?.errors.join(" "),
  ).toMatch(/embedded credentials/);
});
