import { z } from 'zod';

export const captureMethods = [
  'manual',
  'paste',
  'json-ld',
  'extension',
] as const;
export const captureMethodSchema = z.enum(captureMethods);
export const summaryModeSchema = z.enum(['disabled', 'local', 'ai']);
export type SummaryMode = z.infer<typeof summaryModeSchema>;
export const freeModelSchema = z
  .string()
  .regex(
    /^(openrouter\/free|[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+:free)$/,
    'Choose a free OpenRouter model.',
  );
export const extractionFields = [
  'company',
  'jobTitle',
  'jobReference',
  'jobUrl',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryPeriod',
  'location',
  'workingArrangement',
  'employmentType',
  'experienceLevel',
  'requiredSkills',
  'desirableSkills',
  'visaSponsorship',
  'deadline',
] as const;
export const extractionFieldSchema = z.enum(extractionFields);
export type ExtractionField = z.infer<typeof extractionFieldSchema>;
export const extractionEvidenceSchema = z.object({
  field: extractionFieldSchema,
  provider: z.enum(['explicit', 'structured', 'rules', 'openrouter']),
  value: z.string(),
  evidence: z.string(),
  uncertain: z.boolean(),
});
export type ExtractionEvidence = z.infer<typeof extractionEvidenceSchema>;
