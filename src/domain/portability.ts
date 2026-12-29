import Papa from 'papaparse';
import { z } from 'zod';
import {
  applicationActivitySchema,
  jobApplicationSchema,
  statuses,
  type JobApplication,
  type ApplicationActivity,
} from './application';
import { emailMatchSchema, preferencesSchema } from './preferences';
import { emailUpdateSchema } from './email/models';

const backupData = z.object({
  applications: z.array(jobApplicationSchema),
  activities: z.array(applicationActivitySchema),
});
export const backupSchema = z
  .discriminatedUnion('version', [
    backupData.extend({ version: z.literal(1) }),
    backupData.extend({
      version: z.literal(2),
      preferences: preferencesSchema,
      emailMatches: z.array(emailMatchSchema),
      emailUpdates: z.array(emailUpdateSchema).optional(),
    }),
  ])
  .superRefine((backup, context) => {
    const ids = new Set(backup.applications.map((record) => record.id));
    const related =
      backup.version === 2
        ? [...backup.activities, ...backup.emailMatches]
        : backup.activities;
    const updates = backup.version === 2 ? (backup.emailUpdates ?? []) : [];
    const activityById = new Map(
      backup.activities.map((activity) => [activity.id, activity]),
    );
    const providerKeys = updates.flatMap((update) =>
      update.providerKey ? [update.providerKey] : [],
    );
    const unkeyedFingerprints = new Set(
      updates
        .filter((update) => !update.providerKey)
        .map((update) => update.fingerprint),
    );
    const duplicateContent = updates.some(
      (update) =>
        update.providerKey && unkeyedFingerprints.has(update.fingerprint),
    );
    if (
      new Set(updates.map((update) => update.id)).size !== updates.length ||
      new Set(providerKeys).size !== providerKeys.length ||
      duplicateContent ||
      updates.some(
        (update) =>
          update.candidates.some(
            (candidate) => !ids.has(candidate.applicationId),
          ) ||
          (update.applicationId && !ids.has(update.applicationId)) ||
          (update.activityId &&
            activityById.get(update.activityId)?.applicationId !==
              update.applicationId),
      )
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Backup contains duplicate or orphaned email update references',
      });
    }
    if (
      ids.size !== backup.applications.length ||
      new Set(backup.activities.map((event) => event.id)).size !==
        backup.activities.length ||
      (backup.version === 2 &&
        new Set(backup.emailMatches.map((match) => match.id)).size !==
          backup.emailMatches.length) ||
      related.some((record) => !ids.has(record.applicationId))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Backup contains duplicate IDs or orphaned related records',
      });
    }
  });
export type Backup = z.infer<typeof backupSchema>;
export type CurrentBackup = Extract<Backup, { version: 2 }>;

export function parseBackup(text: string): Backup {
  const value: unknown = JSON.parse(text);
  if (
    typeof value === 'object' &&
    value !== null &&
    'version' in value &&
    value.version !== 1 &&
    value.version !== 2
  ) {
    throw new Error(
      'Unsupported backup version. Use a compatible CareerLens backup.',
    );
  }
  return backupSchema.parse(value);
}

// Version 2 appends capture provenance and summary method to the version 1 columns.
export const csvFields = [
  'id',
  'company',
  'jobTitle',
  'jobUrl',
  'jobReference',
  'originalDescription',
  'generatedSummary',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryPeriod',
  'expectedSalary',
  'location',
  'workingArrangement',
  'employmentType',
  'experienceLevel',
  'requiredSkills',
  'desirableSkills',
  'visaSponsorship',
  'applicationSource',
  'deadline',
  'dateApplied',
  'status',
  'cvVersion',
  'recruiterContact',
  'followUpDate',
  'notes',
  'tags',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'fictional',
  'captureMethod',
  'extractionEvidence',
  'summaryMethod',
  'interviewDate',
  'assessmentDeadline',
  'expectedSalaryCurrency',
  'expectedSalaryPeriod',
] as const satisfies readonly (keyof JobApplication)[];
export type CsvField = (typeof csvFields)[number];
const versionField = 'careerlensCsvVersion';
const activityFields = [
  'id',
  'applicationId',
  'type',
  'previousStatus',
  'newStatus',
  'description',
  'source',
  'timestamp',
  'emailReceivedAt',
] as const;
// Apostrophes are escaped too, so native CSV imports can unambiguously reverse
// protection without modifying ordinary third-party spreadsheet values.
const formulaRisk = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠']|')/u;
const csvOptions = { escapeFormulae: formulaRisk, newline: '\r\n' } as const;
function cell(value: unknown) {
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === 'boolean') return String(value);
  return value ?? '';
}
export function exportCsv(records: JobApplication[]) {
  return (
    '\uFEFF' +
    Papa.unparse(
      {
        fields: [versionField, ...csvFields],
        data: records.map((record) => {
          const safe = jobApplicationSchema.parse(record);
          return ['2', ...csvFields.map((key) => cell(safe[key]))];
        }),
      },
      csvOptions,
    )
  );
}
export function csvTemplate() {
  return exportCsv([]);
}
export function exportActivitiesCsv(activities: ApplicationActivity[]) {
  return (
    '\uFEFF' +
    Papa.unparse(
      {
        fields: [...activityFields],
        data: activities.map((activity) => {
          const safe = applicationActivitySchema.parse(activity);
          return activityFields.map((key) => cell(safe[key]));
        }),
      },
      csvOptions,
    )
  );
}

