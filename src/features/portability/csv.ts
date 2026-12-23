import { withoutUrlCredentials } from "../../domain/url";
import { provenanceSchema, extractionFields } from "../../domain/extraction";
import Papa from "papaparse";
import { z } from "zod";
import {
  jobApplicationSchema,
  statuses,
  type JobApplication,
  type ApplicationActivity,
  type Snapshot,
  type Changes,
} from "../../domain/application";
import {
  activity,
  canonicalJobUrl,
  normalizeMatchText,
} from "../../domain/service";
export const fields = [
  "id",
  "company",
  "role",
  "url",
  "reference",
  "description",
  "salaryMin",
  "salaryMax",
  "currency",
  "salaryPeriod",
  "expectedSalary",
  "location",
  "arrangement",
  "employmentType",
  "experienceLevel",
  "requiredSkills",
  "desirableSkills",
  "visaSponsorship",
  "source",
  "deadline",
  "applied",
  "status",
  "cvVersion",
  "notes",
  "tags",
  "followUp",
  "createdAt",
  "updatedAt",
  "provenance",
] as const satisfies readonly (keyof JobApplication)[];
export type Field = (typeof fields)[number];
export const sensitive: Field[] = [
  "description",
  "notes",
  "expectedSalary",
  "cvVersion",
  "visaSponsorship",
  "url",
  "reference",
  "tags",
  "requiredSkills",
  "desirableSkills",
  "provenance",
];
const marker = "careerlens_csv_version";
const dangerous = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n]|')/;
const escape = (s: string) => (dangerous.test(s) ? "'" + s : s);
const unescape = (s: string) =>
  s.startsWith("'") && dangerous.test(s.slice(1)) ? s.slice(1) : s;
