import {
  applicationSchema,
  jobApplicationSchema,
  statuses,
  type LegacyApplicationRepository,
  type Status,
  type ApplicationActivity,
} from "../domain/application";

const companies = [
  "Linear",
  "Figma",
  "Stripe",
  "Notion",
  "Spotify",
  "Vercel",
  "Dropbox",
  "Framer",
];
const roles = [
  "Product Designer",
  "UX Designer",
  "Senior Product Designer",
  "Design Engineer",
  "UI Designer",
];
const locations = ["London, UK", "Remote", "Dublin, IE", "Manchester, UK"];
const stages = [
  "Applied",
  "Interview",
  "Applied",
  "Offer",
  "Rejected",
  "Applied",
  "Interview",
  "Applied",
  "Rejected",
  "Applied",
];
export const demoEnd = "2026-06-28";
const day = 86400000;
const records = [6, 4, 7, 3, 5, 2, 4, 6, 2, 3, 1, 2].flatMap((count, week) =>
  Array.from({ length: count }, (_, index) => {
    const i = week * 7 + index;
    return applicationSchema.parse({
      id: "demo-" + i,
      company: companies[i % companies.length],
      role: roles[i % roles.length],
      location: locations[i % locations.length],
      applied: new Date(Date.parse(demoEnd) - i * day)
        .toISOString()
        .slice(0, 10),
      stage: stages[i % stages.length],
      source: "demo",
    });
  }),
);
export const demoRepository: LegacyApplicationRepository = {
  async list() {
    return structuredClone(records);
  },
};

const samplePaths: Record<Status, Status[]> = {
  Saved: ["Saved"],
  Applied: ["Applied"],
  Acknowledged: ["Applied", "Acknowledged"],
  "Under review": ["Applied", "Acknowledged", "Under review"],
  "Recruiter contacted": ["Applied", "Recruiter contacted"],
  Assessment: ["Applied", "Acknowledged", "Assessment"],
  Interview: ["Applied", "Acknowledged", "Interview"],
  Offer: ["Applied", "Interview", "Offer"],
  Accepted: ["Applied", "Interview", "Offer", "Accepted"],
  Rejected: ["Applied", "Interview", "Rejected"],
  Withdrawn: ["Applied", "Withdrawn"],
};
const sampleTimestamp = (date: string, step: number) =>
  new Date(Date.parse(date + "T12:00:00.000Z") + step * 3 * day).toISOString();
export const demoJobs = records.slice(0, 22).map((row, i) => {
  const status = statuses[i % statuses.length]!;
  const timestamp = row.applied + "T12:00:00.000Z";
  return jobApplicationSchema.parse({
    ...row,
    status,
    applied: status === "Saved" ? undefined : row.applied,
    source: ["Company site", "Referral", "Job board"][i % 3],
    arrangement: ["Hybrid", "Remote", "On-site"][i % 3],
    tags: [i % 2 ? "Product" : "Design systems"],
    cvVersion: "Design v" + ((i % 3) + 1),
    createdAt: timestamp,
    updatedAt: sampleTimestamp(row.applied, samplePaths[status].length - 1),
    experienceLevel: ["Entry level", "Mid-level", "Senior"][i % 3],
    employmentType: i % 4 === 0 ? "Contract" : "Permanent",
    salaryMin:
      i % 5 === 0 ? undefined : i % 4 === 0 ? 350 + i * 10 : 42000 + i * 1200,
    salaryMax:
      i % 5 === 0 ? undefined : i % 4 === 0 ? 450 + i * 10 : 52000 + i * 1500,
    currency: i % 5 === 0 ? undefined : i % 3 === 0 ? "EUR" : "GBP",
    salaryPeriod: i % 5 === 0 ? undefined : i % 4 === 0 ? "day" : "year",
    requiredSkills: [
      ["Figma", "Accessibility", "JavaScript"],
      ["React", "TypeScript", "CSS"],
      ["Figma", "Design systems", "HTML"],
      ["JavaScript", "React Native", "Git"],
    ][i % 4],
    desirableSkills: [
      ["TypeScript", "React"],
      ["AWS", "Postgres"],
      ["Design systems", "Playwright"],
      ["Docker", "Node.js"],
    ][i % 4],
    description:
      "Fictional sample vacancy. Required skills: " +
      [
        ["Figma", "Accessibility", "JavaScript"],
        ["React", "TypeScript", "CSS"],
        ["Figma", "Design systems", "HTML"],
        ["JavaScript", "React Native", "Git"],
      ][i % 4]!.join(", "),
    followUp: i % 6 === 0 ? "2026-07-01" : undefined,
  });
});

export const demoActivities: ApplicationActivity[] = demoJobs.flatMap((job) => {
  const date = job.applied ?? job.createdAt.slice(0, 10);
  return samplePaths[job.status].map((status, i, path) => ({
    id: job.id + "-event-" + i,
    applicationId: job.id,
    type: i === 0 ? "created" : "status",
    previousStatus: i === 0 ? undefined : path[i - 1],
    newStatus: status,
    description:
      i === 0 ? "Fictional sample application" : path[i - 1] + " → " + status,
    source: "demo",
    timestamp: sampleTimestamp(date, i),
  }));
});