export type ColumnMapping = Partial<Record<CsvField, number>>;
export type CsvDocument = { columns: string[]; rows: string[][] };
export type CsvRow = {
  number: number;
  record?: JobApplication;
  provided: Partial<JobApplication>;
  separateId: string;
  errors: string[];
};

export function parseCsvDocument(text: string): CsvDocument {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), {
    skipEmptyLines: 'greedy',
  });
  if (parsed.errors.length)
    throw new Error(parsed.errors[0]?.message ?? 'Invalid CSV');
  const [columns, ...rows] = parsed.data;
  if (!columns?.length || columns.every((column) => !column.trim()))
    throw new Error('CSV must contain a header row.');
  if (!rows.length) throw new Error('CSV contains no application rows.');
  return { columns, rows };
}
const normalizeHeader = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const aliases: Partial<Record<CsvField, string[]>> = {
  company: [
    'organisation',
    'organization',
    'employer',
    'company name',
    '公司',
    '雇主',
  ],
  jobTitle: ['position', 'role', 'job title', 'title', '职位'],
  jobUrl: ['link', 'url', 'job link', 'advert url', '链接'],
  jobReference: ['reference', 'job id', 'vacancy reference', 'requisition id'],
  originalDescription: [
    'job description',
    'description',
    'advertisement',
    '职位描述',
  ],
  generatedSummary: ['summary'],
  salaryMin: ['minimum salary', 'min salary', 'salary minimum'],
  salaryMax: ['maximum salary', 'max salary', 'salary maximum'],
  expectedSalary: ['personal expected salary', 'salary expectation'],
  salaryCurrency: ['currency'],
  salaryPeriod: ['pay period'],
  workingArrangement: ['work arrangement', 'work mode'],
  employmentType: ['job type', 'contract type'],
  requiredSkills: ['skills', 'essential skills'],
  desirableSkills: ['preferred skills'],
  visaSponsorship: ['sponsorship'],
  applicationSource: ['source'],
  deadline: ['application deadline', 'closing date'],
  dateApplied: [
    'date submitted',
    'applied date',
    'application date',
    '申请日期',
  ],
  status: ['result', 'application status', '状态'],
  cvVersion: ['resume version', 'cv'],
  recruiterContact: ['recruiter', 'contact'],
  followUpDate: ['follow up', 'next follow up'],
  interviewDate: ['interview date', 'scheduled interview'],
  assessmentDeadline: [
    'assessment due',
    'assessment date',
    'assessment deadline',
  ],
  expectedSalaryCurrency: ['personal salary currency'],
  expectedSalaryPeriod: ['personal salary period'],
  notes: ['comments', '备注'],
  tags: ['labels'],
};
export function suggestMapping(columns: string[]): ColumnMapping {
  const normalized = columns.map(normalizeHeader);
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  for (const field of csvFields) {
    const names = [field, ...(aliases[field] ?? [])].map(normalizeHeader);
    for (const name of names) {
      const matches = normalized.flatMap((header, index) =>
        header === name && !used.has(index) ? [index] : [],
      );
      if (matches.length === 1) {
        mapping[field] = matches[0]!;
        used.add(matches[0]!);
        break;
      }
    }
  }
  return mapping;
}

