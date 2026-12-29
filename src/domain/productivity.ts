import { z } from 'zod';
import {
  localDate,
  statusSchema,
  followUpDue,
  type JobApplication,
} from './application';
import type { EmailUpdate } from './email/models';

export const queueSchema = z.enum([
  'awaiting',
  'interviews',
  'assessments',
  'follow-ups',
  'saved',
  'recent',
]);
export type ApplicationQueue = z.infer<typeof queueSchema>;
export const queueLabels: Record<ApplicationQueue, string> = {
  awaiting: 'Awaiting a response',
  interviews: 'Upcoming interviews',
  assessments: 'Pending assessments',
  'follow-ups': 'Follow-ups due',
  saved: 'Recently saved vacancies',
  recent: 'Recently updated applications',
};
export const sortFieldSchema = z.enum([
  'company',
  'jobTitle',
  'status',
  'dateApplied',
  'followUpDate',
  'interviewDate',
  'assessmentDeadline',
  'updatedAt',
]);
export const savedFilterSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  query: z.string().max(1000),
  status: z.union([statusSchema, z.literal('')]),
  due: z.boolean(),
  queue: queueSchema.optional(),
  sort: sortFieldSchema,
  descending: z.boolean(),
  includeFictional: z.boolean().default(true),
});
export type SavedFilter = z.infer<typeof savedFilterSchema>;
export function queueRecords(
  records: JobApplication[],
  queue: ApplicationQueue,
  today = localDate(),
) {
  const active = records.filter((record) => !record.deletedAt);
  const recent = new Date(today + 'T00:00:00Z');
  recent.setUTCDate(recent.getUTCDate() - 6);
  const threshold = recent.toISOString().slice(0, 10);
  switch (queue) {
    case 'awaiting':
      return active
        .filter((record) =>
          ['Applied', 'Acknowledged', 'Under review'].includes(record.status),
        )
        .sort((a, b) =>
          (a.dateApplied ?? a.createdAt).localeCompare(
            b.dateApplied ?? b.createdAt,
          ),
        );
    case 'interviews':
      return active
        .filter(
          (record) =>
            !['Accepted', 'Rejected', 'Withdrawn'].includes(record.status) &&
            (record.interviewDate
              ? record.interviewDate >= today
              : record.status === 'Interview'),
        )
        .sort((a, b) =>
          (a.interviewDate ?? '9999').localeCompare(b.interviewDate ?? '9999'),
        );
    case 'assessments':
      return active
        .filter(
          (record) =>
            !['Accepted', 'Rejected', 'Withdrawn'].includes(record.status) &&
            (record.status === 'Assessment' ||
              Boolean(record.assessmentDeadline)),
        )
        .sort((a, b) =>
          (a.assessmentDeadline ?? '9999').localeCompare(
            b.assessmentDeadline ?? '9999',
          ),
        );
    case 'follow-ups':
      return active
        .filter((record) => followUpDue(record, today))
        .sort((a, b) => a.followUpDate!.localeCompare(b.followUpDate!));
    case 'saved':
      return active
        .filter(
          (record) =>
            record.status === 'Saved' &&
            localDate(new Date(record.createdAt)) >= threshold,
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'recent':
      return active
        .filter((record) => localDate(new Date(record.updatedAt)) >= threshold)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
export function dashboardQueues(
  records: JobApplication[],
  updates: EmailUpdate[],
  includeFictional = false,
  today = localDate(),
) {
  const scoped = records.filter(
    (record) => includeFictional || !record.fictional,
  );
  return {
    queues: queueSchema.options.map((queue) => ({
      queue,
      records: queueRecords(scoped, queue, today),
    })),
    pending: updates.filter(
      (update) =>
        update.state === 'pending' && (includeFictional || !update.fictional),
    ),
  };
}