function cell(value: unknown) {
  return escape(
    value && typeof value === "object"
      ? JSON.stringify(value)
      : String(value ?? ""),
  );
}
export function exportCsv(jobs: JobApplication[], excluded: Field[] = []) {
  const columns = fields.filter(
    (f) =>
      !excluded.includes(f) && !(f === "provenance" && excluded.length > 0),
  );
  return (
    "\uFEFF" +
    Papa.unparse({
      fields: [marker, ...columns],
      data: jobs.map((raw) => {
        const job = jobApplicationSchema.parse(raw);
        return ["1", ...columns.map((f) => cell(job[f]))];
      }),
    })
  );
}
export function exportActivities(
  events: ApplicationActivity[],
  redact = false,
) {
  const columns = [
    "id",
    "applicationId",
    "type",
    "previousStatus",
    "newStatus",
    "description",
    "source",
    "timestamp",
  ] as const;
  return (
    "\uFEFF" +
    Papa.unparse({
      fields: [marker, ...columns],
      data: events.map((a) => [
        "1",
        ...columns.map((f) => cell(redact && f === "description" ? "" : a[f])),
      ]),
    })
  );
}
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases: Partial<Record<Field, string[]>> = {
  id: ["application id", "job id"],
  company: ["employer", "company name", "organisation", "organization"],
  role: ["job title", "title", "position", "job role"],
  url: ["job url", "link", "posting url"],
  reference: ["job reference", "requisition id"],
  description: ["job description"],
  salaryMin: ["minimum salary", "min salary", "salary from"],
  salaryMax: ["maximum salary", "max salary", "salary to"],
  currency: ["salary currency"],
  expectedSalary: ["personal expected salary", "desired salary"],
  arrangement: ["working arrangement", "work mode"],
  applied: ["application date", "date applied"],
  deadline: ["application deadline"],
  followUp: ["follow-up date", "reminder date"],
  status: ["stage", "current status"],
  cvVersion: ["resume version", "cv version"],
  source: ["application source"],
};
export type Mapping = Partial<Record<Field, number>>;
export type Parsed = {
  headers: string[];
  rows: string[][];
  errors: string[];
  mapping: Mapping;
  native: boolean;
  delimiter: string;
};
export function parseCsv(text: string): Parsed {
  const p = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
  });
  const [headers = [], ...rows] = p.data;
  const errors = p.errors.map(
    (e) => "Row " + ((e.row ?? 0) + 1) + ": " + e.message,
  );
  if (!headers.length) errors.push("File has no header row.");
  const native = headers.includes(marker);
  if (native && rows.some((r) => r[headers.indexOf(marker)] !== "1"))
    errors.push("Unsupported CareerLens CSV version.");
  const mapping: Mapping = {};
  for (const f of fields) {
    const candidates = [f, ...(aliases[f] ?? [])].map(key);
    const index = headers.findIndex((h) => candidates.includes(key(h)));
    if (index >= 0) mapping[f] = index;
  }
  return {
    headers,
    rows,
    errors,
    mapping,
    native,
    delimiter: p.meta.delimiter,
  };
}
export type DateOrder = "DMY" | "MDY";
function date(value: string, order: DateOrder) {
  if (z.iso.date().safeParse(value).success) return value;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (m) {
    const [, a, b, y] = m;
    return z.iso
      .date()
      .parse(
        y +
          "-" +
          (order === "DMY" ? b : a)!.padStart(2, "0") +
          "-" +
          (order === "DMY" ? a : b)!.padStart(2, "0"),
      );
  }
  throw new Error("Use YYYY-MM-DD or the selected day/month/year order.");
}
function salary(value: string, native: boolean) {
  if (native && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))
    return {
      amount: z.number().nonnegative().parse(Number(value)),
      currency: undefined,
    };
  const prefix = /^(GBP|USD|EUR|[£$€])\s*/i.exec(value)?.[1];
  const suffix = /\s*(GBP|USD|EUR)$/i.exec(value)?.[1];
  const cleaned = value
    .replace(/^(?:GBP|USD|EUR|[£$€])\s*/i, "")
    .replace(/\s*(?:GBP|USD|EUR)$/i, "")
    .trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(cleaned))
    throw new Error(
      "Use a non-negative number, optionally with currency symbol or thousands commas.",
    );
  const code = (label?: string) =>
    label === "£"
      ? "GBP"
      : label === "€"
        ? "EUR"
        : label === "$"
          ? undefined
          : label?.toUpperCase();
  const first = code(prefix),
    last = code(suffix);
  if (first && last && first !== last)
    throw new Error("Conflicting salary currencies.");
  return {
    amount: z
      .number()
      .nonnegative()
      .parse(Number(cleaned.replace(/,/g, ""))),
    currency: first ?? last,
  };
}
export type ImportRow = {
  line: number;
  separateId: string;
  job?: JobApplication;
  patch: Partial<JobApplication>;
  errors: string[];
};
export function previewCsv(
  parsed: Parsed,
  mapping: Mapping,
  order: DateOrder,
  now = new Date().toISOString(),
): ImportRow[] {
  return parsed.rows.map((row, i) => {
    const errors: string[] = [];
    const patch: Record<string, unknown> = {};
    const salaryCurrencies = new Set<string>();
    if (row.length !== parsed.headers.length)
      errors.push("Column count differs from header.");
    for (const f of fields) {
      const index = mapping[f];
      if (index === undefined) continue;
      let value = row[index] ?? "";
      if (parsed.native) value = unescape(value);
      value = value.trim();
      if (!value) continue;
      try {
        if (f === "provenance")
          patch[f] = provenanceSchema.parse(JSON.parse(value));
        else if (["salaryMin", "salaryMax", "expectedSalary"].includes(f)) {
          const parsedSalary = salary(value, parsed.native);
          patch[f] = parsedSalary.amount;
          if (f !== "expectedSalary" && parsedSalary.currency)
            salaryCurrencies.add(parsedSalary.currency);
        } else if (["applied", "deadline", "followUp"].includes(f))
          patch[f] = date(value, order);
        else if (["requiredSkills", "desirableSkills", "tags"].includes(f))
          patch[f] = value.startsWith("[")
            ? z.array(z.string()).parse(JSON.parse(value))
            : value
                .split(/[,;|]/)
                .map((s) => s.trim())
                .filter(Boolean);
        else if (f === "status") {
          const status = statuses.find(
            (s) => s.toLowerCase() === value.toLowerCase(),
          );
          if (!status) throw new Error("Unknown status");
          patch[f] = status;
        } else if (f === "url" && withoutUrlCredentials(value) !== value)
          throw new Error("Remove embedded credentials from the job URL.");
        else patch[f] = value;
      } catch (err) {
        errors.push(
          f + ": " + (err instanceof Error ? err.message : "Invalid value"),
        );
      }
    }
    if (typeof patch.currency === "string") {
      if (
        salaryCurrencies.size &&
        !salaryCurrencies.has(patch.currency.toUpperCase())
      )
        errors.push("Salary currency conflicts with the currency column.");
    } else if (salaryCurrencies.size === 1)
      patch.currency = [...salaryCurrencies][0];
    if (salaryCurrencies.size > 1)
      errors.push("Advertised salary bounds use different currencies.");
    const result = jobApplicationSchema.safeParse({
      id: crypto.randomUUID(),
      status: "Saved",
      createdAt: now,
      updatedAt: now,
      ...patch,
    });
    if (!result.success)
      errors.push(
        ...result.error.issues.map((e) => e.path.join(".") + ": " + e.message),
      );
    return {
      line: i + 2,
      separateId: crypto.randomUUID(),
      patch,
      errors,
      job: result.success && !errors.length ? result.data : undefined,
    };
  });
}
function matchKeys(job: JobApplication) {
  const company = normalizeMatchText(job.company);
  const strong = ["id:" + job.id];
  if (job.url) strong.push("url:" + canonicalJobUrl(job.url));
  if (job.reference)
    strong.push(
      "reference:" +
        JSON.stringify([company, normalizeMatchText(job.reference)]),
    );
  return {
    strong,
    weak: "title:" + JSON.stringify([company, normalizeMatchText(job.role)]),
  };
}
class ImportIndex {
  private jobs = new Map<string, JobApplication>();
  private keys = new Map<string, Set<JobApplication>>();
  constructor(jobs: JobApplication[]) {
    for (const job of jobs) this.put(job);
  }
  has(id: string) {
    return this.jobs.has(id);
  }
  put(job: JobApplication) {
    const previous = this.jobs.get(job.id);
    if (previous) {
      const keys = matchKeys(previous);
      for (const k of [...keys.strong, keys.weak])
        this.keys.get(k)?.delete(previous);
    }
    this.jobs.set(job.id, job);
    const keys = matchKeys(job);
    for (const k of [...keys.strong, keys.weak]) {
      let bucket = this.keys.get(k);
      if (!bucket) {
        bucket = new Set();
        this.keys.set(k, bucket);
      }
      bucket.add(job);
    }
  }
  matches(row: ImportRow) {
    if (!row.job) return [];
    const keys = matchKeys(row.job);
    const strong = new Set(
      keys.strong.flatMap((k) => [...(this.keys.get(k) ?? [])]),
    );
    if (strong.size) return [...strong].map((job) => ({ job, strong: true }));
    return [...(this.keys.get(keys.weak) ?? [])].map((job) => ({
      job,
      strong: false,
    }));
  }
}
export function matches(jobs: JobApplication[], row: ImportRow) {
  return new ImportIndex(jobs).matches(row);
}
export type Strategy = "skip" | "update" | "separate" | "review";
export type Decision = { action: "skip" | "update" | "separate"; id?: string };