const numericFields: CsvField[] = ['salaryMin', 'salaryMax', 'expectedSalary'];
const listFields: CsvField[] = [
  'requiredSkills',
  'desirableSkills',
  'tags',
  'extractionEvidence',
];
const dateFields: CsvField[] = [
  'deadline',
  'dateApplied',
  'followUpDate',
  'interviewDate',
  'assessmentDeadline',
];
const timestampFields: CsvField[] = ['createdAt', 'updatedAt', 'deletedAt'];
const canonicalEnums: Partial<Record<CsvField, string[]>> = {
  status: [...statuses],
  salaryPeriod: ['Hourly', 'Daily', 'Weekly', 'Monthly', 'Annual'],
  expectedSalaryPeriod: ['Hourly', 'Daily', 'Weekly', 'Monthly', 'Annual'],
  workingArrangement: ['On-site', 'Hybrid', 'Remote'],
  captureMethod: ['manual', 'paste', 'json-ld', 'extension'],
  summaryMethod: ['local', 'ai', 'manual'],
};
const enumAliases: Partial<Record<CsvField, Record<string, string>>> = {
  status: {
    submitted: 'Applied',
    'application submitted': 'Applied',
    pending: 'Under review',
    'in review': 'Under review',
    'in progress': 'Under review',
    'interview scheduled': 'Interview',
    unsuccessful: 'Rejected',
    'not selected': 'Rejected',
    hired: 'Accepted',
    'offer accepted': 'Accepted',
    'offer received': 'Offer',
  },
  salaryPeriod: {
    year: 'Annual',
    yearly: 'Annual',
    'per year': 'Annual',
    month: 'Monthly',
    week: 'Weekly',
    day: 'Daily',
    hour: 'Hourly',
  },
  workingArrangement: {
    onsite: 'On-site',
    office: 'On-site',
    'on site': 'On-site',
    'work from home': 'Remote',
  },
};
function normalizeDate(value: string) {
  const yearFirst = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(value);
  if (yearFirst)
    return [
      yearFirst[1],
      yearFirst[2]!.padStart(2, '0'),
      yearFirst[3]!.padStart(2, '0'),
    ].join('-');
  const date = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (date) {
    const first = Number(date[1]),
      second = Number(date[2]);
    if (first <= 12 && second <= 12 && first !== second)
      throw new Error('Ambiguous date. Use YYYY-MM-DD.');
    return [
      date[3],
      String(first > 12 ? second : first).padStart(2, '0'),
      String(first > 12 ? first : second).padStart(2, '0'),
    ].join('-');
  }
  return value;
}
function normalizeCell(field: CsvField, raw: string): unknown {
  const value = raw.trim();
  if (numericFields.includes(field)) {
    const number = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(value)
      ? Number(value.replace(/,/g, ''))
      : Number(value);
    if (!/^[\d.eE+,-]+$/.test(value) || !Number.isFinite(number))
      throw new Error('Enter a valid number.');
    return number;
  }
  if (listFields.includes(field))
    return value.startsWith('[')
      ? JSON.parse(value)
      : value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
  if (dateFields.includes(field)) return normalizeDate(value);
  if (timestampFields.includes(field)) return value;
  if (field === 'salaryCurrency' || field === 'expectedSalaryCurrency')
    return value.toUpperCase();
  if (field === 'fictional') {
    if (/^(true|yes|1)$/i.test(value)) return true;
    if (/^(false|no|0)$/i.test(value)) return false;
    throw new Error('Use true or false.');
  }
  const options = canonicalEnums[field];
  if (options)
    return (
      options.find((option) => option.toLowerCase() === value.toLowerCase()) ??
      enumAliases[field === 'expectedSalaryPeriod' ? 'salaryPeriod' : field]?.[
        value.toLowerCase()
      ] ??
      value
    );
  return raw;
}

export function normalizeCsvRows(
  document: CsvDocument,
  mapping: ColumnMapping,
  timestamp = new Date().toISOString(),
): CsvRow[] {
  const versionIndex = document.columns.indexOf(versionField);
  const duplicateMappings =
    new Set(Object.values(mapping)).size !== Object.values(mapping).length;
  return document.rows.map((row, index) => {
    const provided: Record<string, unknown> = {};
    const errors: string[] = [];
    const separateId = crypto.randomUUID();
    const version = row[versionIndex];
    if (version && version !== '1' && version !== '2')
      errors.push('Unsupported CareerLens CSV version.');
    if (row.length !== document.columns.length)
      errors.push('Number of cells differs from the header.');
    if (duplicateMappings)
      errors.push('Each source column can map to only one field.');
    for (const field of csvFields) {
      const column = mapping[field];
      if (column === undefined) continue;
      let raw = row[column];
      if (raw === undefined || raw === '') continue;
      if (
        (version === '1' || version === '2') &&
        raw.startsWith("'") &&
        formulaRisk.test(raw.slice(1))
      )
        raw = raw.slice(1);
      if (!raw.trim() && !['originalDescription', 'notes'].includes(field))
        continue;
      try {
        provided[field] = normalizeCell(field, raw);
      } catch (error) {
        errors.push(
          field +
            ': ' +
            (error instanceof Error ? error.message : 'Invalid value'),
        );
      }
    }
    const result = jobApplicationSchema.safeParse({
      id: separateId,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...provided,
    });
    if (!result.success)
      errors.push(
        ...result.error.issues.map(
          (issue) => issue.path.join('.') + ': ' + issue.message,
        ),
      );
    const record = result.success && !errors.length ? result.data : undefined;
    return {
      number: index + 2,
      ...(record ? { record } : {}),
      provided: provided as Partial<JobApplication>,
      separateId,
      errors,
    };
  });
}

export function importActivity(
  record: JobApplication,
  before?: JobApplication,
): ApplicationActivity {
  return applicationActivitySchema.parse({
    id: crypto.randomUUID(),
    applicationId: record.id,
    type: 'imported',
    source: 'import',
    description: before
      ? 'Application updated from CSV'
      : 'Application imported from CSV',
    timestamp: new Date().toISOString(),
    previousStatus: before?.status,
    newStatus: record.status,
  });
}

// Convenience for callers importing an already mapped, fully valid file.
export function parseCsv(text: string) {
  const document = parseCsvDocument(text);
  const rows = normalizeCsvRows(document, suggestMapping(document.columns));
  const invalid = rows.find((row) => row.errors.length);
  if (invalid)
    throw new Error('Row ' + invalid.number + ': ' + invalid.errors.join('; '));
  const applications = rows.flatMap((row) => (row.record ? [row.record] : []));
  return {
    applications,
    activities: applications.map((record) => importActivity(record)),
  };
}
