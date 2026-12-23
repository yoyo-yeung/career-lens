import { terminalStatuses } from "../../domain/application";
import type {
  ApplicationActivity,
  JobApplication,
  Snapshot,
  Status,
} from "../../domain/application";

export const categories = {
  role: "Job title",
  company: "Company",
  source: "Application source",
  experienceLevel: "Experience level",
  cvVersion: "CV version",
  location: "Location",
  arrangement: "Working arrangement",
  employmentType: "Employment type",
} as const;
export type Category = keyof typeof categories;
export type AnalyticsFilters = Partial<
  Record<Category | "from" | "to", string>
>;
export const UNKNOWN = "Unknown";
const DAY = 86400000;
const meaningful = new Set<Status>([
  "Recruiter contacted",
  "Assessment",
  "Interview",
  "Offer",
  "Accepted",
  "Rejected",
]);

export function uniqueJobs(jobs: JobApplication[]) {
  const byId = new Map<string, JobApplication>();
  for (const job of jobs) {
    const old = byId.get(job.id);
    if (!old || Date.parse(job.updatedAt) > Date.parse(old.updatedAt))
      byId.set(job.id, job);
  }
  return [...byId.values()];
}
function indexHistory(activities: ApplicationActivity[]) {
  const indexed = new Map<string, ApplicationActivity[]>();
  const seen = new Set<string>();
  for (const event of activities) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const group = indexed.get(event.applicationId) ?? [];
    group.push(event);
    indexed.set(event.applicationId, group);
  }
  for (const group of indexed.values())
    group.sort(
      (a, b) =>
        Date.parse(a.timestamp) - Date.parse(b.timestamp) ||
        a.id.localeCompare(b.id),
    );
  return indexed;
}
// Status undo is a compensating event. Remove its most recent matching forward transition.
function effectiveEvents(events: ApplicationActivity[]) {
  const retained: ApplicationActivity[] = [];
  for (const event of events) {
    if (event.type === "status" && event.source === "undo") {
      let index = retained.length - 1;
      while (index >= 0) {
        const e = retained[index]!;
        if (
          e.type === "status" &&
          e.previousStatus === event.newStatus &&
          e.newStatus === event.previousStatus
        )
          break;
        index--;
      }
      if (index >= 0) {
        retained.splice(index, 1);
        continue;
      }
    }
    retained.push(event);
  }
  return retained;
}
type Evidence = { status: Status; day?: string };
export type ApplicationFact = {
  job: JobApplication;
  cohortDate?: string;
  submitted: boolean;
  submissionDate?: string;
  acknowledged: boolean;
  responded: boolean;
  interview: boolean;
  rejected: boolean;
  offer: boolean;
  pending: boolean;
  followUp: boolean;
  responseDays?: number;
  interviewDays?: number;
};
function duration(start: string | undefined, evidence: Evidence | undefined) {
  if (!start || !evidence?.day || evidence.day < start) return undefined;
  return (Date.parse(evidence.day) - Date.parse(start)) / DAY;
}
function fact(
  job: JobApplication,
  events: ApplicationActivity[],
  today: string,
): ApplicationFact {
  const evidence: Evidence[] = [];
  for (const event of effectiveEvents(events)) {
    if (
      event.previousStatus &&
      !evidence.some((e) => e.status === event.previousStatus)
    )
      evidence.push({ status: event.previousStatus });
    if (event.newStatus) {
      const dated =
        (event.type === "status" && event.source !== "undo") ||
        (event.type === "created" &&
          event.newStatus === "Applied" &&
          event.source !== "csv" &&
          event.source !== "migration" &&
          event.source !== "undo");
      evidence.push({
        status: event.newStatus,
        day: dated ? event.timestamp.slice(0, 10) : undefined,
      });
    }
  }
  if (!evidence.some((e) => e.status === job.status))
    evidence.push({ status: job.status });
  const reached = new Set(evidence.map((e) => e.status));
  const applied = evidence.find((e) => e.status === "Applied");
  const submitted = !!job.applied || reached.has("Applied");
  const submissionDate = job.applied ?? applied?.day;
  const cohortDate = submitted ? submissionDate : job.createdAt.slice(0, 10);
  const eligible = evidence.filter(
    (e) => !submissionDate || !e.day || e.day >= submissionDate,
  );
  const eligibleStatuses = new Set(eligible.map((e) => e.status));
  const firstResponse = eligible.find((e) => meaningful.has(e.status));
  const interview = eligible.find((e) => e.status === "Interview");
  return {
    job,
    cohortDate,
    submitted,
    submissionDate,
    acknowledged: submitted && eligibleStatuses.has("Acknowledged"),
    responded: submitted && !!firstResponse,
    interview: submitted && !!interview,
    rejected: submitted && eligibleStatuses.has("Rejected"),
    offer:
      submitted &&
      (eligibleStatuses.has("Offer") || eligibleStatuses.has("Accepted")),
    pending: submitted && !terminalStatuses.has(job.status),
    followUp:
      !!job.followUp &&
      job.followUp <= today &&
      !terminalStatuses.has(job.status),
    responseDays: submitted
      ? duration(submissionDate, firstResponse)
      : undefined,
    interviewDays: submitted ? duration(submissionDate, interview) : undefined,
  };
}
export function buildFacts(snapshot: Snapshot, today: string) {
  const history = indexHistory(snapshot.activities);
  return uniqueJobs(snapshot.jobs).map((job) =>
    fact(job, history.get(job.id) ?? [], today),
  );
}
export function filterFacts(
  facts: ApplicationFact[],
  filters: AnalyticsFilters,
) {
  return facts.filter((f) => {
    if (filters.from && (!f.cohortDate || f.cohortDate < filters.from))
      return false;
    if (filters.to && (!f.cohortDate || f.cohortDate > filters.to))
      return false;
    return (Object.keys(categories) as Category[]).every(
      (k) => !filters[k] || (f.job[k] ?? UNKNOWN) === filters[k],
    );
  });
}
export type Rate = {
  count: number;
  denominator: number;
  percent: number | null;
};
function rate(count: number, denominator: number): Rate {
  return {
    count,
    denominator,
    percent: denominator ? (100 * count) / denominator : null,
  };
}
function midpoint(low: number, high: number) {
  return low + (high - low) / 2;
}
function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return {
    count: sorted.length,
    days: sorted.length
      ? sorted.length % 2
        ? sorted[half]!
        : midpoint(sorted[half - 1]!, sorted[half]!)
      : null,
  };
}
export function metrics(facts: ApplicationFact[]) {
  const submitted = facts.filter((f) => f.submitted);
  const n = submitted.length;
  const count = (
    key:
      | "acknowledged"
      | "responded"
      | "interview"
      | "rejected"
      | "offer"
      | "pending",
  ) => submitted.filter((f) => f[key]).length;
  return {
    vacancies: facts.length,
    submitted: n,
    saved: facts.length - n,
    pending: count("pending"),
    acknowledged: count("acknowledged"),
    response: rate(count("responded"), n),
    interview: rate(count("interview"), n),
    rejection: rate(count("rejected"), n),
    offer: rate(count("offer"), n),
    firstResponse: median(
      submitted.flatMap((f) =>
        f.responseDays === undefined ? [] : [f.responseDays],
      ),
    ),
    firstInterview: median(
      submitted.flatMap((f) =>
        f.interviewDays === undefined ? [] : [f.interviewDays],
      ),
    ),
    undated: submitted.filter((f) => !f.submissionDate).length,
    followUps: facts.filter((f) => f.followUp).length,
  };
}
export function groupOutcomes(facts: ApplicationFact[], category: Category) {
  const groups = new Map<string, ApplicationFact[]>();
  for (const f of facts) {
    const key = f.job[category] ?? UNKNOWN;
    const group = groups.get(key) ?? [];
    group.push(f);
    groups.set(key, group);
  }
  return [...groups]
    .map(([name, group]) => ({ name, ...metrics(group) }))
    .sort((a, b) => b.vacancies - a.vacancies || a.name.localeCompare(b.name));
}
export function submissionsOverTime(facts: ApplicationFact[]) {
  const dates = facts
    .flatMap((f) => (f.submitted && f.submissionDate ? [f.submissionDate] : []))
    .sort();
  if (!dates.length) return [];
  const first = dates[0]!.slice(0, 7),
    last = dates[dates.length - 1]!.slice(0, 7);
  const ordinal = (m: string) =>
    Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  const monthly = ordinal(last) - ordinal(first) <= 120;
  const counts = new Map<string, number>();
  for (const date of dates) {
    const period = date.slice(0, monthly ? 7 : 4);
    counts.set(period, (counts.get(period) ?? 0) + 1);
  }
  if (monthly) {
    for (let i = ordinal(first); i <= ordinal(last); i++) {
      const month =
        String(Math.floor(i / 12)).padStart(4, "0") +
        "-" +
        String((i % 12) + 1).padStart(2, "0");
      if (!counts.has(month)) counts.set(month, 0);
    }
  } else {
    for (
      let year = Number(first.slice(0, 4));
      year <= Number(last.slice(0, 4));
      year++
    ) {
      const period = String(year).padStart(4, "0");
      if (!counts.has(period)) counts.set(period, 0);
    }
  }
  return [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({ month, count }));
}
export function distribution(
  jobs: JobApplication[],
  category: "location" | "arrangement" | "employmentType",
) {
  const counts = new Map<string, number>();
  function name(job: JobApplication) {
    const value = job[category];
    if (!value) return UNKNOWN;
    if (category === "arrangement") {
      const k = value.toLowerCase().trim();
      if (["remote", "hybrid"].includes(k))
        return k[0]!.toUpperCase() + k.slice(1);
      if (/^(on[- ]?site|in[- ]office|office[- ]based)$/.test(k))
        return "On-site";
      return "Other / mixed";
    }
    if (category === "employmentType") {
      if (/^permanent$/i.test(value.trim())) return "Permanent";
      if (
        /^(contract|contractor|fixed[-_ ]term|temporary|fixed[-_ ]term contract)$/i.test(
          value.trim(),
        )
      )
        return "Contract / fixed-term";
      return "Other / unspecified tenure";
    }
    return value;
  }
  for (const j of jobs) {
    const key = name(j);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
type SalaryRange = {
  id: string;
  company: string;
  role: string;
  currency?: string;
  period?: string;
  min?: number;
  max?: number;
  comparable: boolean;
};
const currencies = new Set(
  typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("currency")
    : ["GBP", "USD", "EUR", "CAD", "AUD", "CHF", "JPY", "INR", "CNY", "NZD"],
);
const normalizeCurrency = (value?: string) => {
  const code = value?.trim().toUpperCase();
  return code && currencies.has(code) && !["XXX", "XTS"].includes(code)
    ? code
    : undefined;
};
const normalizePeriod = (value?: string) => {
  const k = value?.trim().toLowerCase();
  if (
    k &&
    [
      "annual",
      "annually",
      "yearly",
      "year",
      "per year",
      "annum",
      "per annum",
      "p.a.",
    ].includes(k)
  )
    return "year";
  if (k && ["daily", "day", "per day"].includes(k)) return "day";
  if (k && ["hourly", "hour", "per hour", "hr"].includes(k)) return "hour";
  if (k && ["weekly", "week", "per week"].includes(k)) return "week";
  if (k && ["monthly", "month", "per month"].includes(k)) return "month";
  return undefined;
};
function histogram(values: number[]) {
  if (!values.length) return [];
  const min = values.reduce((a, b) => Math.min(a, b)),
    max = values.reduce((a, b) => Math.max(a, b));
  const width = (max - min) / 5;
  if (width === 0) return [{ from: min, to: max, count: values.length }];
  const bins = Array.from({ length: 5 }, (_, i) => ({
    from: min + i * width,
    to: i === 4 ? max : min + (i + 1) * width,
    count: 0,
  }));
  for (const v of values)
    bins[Math.min(4, Math.floor((v - min) / width))]!.count++;
  return bins;
}
export function salaryAnalysis(jobs: JobApplication[]) {
  const ranges: SalaryRange[] = jobs
    .filter((j) => j.salaryMin !== undefined || j.salaryMax !== undefined)
    .map((j) => ({
      id: j.id,
      company: j.company,
      role: j.role,
      currency: normalizeCurrency(j.currency) ?? j.currency,
      period: normalizePeriod(j.salaryPeriod) ?? j.salaryPeriod,
      comparable:
        !!normalizeCurrency(j.currency) && !!normalizePeriod(j.salaryPeriod),
      min: j.salaryMin,
      max: j.salaryMax,
    }));
  const grouped = new Map<string, SalaryRange[]>();
  for (const r of ranges) {
    if (!r.comparable) continue;
    const key = r.currency + " / " + r.period;
    const list = grouped.get(key) ?? [];
    list.push(r);
    grouped.set(key, list);
  }
  const groups = [...grouped]
    .map(([name, list]) => {
      const midpoints = list.flatMap((r) =>
        r.min !== undefined && r.max !== undefined
          ? [midpoint(r.min, r.max)]
          : [],
      );
      const minimums = list.flatMap((r) =>
        r.min === undefined ? [] : [r.min],
      );
      const maximums = list.flatMap((r) =>
        r.max === undefined ? [] : [r.max],
      );
      return {
        name,
        count: list.length,
        complete: midpoints.length,
        lowest: minimums.length
          ? minimums.reduce((a, b) => Math.min(a, b))
          : null,
        highest: maximums.length
          ? maximums.reduce((a, b) => Math.max(a, b))
          : null,
        median: median(midpoints).days,
        bins: histogram(midpoints),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    ranges,
    groups,
    unknown: jobs.length - ranges.length,
    unclassified: ranges.filter((r) => !r.comparable).length,
  };
}
export function buildReport(facts: ApplicationFact[]) {
  const jobs = facts.map((f) => f.job);
  return {
    facts,
    jobs,
    metrics: metrics(facts),
    months: submissionsOverTime(facts),
    outcomes: (
      ["role", "company", "source", "experienceLevel", "cvVersion"] as const
    ).map((category) => ({ category, rows: groupOutcomes(facts, category) })),
    locations: distribution(jobs, "location"),
    arrangements: distribution(jobs, "arrangement"),
    employment: distribution(jobs, "employmentType"),
    salary: salaryAnalysis(jobs),
    followUps: facts
      .filter((f) => f.followUp)
      .map((f) => f.job)
      .sort((a, b) => (a.followUp ?? "").localeCompare(b.followUp ?? "")),
  };
}

export function analyze(
  snapshot: Snapshot,
  filters: AnalyticsFilters,
  today: string,
) {
  return buildReport(filterFacts(buildFacts(snapshot, today), filters));
}
