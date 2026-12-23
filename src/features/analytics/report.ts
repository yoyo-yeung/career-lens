import Papa from "papaparse";
import type { analyze, AnalyticsFilters } from "./metrics";
import type { SkillRow } from "../../domain/skills";
type Report = ReturnType<typeof analyze>;
export const reportColumns = [
  "section",
  "category",
  "metric",
  "value",
  "numerator",
  "denominator",
  "unit",
] as const;
type Cell = string | number | null;
export function reportCsv(
  report: Report,
  skills: SkillRow[],
  filters: AnalyticsFilters = {},
) {
  const data: Cell[][] = [];
  function add(
    section: string,
    category: string,
    metric: string,
    value: Cell,
    numerator: Cell = null,
    denominator: Cell = null,
    unit = "count",
  ) {
    data.push([section, category, metric, value, numerator, denominator, unit]);
  }
  for (const [k, v] of Object.entries(filters))
    if (v) add("filter", "", k, v, null, null, "value");
  function metricRows(section: string, category: string, m: Report["metrics"]) {
    for (const key of [
      "vacancies",
      "submitted",
      "saved",
      "pending",
      "acknowledged",
      "undated",
      "followUps",
    ] as const)
      add(section, category, key, m[key]);
    for (const key of [
      "response",
      "interview",
      "rejection",
      "offer",
    ] as const) {
      const r = m[key];
      add(section, category, key, r.percent, r.count, r.denominator, "percent");
    }
    for (const key of ["firstResponse", "firstInterview"] as const) {
      const r = m[key];
      add(section, category, key, r.days, r.count, m.submitted, "median days");
    }
  }
  metricRows("summary", "All filtered records", report.metrics);
  report.months.forEach((m) =>
    add("submissions", m.month, "submitted", m.count),
  );
  for (const outcome of report.outcomes)
    for (const group of outcome.rows)
      metricRows("outcomes: " + outcome.category, group.name, group);
  for (const [name, rows] of [
    ["locations", report.locations],
    ["arrangements", report.arrangements],
    ["employment", report.employment],
  ] as const)
    for (const row of rows)
      add(
        name,
        row.name,
        "vacancies",
        row.count,
        row.count,
        report.metrics.vacancies,
      );
  add(
    "salary",
    "All filtered records",
    "unknown salary",
    report.salary.unknown,
  );
  add(
    "salary",
    "All filtered records",
    "missing currency or period",
    report.salary.unclassified,
  );
  for (const group of report.salary.groups) {
    add("salary", group.name, "known bounds", group.count);
    add("salary", group.name, "complete ranges", group.complete);
    add(
      "salary",
      group.name,
      "lowest advertised minimum",
      group.lowest,
      null,
      group.count,
      "amount",
    );
    add(
      "salary",
      group.name,
      "highest advertised maximum",
      group.highest,
      null,
      group.count,
      "amount",
    );
    add(
      "salary",
      group.name,
      "median midpoint",
      group.median,
      null,
      group.complete,
      "amount",
    );
    for (const bin of group.bins)
      add(
        "salary distribution",
        group.name,
        bin.from + " to " + bin.to,
        bin.count,
        bin.count,
        group.complete,
      );
  }
  for (const range of report.salary.ranges) {
    const group =
      (range.currency ?? "Unknown") + " / " + (range.period ?? "Unknown");
    add(
      "salary range",
      range.id + " · " + range.company + " · " + range.role,
      "minimum",
      range.min ?? null,
      null,
      null,
      group,
    );
    add(
      "salary range",
      range.id + " · " + range.company + " · " + range.role,
      "maximum",
      range.max ?? null,
      null,
      null,
      group,
    );
  }
  for (const j of report.followUps)
    add(
      "follow-up",
      j.id + " · " + j.company + " · " + j.role,
      "due date",
      j.followUp ?? null,
      null,
      null,
      "date",
    );
  for (const s of skills) {
    for (const key of ["required", "desirable", "mentioned", "total"] as const)
      add("skills", s.name, key, s[key], s[key], report.jobs.length);
    add("skills", s.name, "profile", s.profile, null, null, "value");
  }
  return (
    "\uFEFF" +
    Papa.unparse(
      { fields: [...reportColumns], data },
      { escapeFormulae: /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/ },
    )
  );
}
export function downloadReport(content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "careerlens-analytics.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
