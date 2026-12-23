import { z } from "zod";
import type { JobApplication } from "./application";
import { JobExtractionService } from "./job-extraction";
const aliases: Record<string, string[]> = {
  JavaScript: ["JS", "ECMAScript"],
  TypeScript: ["TS"],
  PostgreSQL: ["Postgres"],
  AWS: ["Amazon Web Services"],
  "AWS Lambda": ["Amazon Lambda"],
  "Amazon S3": ["AWS S3", "S3"],
  "Amazon EC2": ["AWS EC2", "EC2"],
  "Azure DevOps": [],
  "Azure Functions": [],
  Azure: ["Microsoft Azure"],
  GCP: ["Google Cloud Platform", "Google Cloud"],
  "React Native": [],
  React: ["React.js", "ReactJS"],
  "Node.js": ["NodeJS"],
  "Next.js": ["NextJS"],
  "Vue.js": ["Vue", "VueJS"],
  Angular: [],
  AngularJS: [],
  Svelte: [],
  Java: [],
  Python: [],
  "C++": [],
  "C#": [],
  ".NET": ["dotnet"],
  "ASP.NET": [],
  "ASP.NET Core": [],
  Go: ["Golang"],
  Rust: [],
  Kotlin: [],
  Swift: [],
  Ruby: [],
  PHP: [],
  Scala: [],
  R: [],
  SQL: [],
  "SQL Server": ["Microsoft SQL Server", "MSSQL"],
  MySQL: [],
  SQLite: [],
  MongoDB: [],
  Redis: [],
  DynamoDB: [],
  Snowflake: [],
  BigQuery: [],
  Elasticsearch: [],
  Docker: [],
  Kubernetes: ["K8s"],
  Terraform: [],
  Ansible: [],
  Linux: [],
  Git: [],
  GitHub: [],
  "GitHub Actions": [],
  GitLab: [],
  Jenkins: [],
  "CI/CD": ["Continuous integration", "Continuous delivery"],
  HTML: ["HTML5"],
  CSS: ["CSS3"],
  Tailwind: ["Tailwind CSS"],
  Sass: [],
  SCSS: [],
  Figma: [],
  "Design systems": [],
  Accessibility: ["WCAG"],
  REST: ["REST API", "RESTful"],
  GraphQL: [],
  OAuth: ["OAuth 2.0"],
  OpenID: ["OpenID Connect"],
  "Spring Boot": [],
  Django: [],
  Flask: [],
  FastAPI: [],
  Express: ["Express.js"],
  Pandas: [],
  NumPy: [],
  PyTorch: [],
  TensorFlow: [],
  Spark: ["Apache Spark"],
  Kafka: ["Apache Kafka"],
  Airflow: ["Apache Airflow"],
  Jest: [],
  Vitest: [],
  Playwright: [],
  Cypress: [],
  Selenium: [],
  Pytest: [],
  PowerBI: ["Power BI"],
  Tableau: [],
  Excel: ["Microsoft Excel"],
  MATLAB: [],
  Bash: [],
  PowerShell: [],
};
const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const aliasMap = new Map(
  Object.entries(aliases).flatMap(([name, values]) =>
    [name, ...values].map((value) => [key(value), name] as const),
  ),
);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = [...aliasMap]
  .sort((a, b) => b[0].length - a[0].length)
  .map(([alias, canonical]) => ({
    canonical,
    regex: new RegExp(
      "(?<![\\p{L}\\p{N}_])" +
        escapeRegex(alias).replace(/ /g, "\\s+") +
        "(?![\\p{L}\\p{N}_])",
      "giu",
    ),
    alias,
  }));
export function normalizeSkill(value: string) {
  const cleaned = value.trim().replace(/\s+/g, " ");
  return aliasMap.get(key(cleaned)) ?? cleaned;
}
export function normalizeSkills(values: string[]) {
  const unique = new Map<string, string>();
  for (const value of values) {
    const name = normalizeSkill(value);
    if (name && !unique.has(key(name))) unique.set(key(name), name);
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b));
}
export function findSkills(text: string) {
  const matches: { name: string; start: number; end: number }[] = [];
  for (const { canonical, regex, alias } of patterns) {
    // Single-letter skill names are useful only in their case-sensitive form.
    for (const m of text.matchAll(regex)) {
      if (alias === "r" && m[0] !== "R") continue;
      if (
        ["go", "react", "swift", "excel", "rest"].includes(alias) &&
        m[0] === m[0].toLowerCase()
      )
        continue;
      matches.push({
        name: canonical,
        start: m.index!,
        end: m.index! + m[0].length,
      });
    }
  }
  matches.sort(
    (a, b) => a.start - b.start || b.end - b.start - (a.end - a.start),
  );
  const accepted: typeof matches = [];
  let end = -1;
  for (const m of matches) {
    if (m.start >= end) {
      accepted.push(m);
      end = m.end;
    }
  }
  return normalizeSkills(accepted.map((m) => m.name));
}
export const skillProfileSchema = z
  .object({
    confirmed: z.array(z.string().trim().min(1).max(150)).max(500),
    unconfirmed: z.array(z.string().trim().min(1).max(150)).max(500),
  })
  .strict();