export function evaluateImport(
  current: Snapshot,
  rows: ImportRow[],
  strategy: Strategy,
  decisions: Record<number, Decision> = {},
) {
  const index = new ImportIndex(current.jobs);
  const save = new Map<string, JobApplication>();
  const append: ApplicationActivity[] = [];
  const preview = rows.map((row) => {
    const found = index.matches(row);
    let outcome: "create" | "update" | "skip" = "create";
    let issue = "";
    try {
      if (!row.job || row.errors.length)
        throw new Error(
          "Resolve invalid row " + row.line + " before importing.",
        );
      let decision: Decision | undefined;
      if (found.length) {
        decision = decisions[row.line];
        if (!decision) {
          if (strategy === "skip") decision = { action: "skip" };
          else if (strategy === "separate") decision = { action: "separate" };
          else if (
            strategy === "update" &&
            found.length === 1 &&
            found[0]!.strong
          )
            decision = { action: "update", id: found[0]!.job.id };
          else throw new Error("Review conflict on row " + row.line);
        }
      }
      if (decision?.action === "skip")
        return { row, found, issue, outcome: "skip" as const };
      let job = row.job;
      if (decision?.action === "update") {
        const old = found.find((m) => m.job.id === decision.id)?.job;
        if (!old)
          throw new Error(
            "Conflict changed on row " + row.line + "; reopen preview.",
          );
        if (
          old.currency &&
          row.patch.currency &&
          old.currency.toUpperCase() !== row.patch.currency.toUpperCase() &&
          ((row.patch.salaryMin !== undefined &&
            row.patch.salaryMax === undefined &&
            old.salaryMax !== undefined) ||
            (row.patch.salaryMax !== undefined &&
              row.patch.salaryMin === undefined &&
              old.salaryMin !== undefined))
        )
          throw new Error(
            "Currency changed for only one salary bound. Include both bounds or review the record manually.",
          );
        job = jobApplicationSchema.parse({
          ...old,
          ...row.patch,
          id: old.id,
          createdAt: old.createdAt,
          updatedAt: new Date(
            Math.max(Date.now(), Date.parse(old.updatedAt) + 1),
          ).toISOString(),
        });
        if (old.provenance && !row.patch.provenance) {
          for (const field of extractionFields) {
            const evidence = old.provenance[field];
            if (
              evidence &&
              JSON.stringify(old[field]) !== JSON.stringify(job[field])
            ) {
              job.provenance = {
                ...job.provenance,
                [field]: { ...evidence, reviewed: true, modified: true },
              };
            }
          }
        }
        const statusChanged = old.status !== job.status;
        append.push(
          activity(
            job,
            statusChanged ? "status" : "edited",
            statusChanged
              ? old.status + " → " + job.status
              : "CSV import updated application",
            "csv",
            statusChanged ? old.status : undefined,
          ),
        );
        outcome = "update";
      } else {
        if (index.has(job.id)) job = { ...job, id: row.separateId };
        append.push(activity(job, "created", "Imported from CSV", "csv"));
      }
      index.put(job);
      save.set(job.id, job);
    } catch (e) {
      issue = e instanceof Error ? e.message : String(e);
    }
    return { row, found, issue, outcome };
  });
  return { preview, changes: { save: [...save.values()], append } };
}
export function planImport(
  current: Snapshot,
  rows: ImportRow[],
  strategy: Strategy,
  decisions: Record<number, Decision> = {},
): Changes {
  const { preview, changes } = evaluateImport(
    current,
    rows,
    strategy,
    decisions,
  );
  const blocked = preview.find((p) => p.issue);
  if (blocked) throw new Error(blocked.issue);
  return changes;
}
