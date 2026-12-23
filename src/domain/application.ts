import { provenanceSchema } from "./extraction";
import type { PortableState } from "./portable-state";
import { z } from "zod";
import { withoutUrlCredentials } from "./url";
export const stages = ["Applied", "Interview", "Offer", "Rejected"] as const;
export const applicationSchema = z.object({
  id: z.string().min(1),
  company: z.string().min(1),
  role: z.string().min(1),
  location: z.string().optional(),
  applied: z.iso.date(),
  stage: z.enum(stages),
  source: z.enum(["demo", "manual"]),
});
export type Application = z.infer<typeof applicationSchema>;
export interface LegacyApplicationRepository {
  list(): Promise<Application[]>;
}

export const statuses = [
  "Saved",
  "Applied",
  "Acknowledged",
  "Under review",
  "Recruiter contacted",
  "Assessment",
  "Interview",
  "Offer",
  "Accepted",
  "Rejected",
  "Withdrawn",
] as const;
export const terminalStatuses = new Set<Status>([
  "Accepted",
  "Rejected",
  "Withdrawn",
]);
const status = z.enum(statuses);
export type Status = z.infer<typeof status>;
const text = z.string().trim().min(1);
const optional = text.optional();
const money = z.number().nonnegative().optional();
const date = z.iso.date().optional();
const list = z.array(text).default([]);
export const jobApplicationSchema = z
  .object({
    id: text,
    company: text,
    role: text,
    url: z
      .url({ protocol: /^https?$/ })
      .transform(withoutUrlCredentials)
      .optional(),
    reference: optional,
    description: optional,
    salaryMin: money,
    salaryMax: money,
    currency: optional,
    salaryPeriod: optional,
    expectedSalary: money,
    location: optional,
    arrangement: optional,
    employmentType: optional,
    experienceLevel: optional,
    requiredSkills: list,
    desirableSkills: list,
    visaSponsorship: optional,
    source: optional,
    deadline: date,
    applied: date,
    status,
    cvVersion: optional,
    notes: optional,
    tags: list,
    followUp: date,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    provenance: provenanceSchema.optional(),
  })
  .refine(
    (j) =>
      j.salaryMin === undefined ||
      j.salaryMax === undefined ||
      j.salaryMax >= j.salaryMin,
    {
      message: "Maximum salary must be at least the minimum",
      path: ["salaryMax"],
    },
  );
export type JobApplication = z.infer<typeof jobApplicationSchema>;
export type Draft = Omit<
  z.input<typeof jobApplicationSchema>,
  "id" | "createdAt" | "updatedAt"
>;
export const applicationActivitySchema = z
  .object({
    id: text,
    applicationId: text,
    type: z.enum(["created", "edited", "status", "migrated", "restored"]),
    previousStatus: status.optional(),
    newStatus: status.optional(),
    description: text,
    source: z.enum(["manual", "demo", "migration", "undo", "csv", "email"]),
    timestamp: z.iso.datetime(),
  })
  .refine(
    (a) =>
      a.type !== "status" ||
      (a.previousStatus && a.newStatus && a.previousStatus !== a.newStatus),
  );
export type ApplicationActivity = z.infer<typeof applicationActivitySchema>;
export type Snapshot = {
  portable?: PortableState;
  jobs: JobApplication[];
  activities: ApplicationActivity[];
};
export type Changes = {
  portable?: PortableState;
  save?: JobApplication[];
  remove?: string[];
  append?: ApplicationActivity[];
};
export interface ApplicationRepository {
  read(): Promise<Snapshot>;
  commit(plan: (current: Snapshot) => Changes): Promise<void>;
}