export type SkillProfile = z.infer<typeof skillProfileSchema>;
export const emptyProfile: SkillProfile = { confirmed: [], unconfirmed: [] };
export function cleanProfile(profile: SkillProfile): SkillProfile {
  const confirmed = normalizeSkills(profile.confirmed);
  const keys = new Set(confirmed.map(key));
  return skillProfileSchema.parse({
    confirmed,
    unconfirmed: normalizeSkills(profile.unconfirmed).filter(
      (s) => !keys.has(key(s)),
    ),
  });
}
const negated =
  /\b(?:not required|not necessary|no experience required|no .{1,60} required)\b/i;
function recognized(values: string[]) {
  return normalizeSkills(
    values.filter((v) => !negated.test(v)).flatMap((v) => findSkills(v)),
  );
}
function explicit(values: string[]) {
  return normalizeSkills(values.flatMap((v) => v.split(/[,;\n]/)));
}
export function extractJobSkills(job: JobApplication) {
  const description = job.description ?? "";
  const required = explicit(job.requiredSkills),
    desirable = explicit(job.desirableSkills);
  // Reuse local extraction for explicitly labelled skill lists.
  const extracted = new JobExtractionService().extract({ text: description });
  required.push(...recognized(extracted.fields.requiredSkills ?? []));
  desirable.push(...recognized(extracted.fields.desirableSkills ?? []));
  let section: "required" | "desirable" | undefined;
  for (const line of (extracted.text || description).split(/\r?\n/)) {
    const text = line.trim();
    if (!text || negated.test(text)) continue;
    if (
      /^(?:required skills|essential skills|requirements|must have|minimum qualifications|what you (?:need|bring))\s*:?/i.test(
        text,
      )
    ) {
      section = "required";
      required.push(...findSkills(text));
      continue;
    }
    if (
      /^(?:desirable skills|preferred skills|preferred qualifications|nice to have|bonus skills)\s*:?/i.test(
        text,
      )
    ) {
      section = "desirable";
      desirable.push(...findSkills(text));
      continue;
    }
    if (
      /^(?:responsibilities|about us|benefits|salary|location|our team|how to apply)\s*:?/i.test(
        text,
      ) ||
      /^[\w /-]{1,50}:$/.test(text)
    ) {
      section = undefined;
      continue;
    }
    if (/\b(?:not required|not necessary|no experience required)\b/i.test(text))
      continue;
    if (/\b(?:preferred|desirable|nice to have|a plus)\b/i.test(text))
      desirable.push(...findSkills(text));
    else if (
      /\b(?:required|must have|essential)\b/i.test(text) ||
      section === "required"
    )
      required.push(...findSkills(text));
    else if (section === "desirable") desirable.push(...findSkills(text));
  }
  const req = normalizeSkills(required),
    des = normalizeSkills(desirable);
  const listed = new Set([...req, ...des].map(key));
  return {
    required: req,
    desirable: des,
    mentioned: findSkills(extracted.text || description).filter(
      (s) => !listed.has(key(s)),
    ),
  };
}
export type SkillRow = {
  name: string;
  required: number;
  desirable: number;
  mentioned: number;
  total: number;
  profile: "Confirmed" | "Unconfirmed" | "Missing";
};
export function buildSkillIndex(jobs: JobApplication[]) {
  const unique = new Map<string, JobApplication>();
  for (const job of jobs) {
    const old = unique.get(job.id);
    if (!old || Date.parse(job.updatedAt) > Date.parse(old.updatedAt))
      unique.set(job.id, job);
  }
  return new Map([...unique].map(([id, job]) => [id, extractJobSkills(job)]));
}
export function analyzeSkills(
  jobs: JobApplication[],
  profile: SkillProfile,
  index?: ReturnType<typeof buildSkillIndex>,
) {
  const map = new Map<string, SkillRow>(),
    confirmed = new Set(profile.confirmed.map((s) => key(normalizeSkill(s)))),
    unconfirmed = new Set(
      profile.unconfirmed.map((s) => key(normalizeSkill(s))),
    );
  const skillIndex = index ?? buildSkillIndex(jobs);
  for (const id of new Set(jobs.map((job) => job.id))) {
    const skills = skillIndex.get(id);
    if (!skills) continue;
    const all = new Map<string, string>();
    for (const skill of [
      ...skills.required,
      ...skills.desirable,
      ...skills.mentioned,
    ])
      all.set(key(skill), skill);
    const required = new Set(skills.required.map(key)),
      desirable = new Set(skills.desirable.map(key)),
      mentioned = new Set(skills.mentioned.map(key));
    for (const [id, skill] of all) {
      const row = map.get(id) ?? {
        name: skill,
        required: 0,
        desirable: 0,
        mentioned: 0,
        total: 0,
        profile: confirmed.has(id)
          ? "Confirmed"
          : unconfirmed.has(id)
            ? "Unconfirmed"
            : "Missing",
      };
      row.total++;
      if (required.has(id)) row.required++;
      if (desirable.has(id)) row.desirable++;
      if (mentioned.has(id)) row.mentioned++;
      map.set(id, row);
    }
  }
  return [...map.values()].sort(
    (a, b) =>
      b.required - a.required ||
      b.total - a.total ||
      a.name.localeCompare(b.name),
  );
}
