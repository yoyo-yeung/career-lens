import {
  applicationSchema,
  jobApplicationSchema,
  statuses,
  type LegacyApplicationRepository,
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

export const demoJobs = records.slice(0, 22).map((row, i) => {
  const status = statuses[i % statuses.length];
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
    updatedAt: timestamp,
  });
});
