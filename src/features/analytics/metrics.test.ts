import { expect, test } from "vitest";
import Papa from "papaparse";
import {
  jobApplicationSchema,
  applicationActivitySchema,
  type JobApplication,
  type ApplicationActivity,
  type Snapshot,
  type Status,
} from "../../domain/application";
import {
  analyze,
  buildFacts,
  filterFacts,
  groupOutcomes,
  metrics,
  salaryAnalysis,
  distribution,
  submissionsOverTime,
  uniqueJobs,
} from "./metrics";
import { reportCsv } from "./report";
import { analyzeSkills, cleanProfile } from "../../domain/skills";
const today = "2026-03-01";
function job(id: string, patch: Partial<JobApplication> = {}): JobApplication {
  return jobApplicationSchema.parse({
    id,
    company: "Acme",
    role: "Engineer",
    status: "Saved",
    createdAt: "2026-01-12T00:00:00Z",
    updatedAt: "2026-02-28T00:00:00Z",
    ...patch,
  });
}
function event(
  id: string,
  applicationId: string,
  date: string,
  previousStatus: Status | undefined,
  newStatus: Status,
  source: ApplicationActivity["source"] = "manual",
  type: ApplicationActivity["type"] = "status",
) {
  return applicationActivitySchema.parse({
    id,
    applicationId,
    timestamp: date + "T12:00:00Z",
    previousStatus,
    newStatus,
    source,
    type,
    description: "Fixture event",
  });
}
const jobs = [
  job("a", {
    applied: "2026-01-01",
    status: "Rejected",
    source: "Referral",
    cvVersion: "V1",
    experienceLevel: "Senior",
  }),
  job("b", {
    applied: "2026-01-01",
    status: "Acknowledged",
    source: "Job board",
  }),
  job("c", {
    applied: "2026-02-01",
    status: "Offer",
    company: "Beta",
    role: "Designer",
  }),
  job("d", { applied: "2026-01-10", status: "Applied", followUp: today }),
  job("e", { status: "Saved", followUp: "2026-02-28" }),
  job("f", { status: "Applied" }),
  job("g", { applied: "2026-01-10", status: "Applied" }),
  job("h", {
    applied: "2026-01-01",
    status: "Rejected",
    followUp: "2026-02-01",
  }),
  job("i", { applied: "2026-01-03", status: "Interview" }),
];
const events = [
  event("a1", "a", "2026-01-02", "Applied", "Acknowledged"),
  event("a2", "a", "2026-01-05", "Acknowledged", "Interview"),
  event("a3", "a", "2026-01-09", "Interview", "Rejected"),
  event("a4", "a", "2026-01-10", "Rejected", "Interview"),
  event("a5", "a", "2026-01-11", "Interview", "Rejected"),
  event("b1", "b", "2026-01-02", "Applied", "Acknowledged"),
  event("c1", "c", "2026-02-03", "Applied", "Offer"),
  event("g1", "g", "2026-01-12", "Applied", "Interview"),
  event("g2", "g", "2026-01-13", "Interview", "Applied", "undo"),
  event(
    "h1",
    "h",
    "2026-02-01",
    undefined,
    "Rejected",
    "migration",
    "migrated",
  ),
  event("i1", "i", "2026-01-01", "Saved", "Recruiter contacted"),
  event("i2", "i", "2026-01-03", "Recruiter contacted", "Applied"),
  event("i3", "i", "2026-01-08", "Applied", "Interview"),
];
const snapshot: Snapshot = {
  jobs: [
    ...jobs,
    job("a", { status: "Saved", updatedAt: "2026-01-01T00:00:00Z" }),
  ],
  activities: [
    ...events,
    events[1]!,
    event("orphan", "unknown", "2026-01-03", "Applied", "Offer"),
  ],
};
test("history-based metrics count unique applications and repeated milestones, excluding acknowledgements and undo", () => {
  const report = analyze(snapshot, {}, today);
  expect(report.metrics).toEqual({
    vacancies: 9,
    submitted: 8,
    saved: 1,
    pending: 6,
    acknowledged: 2,
    response: { count: 4, denominator: 8, percent: 50 },
    interview: { count: 2, denominator: 8, percent: 25 },
    rejection: { count: 2, denominator: 8, percent: 25 },
    offer: { count: 1, denominator: 8, percent: 12.5 },
    firstResponse: { count: 3, days: 4 },
    firstInterview: { count: 2, days: 4.5 },
    undated: 1,
    followUps: 2,
  });
  expect(report.facts.find((f) => f.job.id === "a")).toMatchObject({
    interview: true,
    rejected: true,
    responseDays: 4,
    interviewDays: 4,
  });
  expect(report.facts.find((f) => f.job.id === "g")).toMatchObject({
    responded: false,
    interview: false,
  });
  expect(report.months).toEqual([
    { month: "2026-01", count: 6 },
    { month: "2026-02", count: 1 },
  ]);
  expect(report.followUps.map((j) => j.id)).toEqual(["e", "d"]);
});
test("cohort dates, category filters and outcomes share the same record set", () => {
  const filtered = analyze(
    snapshot,
    { from: "2026-01-01", to: "2026-01-31", role: "Engineer" },
    today,
  );
  expect(filtered.metrics).toMatchObject({
    vacancies: 7,
    submitted: 6,
    undated: 0,
    rejection: { count: 2, denominator: 6 },
  });
  expect(analyze(snapshot, { company: "Beta" }, today).metrics.offer).toEqual({
    count: 1,
    denominator: 1,
    percent: 100,
  });
  const rows = groupOutcomes(buildFacts(snapshot, today), "source");
  expect(rows.find((r) => r.name === "Referral")).toMatchObject({
    vacancies: 1,
    interview: { count: 1, denominator: 1, percent: 100 },
  });
  expect(rows.find((r) => r.name === "Unknown")?.vacancies).toBe(7);
  expect(
    filterFacts(buildFacts(snapshot, today), { cvVersion: "V1" }).map(
      (f) => f.job.id,
    ),
  ).toEqual(["a"]);
  expect(uniqueJobs(snapshot.jobs)).toHaveLength(9);
});
test("zero denominators and unknown timing are not reported as zero performance", () => {
  const empty = metrics([]);
  expect(empty.response).toEqual({ count: 0, denominator: 0, percent: null });
  expect(empty.interview).toEqual(empty.response);
  expect(empty.rejection).toEqual(empty.response);
  expect(empty.offer).toEqual(empty.response);
  expect(empty.firstResponse).toEqual({ days: null, count: 0 });
  expect(empty.firstInterview).toEqual(empty.firstResponse);
  const unknown = analyze(
    { jobs: [job("late", { status: "Interview" })], activities: [] },
    {},
    today,
  );
  expect(unknown.metrics).toMatchObject({
    vacancies: 1,
    submitted: 0,
    interview: { count: 0, denominator: 0, percent: null },
  });
  const inferred = analyze(
    {
      jobs: [job("recorded", { status: "Interview" })],
      activities: [
        event("s", "recorded", "2026-01-01", "Saved", "Applied"),
        event("i", "recorded", "2026-01-03", "Applied", "Interview"),
      ],
    },
    {},
    today,
  );
  expect(inferred.metrics).toMatchObject({
    submitted: 1,
    firstResponse: { days: 2, count: 1 },
    firstInterview: { days: 2, count: 1 },
  });
});
test("month series includes zero-count gaps", () => {
  const facts = buildFacts(
    {
      jobs: [
        job("jan", { applied: "2026-01-01" }),
        job("mar", { applied: "2026-03-01" }),
      ],
      activities: [],
    },
    today,
  );
  expect(submissionsOverTime(facts)).toEqual([
    { month: "2026-01", count: 1 },
    { month: "2026-02", count: 0 },
    { month: "2026-03", count: 1 },
  ]);
});
test("salary groups use currency and period, unknowns and one-sided values have explicit counts", () => {
  const sample = [
    job("a", {
      salaryMin: 40,
      salaryMax: 60,
      currency: "USD",
      salaryPeriod: "hourly",
      expectedSalary: 999,
    }),
    job("b", {
      salaryMin: 60,
      salaryMax: 80,
      currency: "usd",
      salaryPeriod: "hour",
    }),
    job("c", { salaryMin: 80, currency: "USD", salaryPeriod: "hour" }),
    job("d", {
      salaryMin: 40000,
      salaryMax: 60000,
      currency: "GBP",
      salaryPeriod: "annual",
    }),
    job("e", {
      salaryMin: 100,
      salaryMax: 100,
      currency: "USD",
      salaryPeriod: "day",
    }),
    job("f", { salaryMin: 10, salaryMax: 20 }),
    job("g", { expectedSalary: 50000 }),
    job("h", {
      salaryMin: 0,
      salaryMax: 0,
      currency: "EUR",
      salaryPeriod: "year",
    }),
  ];
  const result = salaryAnalysis(sample);
  expect(result.unknown).toBe(1);
  expect(result.unclassified).toBe(1);
  expect(result.ranges).toHaveLength(7);
  const hourly = result.groups.find((g) => g.name === "USD / hour")!;
  expect(hourly).toMatchObject({
    count: 3,
    complete: 2,
    lowest: 40,
    highest: 80,
    median: 60,
  });
  expect(hourly.bins.reduce((s, b) => s + b.count, 0)).toBe(2);
  expect(result.groups.find((g) => g.name === "GBP / year")?.median).toBe(
    50000,
  );
  expect(result.groups.find((g) => g.name === "USD / day")?.median).toBe(100);
  expect(result.groups.find((g) => g.name === "EUR / year")?.median).toBe(0);
});
test("location, arrangement and employment type include unknown and avoid assuming tenure", () => {
  const rows = [
    job("a", {
      location: "London",
      arrangement: "Hybrid",
      employmentType: "Permanent",
    }),
    job("b", {
      location: "London",
      arrangement: "on site",
      employmentType: "Fixed-term",
    }),
    job("c", { arrangement: "Remote", employmentType: "Full-time" }),
    job("d"),
  ];
  expect(distribution(rows, "location")).toEqual([
    { name: "London", count: 2 },
    { name: "Unknown", count: 2 },
  ]);
  expect(distribution(rows, "arrangement")).toEqual(
    expect.arrayContaining([
      { name: "Hybrid", count: 1 },
      { name: "On-site", count: 1 },
      { name: "Remote", count: 1 },
      { name: "Unknown", count: 1 },
    ]),
  );
  expect(distribution(rows, "employmentType")).toEqual(
    expect.arrayContaining([
      { name: "Permanent", count: 1 },
      { name: "Contract / fixed-term", count: 1 },
      { name: "Other / unspecified tenure", count: 1 },
      { name: "Unknown", count: 1 },
    ]),
  );
});
test("filtered report CSV contains exactly the filtered denominator and formula-safe categories", () => {
  const unsafe = job("x", {
    company: '=HYPERLINK("bad")',
    applied: "2026-01-01",
    requiredSkills: ["JS"],
  });
  const report = analyze(
    { jobs: [...jobs, unsafe], activities: events },
    { company: unsafe.company },
    today,
  );
  const csv = reportCsv(
    report,
    analyzeSkills(
      report.jobs,
      cleanProfile({ confirmed: ["JavaScript"], unconfirmed: [] }),
    ),
    { company: unsafe.company },
  );
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: true,
  });
  expect(parsed.errors).toEqual([]);
  expect(parsed.data).toContainEqual(
    expect.objectContaining({
      section: "summary",
      metric: "submitted",
      value: "1",
    }),
  );
  expect(parsed.data).toContainEqual(
    expect.objectContaining({
      section: "skills",
      category: "JavaScript",
      metric: "profile",
      value: "Confirmed",
    }),
  );
  expect(parsed.data).toContainEqual(
    expect.objectContaining({
      section: "outcomes: company",
      category: '\'=HYPERLINK("bad")',
    }),
  );
  expect(parsed.data.some((r) => r.category === "Beta")).toBe(false);
});

