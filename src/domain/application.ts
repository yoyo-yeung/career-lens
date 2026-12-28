import { z } from 'zod';
import {
  captureMethodSchema,
  extractionEvidenceSchema,
} from './jobs/captureSchema';

export const statuses = [
  'Saved',
  'Applied',
  'Acknowledged',
  'Under review',
  'Recruiter contacted',
  'Assessment',
  'Interview',
  'Offer',
  'Accepted',
  'Rejected',
  'Withdrawn',
] as const;
export const statusSchema = z.enum(statuses);
export type Status = z.infer<typeof statusSchema>;
const optionalText = z.string().trim().optional();
const date = z.string().date().optional();
const amount = z.number().finite().nonnegative().optional();
const timestamp = z.string().datetime();
const url = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS URL')
  .optional();

export const applicationFieldsSchema = z.object({
  company: z
    .string({ required_error: 'Company is required' })
    .trim()
    .min(1, 'Company is required'),
  jobTitle: z
    .string({ required_error: 'Job title is required' })
    .trim()
    .min(1, 'Job title is required'),
  jobUrl: url,
  jobReference: optionalText,
  originalDescription: z.string().optional(),
  generatedSummary: optionalText,
  summaryMethod: z.enum(['local', 'ai', 'manual']).optional(),
  captureMethod: captureMethodSchema.optional(),
  extractionEvidence: z.array(extractionEvidenceSchema).optional(),
  salaryMin: amount,
  salaryMax: amount,
  salaryCurrency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'Enter a three-letter currency code')
    .optional(),
  salaryPeriod: z
    .enum(['Hourly', 'Daily', 'Weekly', 'Monthly', 'Annual'])
    .optional(),
  expectedSalary: amount,
  location: optionalText,
  workingArrangement: z.enum(['On-site', 'Hybrid', 'Remote']).optional(),
  employmentType: optionalText,
  experienceLevel: optionalText,
  requiredSkills: z.array(z.string().trim().min(1)).default([]),
  desirableSkills: z.array(z.string().trim().min(1)).default([]),
  visaSponsorship: optionalText,
  applicationSource: optionalText,
  deadline: date,
  dateApplied: date,
  status: statusSchema.default('Saved'),
  cvVersion: optionalText,
  recruiterContact: optionalText,
  followUpDate: date,
  notes: z.string().optional(),
  tags: z.array(z.string().trim().min(1)).default([]),
});
const salaryRange = (value: {
  salaryMin?: number | undefined;
  salaryMax?: number | undefined;
}) =>
  value.salaryMin === undefined ||
  value.salaryMax === undefined ||
  value.salaryMin <= value.salaryMax;
export const applicationInputSchema = applicationFieldsSchema.refine(
  salaryRange,
  {
    message: 'Maximum salary must be at least the minimum',
    path: ['salaryMax'],
  },
);
export const jobApplicationSchema = applicationFieldsSchema
  .extend({
    id: z.string().min(1),
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: timestamp.optional(),
    fictional: z.boolean().default(false),
  })
  .refine(salaryRange, {
    message: 'Maximum salary must be at least the minimum',
    path: ['salaryMax'],
  });
export type ApplicationInput = z.input<typeof applicationInputSchema>;
export type JobApplication = z.infer<typeof jobApplicationSchema>;

export const applicationActivitySchema = z.object({
  id: z.string().min(1),
  applicationId: z.string().min(1),
  type: z.enum([
    'created',
    'edited',
    'status',
    'deleted',
    'undo',
    'imported',
    'email-update',
  ]),
  previousStatus: statusSchema.optional(),
  newStatus: statusSchema.optional(),
  description: z.string().min(1),
  source: z.enum(['manual', 'demo', 'import', 'email']),
  emailReceivedAt: timestamp.optional(),
  timestamp,
});
export type ApplicationActivity = z.infer<typeof applicationActivitySchema>;

export function duplicates(
  input: ApplicationInput,
  records: JobApplication[],
  excluding?: string,
) {
  const normalize = (value?: string) =>
    value?.trim().toLowerCase().replace(/\s+/g, ' ');
  return records.filter(
    (record) =>
      record.id !== excluding &&
      !record.deletedAt &&
      ((input.jobUrl && normalize(input.jobUrl) === normalize(record.jobUrl)) ||
        (normalize(input.company) === normalize(record.company) &&
          ((input.jobReference &&
            normalize(input.jobReference) === normalize(record.jobReference)) ||
            normalize(input.jobTitle) === normalize(record.jobTitle)))),
  );
}

export type SortField =
  | 'company'
  | 'jobTitle'
  | 'status'
  | 'dateApplied'
  | 'followUpDate'
  | 'updatedAt';
export function queryApplications(
  records: JobApplication[],
  query: string,
  status: Status | '',
  sort: SortField,
  descending: boolean,
  followUpOnly = false,
  today = localDate(),
) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return records
    .filter((record) => {
      const searchable = [
        record.company,
        record.jobTitle,
        record.location,
        record.jobReference,
        record.notes,
        ...record.tags,
        ...record.requiredSkills,
        ...record.desirableSkills,
      ]
        .join(' ')
        .toLowerCase();
      return (
        !record.deletedAt &&
        (!status || record.status === status) &&
        terms.every((term) => searchable.includes(term)) &&
        (!followUpOnly ||
          Boolean(record.followUpDate && record.followUpDate <= today))
      );
    })
    .sort((a, b) => {
      const left = a[sort];
      const right = b[sort];
      if (!left) return right ? 1 : 0;
      if (!right) return -1;
      return left.localeCompare(right) * (descending ? -1 : 1);
    });
}

export function localDate(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}
