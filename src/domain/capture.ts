import { z } from "zod";
import { JobExtractionService } from "./job-extraction";
export const CAPTURE_LIMIT = 500_000;
const safeUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash;
}, "Capture URL must omit credentials, queries and fragments");
const short = z.string().max(4000);
const scalar = z.union([short, z.number().finite().nonnegative()]);
const address = z
  .object({
    addressLocality: short.optional(),
    addressRegion: short.optional(),
    addressCountry: z
      .union([short, z.object({ name: short }).strict()])
      .optional(),
  })
  .strict();
const location = z
  .object({ address: z.union([short, address]).optional() })
  .strict();
const posting = z
  .object({
    "@type": z.literal("JobPosting"),
    title: short.optional(),
    hiringOrganization: z
      .union([short, z.object({ name: short }).strict()])
      .optional(),
    identifier: z
      .union([short, z.object({ value: short }).strict()])
      .optional(),
    description: z.string().max(150_000).optional(),
    jobLocation: z.union([location, z.array(location).max(30)]).optional(),
    jobLocationType: short.optional(),
    employmentType: z.union([short, z.array(short).max(50)]).optional(),
    experienceRequirements: z
      .union([short, z.object({ monthsOfExperience: scalar }).strict()])
      .optional(),
    skills: z.union([short, z.array(short).max(100)]).optional(),
    desirableSkills: z.union([short, z.array(short).max(100)]).optional(),
    visaSponsorship: short.optional(),
    validThrough: short.optional(),
    baseSalary: z
      .object({
        currency: short.optional(),
        value: z
          .union([
            scalar,
            z
              .object({
                minValue: scalar.optional(),
                maxValue: scalar.optional(),
                value: scalar.optional(),
                unitText: short.optional(),
              })
              .strict(),
          ])
          .optional(),
      })
      .strict()
      .optional(),
    applicationSource: short.optional(),
  })
  .strict();
export const captureSchema = z
  .object({
    format: z.literal("CareerLensCapture"),
    version: z.literal(1),
    capturedAt: z.iso.datetime(),
    url: safeUrl,
    title: short,
    text: z.string().max(150_000),
    metadata: posting.optional(),
    method: z.enum(["structured", "visible", "selection", "manual"]),
  })
  .strict()
  .refine(
    (c) => !!c.text.trim() || !!c.metadata,
    "Capture must contain advertisement text or JobPosting metadata",
  );
export type JobCapture = z.infer<typeof captureSchema>;
export function parseCapture(content: string): JobCapture {
  if (content.length > CAPTURE_LIMIT)
    throw new Error("Capture file is too large.");
  return captureSchema.parse(JSON.parse(content.replace(/^\uFEFF/, "")));
}
export function serializeCapture(capture: JobCapture) {
  const result = JSON.stringify(captureSchema.parse(capture), null, 2);
  if (result.length > CAPTURE_LIMIT)
    throw new Error("Capture file is too large.");
  return result;
}
export function extractCapture(capture: JobCapture) {
  const validated = captureSchema.parse(capture);
  return new JobExtractionService().extract({
    url: validated.url,
    text: validated.text,
    metadata: validated.metadata
      ? JSON.stringify(validated.metadata)
      : undefined,
  });
}
