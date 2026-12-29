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
// Vacancy links may be copied from authenticated pages. Remove recognizable
// authentication material while preserving ordinary job-reference parameters.
const credentialParameter =
  /^(?:access[_-]?token|refresh[_-]?token|id[_-]?token|oauth[_-]?token|auth[_-]?token|api[_-]?key|authorization|token|password)$/i;
function safeReferenceUrl(value: string) {
  const parsed = new URL(value);
  const queryCredentials = [...parsed.searchParams.keys()].filter((key) =>
    credentialParameter.test(key),
  );
  const fragmentCredentials = [
    ...new URLSearchParams(parsed.hash.slice(1)).keys(),
  ].some((key) => credentialParameter.test(key));
  if (
    !parsed.username &&
    !parsed.password &&
    !queryCredentials.length &&
    !fragmentCredentials
  )
    return value;
  parsed.username = '';
  parsed.password = '';
  queryCredentials.forEach((key) => parsed.searchParams.delete(key));
  if (fragmentCredentials) parsed.hash = '';
  return parsed.href;
}
const url = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS URL')
  .transform(safeReferenceUrl)
  .optional();

export const applicationFieldsSchema = z.object({
  company: z
    .string({ error: 'Company is required' })
    .trim()
    .min(1, 'Company is required'),
  jobTitle: z
    .string({ error: 'Job title is required' })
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
  expectedSalaryCurrency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'Enter a three-letter currency code')
    .optional(),
  expectedSalaryPeriod: z
    .enum(['Hourly', 'Daily', 'Weekly', 'Monthly', 'Annual'])
    .optional(),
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
  interviewDate: date,
  assessmentDeadline: date,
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

const folded = (value?: string) =>
  value?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
function vacancyUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
}
// The same canonical keys drive interactive warnings and indexed CSV review.
export function vacancyKeys(input: ApplicationInput) {
  const company = folded(input.company);
  const url = vacancyUrl(input.jobUrl);
  const reference = folded(input.jobReference);
  return {
    url,
    reference: reference ? JSON.stringify([company, reference]) : undefined,
    role: JSON.stringify([company, folded(input.jobTitle)]),
  };
}
export function duplicateVacancyEvidence(
  input: ApplicationInput,
  record: JobApplication,
) {
  const reasons: string[] = [];
  const left = vacancyKeys(input);
  const right = vacancyKeys(record);
  if (left.url && left.url === right.url) reasons.push('Same job URL');
  if (left.reference && left.reference === right.reference)
    reasons.push('Same company and job reference');
  const strong = reasons.length > 0;
  if (left.role === right.role)
    reasons.push('Similar company and role — may be a different vacancy');
  return { reasons, strong };
}
export function duplicates(
  input: ApplicationInput,
  records: JobApplication[],
  excluding?: string,
) {
  return records.filter(
    (record) =>
      record.id !== excluding &&
      !record.deletedAt &&
      duplicateVacancyEvidence(input, record).reasons.length > 0,
  );
}
export function followUpDue(record: JobApplication, today = localDate()) {
  return (
    !record.deletedAt &&
    Boolean(record.followUpDate && record.followUpDate <= today)
  );
}
export type SortField =
  | 'company'
  | 'jobTitle'
  | 'status'
  | 'dateApplied'
  | 'followUpDate'
  | 'interviewDate'
  | 'assessmentDeadline'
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
  const terms = query
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return records
    .filter((record) => {
      if (
        record.deletedAt ||
        (status && record.status !== status) ||
        (followUpOnly && !followUpDue(record, today))
      )
        return false;
      if (!terms.length) return true;
      const searchable = [
        record.company,
        record.jobTitle,
        record.location,
        record.jobReference,
        record.jobUrl,
        record.recruiterContact,
        record.applicationSource,
        record.cvVersion,
        record.experienceLevel,
        record.employmentType,
        record.workingArrangement,
        record.generatedSummary,
        record.originalDescription,
        record.notes,
        ...record.tags,
        ...record.requiredSkills,
        ...record.desirableSkills,
      ]
        .join(' ')
        .normalize('NFKC')
        .toLowerCase();
      return terms.every((term) => searchable.includes(term));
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
