import Papa from 'papaparse';
import { z } from 'zod';
import {
  applicationActivitySchema,
  applicationFieldsSchema,
  jobApplicationSchema,
  type JobApplication,
  type ApplicationActivity,
} from './application';

export const backupSchema = z
  .object({
    version: z.literal(1),
    applications: z.array(jobApplicationSchema),
    activities: z.array(applicationActivitySchema),
  })
  .superRefine((backup, context) => {
    const ids = new Set(backup.applications.map((record) => record.id));
    if (
      ids.size !== backup.applications.length ||
      new Set(backup.activities.map((event) => event.id)).size !==
        backup.activities.length ||
      backup.activities.some((event) => !ids.has(event.applicationId))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Backup contains duplicate IDs or orphaned activity records',
      });
    }
  });

const fields = Object.keys(applicationFieldsSchema.shape);
const numeric = ['salaryMin', 'salaryMax', 'expectedSalary'];
const lists = ['requiredSkills', 'desirableSkills', 'tags'];

export function exportCsv(records: JobApplication[]) {
  return Papa.unparse(
    {
      fields: [...fields, 'fictional'],
      data: records
        .filter((record) => !record.deletedAt)
        .map((record) => [
          ...fields.map((key) => {
            const value = record[key as keyof JobApplication];
            return Array.isArray(value) ? JSON.stringify(value) : (value ?? '');
          }),
          String(record.fictional),
        ]),
    },
    { escapeFormulae: true },
  );
}

export function parseCsv(text: string): {
  applications: JobApplication[];
  activities: ApplicationActivity[];
} {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
  });
  if (parsed.errors.length)
    throw new Error(parsed.errors[0]?.message ?? 'Invalid CSV');
  if (
    !parsed.meta.fields?.includes('company') ||
    !parsed.meta.fields.includes('jobTitle')
  )
    throw new Error('CSV must include company and jobTitle columns.');
  const timestamp = new Date().toISOString();
  const applications = parsed.data.map((row) => {
    const values: Record<string, unknown> = {};
    for (const key of fields) {
      const value = row[key];
      if (!value?.trim()) continue;
      if (numeric.includes(key)) values[key] = Number(value);
      else if (lists.includes(key))
        values[key] = value.startsWith('[')
          ? JSON.parse(value)
          : value
              .split(',')
              .map((item) => item.trim())
              .filter(Boolean);
      else values[key] = value;
    }
    return jobApplicationSchema.parse({
      ...values,
      id: crypto.randomUUID(),
      createdAt: timestamp,
      updatedAt: timestamp,
      fictional: row.fictional === 'true',
    });
  });
  return {
    applications,
    activities: applications.map((record) =>
      applicationActivitySchema.parse({
        id: crypto.randomUUID(),
        applicationId: record.id,
        type: 'imported',
        source: 'import',
        description: 'Application imported from CSV',
        timestamp,
        newStatus: record.status,
      }),
    ),
  };
}
