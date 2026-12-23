import { expect, test, vi } from "vitest";
import { JobExtractionService } from "./job-extraction";
import { jobApplicationSchema } from "./application";
import {
  findSkills,
  normalizeSkills,
  extractJobSkills,
  analyzeSkills,
  buildSkillIndex,
  cleanProfile,
} from "./skills";
import {
  exportBackup,
  parseBackup,
  planRestore,
} from "../features/portability/backup";
const base = {
  id: "1",
  role: "Engineer",
  company: "Example",
  status: "Saved",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
test("aliases map predictably without collapsing distinct tools or substrings", () => {
  expect(
    normalizeSkills([
      "JS",
      "JavaScript",
      "TS",
      "Postgres",
      "PostgreSQL",
      "Amazon Web Services",
      "AWS",
      "React",
      "React Native",
    ]),
  ).toEqual([
    "AWS",
    "JavaScript",
    "PostgreSQL",
    "React",
    "React Native",
    "TypeScript",
  ]);
  const skills = findSkills(
    "React Native, Node.js, JavaScript, Java, C++, C#, .NET, ASP.NET Core, PostgreSQL, SQL, go to the rest area",
  );
  expect(skills).toEqual(
    expect.arrayContaining([
      "React Native",
      "Node.js",
      "JavaScript",
      "Java",
      "C++",
      "C#",
      ".NET",
      "ASP.NET Core",
      "PostgreSQL",
      "SQL",
    ]),
  );
  expect(skills).not.toContain("React");
  expect(skills).not.toContain("Go");
  expect(skills).not.toContain("REST");
  expect(skills).not.toContain("ASP.NET");
});
test("explicit and description skills distinguish requirements, preferences and unspecified mentions", () => {
  const job = jobApplicationSchema.parse({
    ...base,
    requiredSkills: ["JS", "JavaScript", "dbt"],
    desirableSkills: ["Postgres"],
    description:
      "Required skills: TS, Python\nPreferred skills: AWS\nResponsibilities:\nWork with Docker\nReact not required",
  });
  const skills = extractJobSkills(job);
  expect(skills.required).toEqual(
    expect.arrayContaining(["JavaScript", "TypeScript", "Python", "dbt"]),
  );
  expect(skills.required).not.toContain("React");
  expect(skills.desirable).toEqual(
    expect.arrayContaining(["PostgreSQL", "AWS"]),
  );
  expect(skills.mentioned).toContain("Docker");
  const profile = cleanProfile({
    confirmed: ["JS", "Postgres"],
    unconfirmed: ["JavaScript", "AWS"],
  });
  expect(profile).toEqual({
    confirmed: ["JavaScript", "PostgreSQL"],
    unconfirmed: ["AWS"],
  });
  const rows = analyzeSkills(
    [
      job,
      jobApplicationSchema.parse({
        ...base,
        id: "2",
        requiredSkills: ["JavaScript"],
        desirableSkills: ["JS"],
      }),
    ],
    profile,
  );
  expect(rows.find((r) => r.name === "JavaScript")).toMatchObject({
    required: 2,
    desirable: 1,
    total: 2,
    profile: "Confirmed",
  });
  expect(rows.find((r) => r.name === "AWS")).toMatchObject({
    desirable: 1,
    profile: "Unconfirmed",
  });
  expect(rows.find((r) => r.name === "Python")).toMatchObject({
    required: 1,
    profile: "Missing",
  });
});
test("saved profile round-trips through JSON backups and merge preserves unspecified local profile", () => {
  const profile = cleanProfile({ confirmed: ["TS"], unconfirmed: ["JS"] });
  const current = {
    jobs: [],
    activities: [],
    portable: { emailMatches: [], skillProfile: profile },
  };
  const backup = parseBackup(exportBackup(current));
  expect(backup.portable.skillProfile).toEqual(profile);
  expect(
    planRestore(current, { ...backup, portable: { emailMatches: [] } }, "merge")
      .portable?.skillProfile,
  ).toEqual(profile);
  expect(
    planRestore(
      current,
      { ...backup, portable: { emailMatches: [] } },
      "replace",
    ).portable?.skillProfile,
  ).toBeUndefined();
});

test("a snapshot skill index reuses extraction when filters or profile change", () => {
  const spy = vi.spyOn(JobExtractionService.prototype, "extract");
  try {
    const jobs = Array.from({ length: 60 }, (_, i) =>
      jobApplicationSchema.parse({
        ...base,
        id: String(i),
        description: "Required skills: JS, Postgres",
      }),
    );
    const index = buildSkillIndex(jobs);
    expect(spy).toHaveBeenCalledTimes(60);
    expect(
      analyzeSkills(
        jobs.slice(0, 10),
        { confirmed: ["JavaScript"], unconfirmed: [] },
        index,
      ).find((s) => s.name === "JavaScript"),
    ).toMatchObject({ required: 10, profile: "Confirmed" });
    expect(
      analyzeSkills(
        jobs.slice(10, 30),
        { confirmed: [], unconfirmed: ["Postgres"] },
        index,
      ).find((s) => s.name === "PostgreSQL"),
    ).toMatchObject({ required: 20, profile: "Unconfirmed" });
    expect(spy).toHaveBeenCalledTimes(60);
  } finally {
    spy.mockRestore();
  }
});
