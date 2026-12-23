import { z } from "zod";
import { withoutUrlCredentials } from "./url";
export const extractionFields = [
  "company",
  "role",
  "reference",
  "salaryMin",
  "salaryMax",
  "currency",
  "salaryPeriod",
  "location",
  "arrangement",
  "employmentType",
  "experienceLevel",
  "requiredSkills",
  "desirableSkills",
  "visaSponsorship",
  "deadline",
  "description",
  "url",
  "source",
] as const;
export type ExtractionField = (typeof extractionFields)[number];
export const evidenceSchema = z.object({
  method: z.enum(["structured", "deterministic", "openrouter", "manual"]),
  text: z.string().min(1),
  explicit: z.boolean(),
  reviewed: z.boolean(),
  modified: z.boolean(),
});
export const provenanceSchema = z
  .partialRecord(z.enum(extractionFields), evidenceSchema)
  .transform((provenance) => {
    const entry = provenance.url;
    if (!entry) return provenance;
    const text = withoutUrlCredentials(entry.text);
    return text === entry.text
      ? provenance
      : { ...provenance, url: { ...entry, text, modified: true } };
  });
export type Provenance = z.infer<typeof provenanceSchema>;