test("current-only submitted outcomes contribute to rates without fabricated timing", () => {
  const current = analyze(
    {
      jobs: [
        job("accepted", { status: "Accepted", applied: "2026-01-01" }),
        job("interview", { status: "Interview", applied: "2026-01-01" }),
      ],
      activities: [],
    },
    {},
    today,
  );
  expect(current.metrics).toMatchObject({
    submitted: 2,
    response: { count: 2, denominator: 2, percent: 100 },
    interview: { count: 1, denominator: 2, percent: 50 },
    offer: { count: 1, denominator: 2, percent: 50 },
    firstResponse: { count: 0, days: null },
    firstInterview: { count: 0, days: null },
  });
});
test("unrecognised salary labels are retained but cannot enter comparable groups", () => {
  const report = salaryAnalysis([
    job("unknown-currency", {
      salaryMin: 100,
      salaryMax: 200,
      currency: "Unknown",
      salaryPeriod: "year",
    }),
    job("unknown-period", {
      salaryMin: 100,
      salaryMax: 200,
      currency: "GBP",
      salaryPeriod: "Unknown",
    }),
  ]);
  expect(report.ranges).toHaveLength(2);
  expect(report.groups).toEqual([]);
  expect(report.unclassified).toBe(2);
});

test("imported current Applied status without a submission date remains undated", () => {
  const imported = job("imported", { status: "Applied" });
  const report = analyze(
    {
      jobs: [imported],
      activities: [
        event(
          "import",
          "imported",
          "2026-01-12",
          undefined,
          "Applied",
          "csv",
          "created",
        ),
      ],
    },
    {},
    today,
  );
  expect(report.metrics).toMatchObject({ submitted: 1, undated: 1 });
  expect(report.months).toEqual([]);
});
test("timestamp ordering uses actual instants rather than differing ISO fractional precision", () => {
  const current = job("precise", { status: "Applied", applied: "2026-01-01" });
  const first = {
    ...event("first", "precise", "2026-01-02", "Applied", "Interview"),
    timestamp: "2026-01-02T12:00:00Z",
  } as ApplicationActivity;
  const undo = {
    ...event("undo", "precise", "2026-01-02", "Interview", "Applied", "undo"),
    timestamp: "2026-01-02T12:00:00.001Z",
  } as ApplicationActivity;
  expect(
    analyze({ jobs: [current], activities: [undo, first] }, {}, today).metrics
      .interview.count,
  ).toBe(0);
});

test("salary summaries stay finite for large valid amounts", () => {
  const report = salaryAnalysis([
    job("large-1", {
      salaryMin: 1e308,
      salaryMax: 1.5e308,
      currency: "GBP",
      salaryPeriod: "year",
    }),
    job("large-2", {
      salaryMin: 1.5e308,
      salaryMax: 1.7e308,
      currency: "GBP",
      salaryPeriod: "year",
    }),
  ]);
  const group = report.groups[0]!;
  expect(Number.isFinite(group.median)).toBe(true);
  expect(group.bins.reduce((n, bin) => n + bin.count, 0)).toBe(2);
});
