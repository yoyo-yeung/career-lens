import type {
  ApplicationRepository,
  Change,
} from '../persistence/applicationRepository';
import {
  applicationInputSchema,
  jobApplicationSchema,
  localDate,
  type ApplicationActivity,
  type ApplicationInput,
  type JobApplication,
  type Status,
} from './application';

export type UndoReceipt = Change[];
export class ApplicationService {
  constructor(private repository: ApplicationRepository) {}

  list() {
    return this.repository.list();
  }
  activities(id: string) {
    return this.repository.activities(id);
  }

  private event(
    after: JobApplication,
    type: ApplicationActivity['type'],
    description: string,
    before?: JobApplication,
  ): ApplicationActivity {
    return {
      id: crypto.randomUUID(),
      applicationId: after.id,
      type,
      description,
      source: after.fictional ? 'demo' : 'manual',
      timestamp: after.updatedAt,
      ...(before?.status !== after.status
        ? { previousStatus: before?.status, newStatus: after.status }
        : {}),
    };
  }

  async create(input: ApplicationInput) {
    const timestamp = new Date().toISOString();
    const values = applicationInputSchema.parse(input);
    const after = jobApplicationSchema.parse({
      ...values,
      summaryMethod: values.generatedSummary ? values.summaryMethod : undefined,
      id: crypto.randomUUID(),
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    return this.save([
      { after, activity: this.event(after, 'created', 'Application created') },
    ]);
  }

  async edit(before: JobApplication, input: ApplicationInput) {
    const values = applicationInputSchema.parse(input);
    const after = jobApplicationSchema.parse({
      ...values,
      summaryMethod: values.generatedSummary ? values.summaryMethod : undefined,
      captureMethod: before.captureMethod ?? input.captureMethod,
      extractionEvidence: before.extractionEvidence ?? input.extractionEvidence,
      ...(before.originalDescription !== undefined
        ? { originalDescription: before.originalDescription }
        : {}),
      id: before.id,
      createdAt: before.createdAt,
      updatedAt: new Date().toISOString(),
      fictional: before.fictional,
    });
    return this.save([
      {
        before,
        after,
        activity: this.event(
          after,
          before.status === after.status ? 'edited' : 'status',
          before.status === after.status
            ? 'Application details updated'
            : 'Application details and status updated',
          before,
        ),
      },
    ]);
  }

  async setStatus(records: JobApplication[], status: Status) {
    return this.save(
      records
        .filter((before) => before.status !== status && !before.deletedAt)
        .map((before) => {
          const after = {
            ...before,
            status,
            updatedAt: new Date().toISOString(),
          };
          return {
            before,
            after,
            activity: this.event(after, 'status', 'Status changed', before),
          };
        }),
    );
  }

  async delete(before: JobApplication) {
    const timestamp = new Date().toISOString();
    const after = { ...before, deletedAt: timestamp, updatedAt: timestamp };
    return this.save([
      {
        before,
        after,
        activity: this.event(after, 'deleted', 'Application deleted', before),
      },
    ]);
  }

  async undo(receipt: UndoReceipt) {
    const timestamp = new Date().toISOString();
    await this.repository.commit(
      receipt.map((change) => {
        const before = change.after;
        const after = {
          ...(change.before ?? { ...before, deletedAt: timestamp }),
          updatedAt: timestamp,
        };
        return {
          before,
          after,
          activity: this.event(after, 'undo', 'Previous change undone', before),
        };
      }),
    );
  }

  private async save(changes: Change[]) {
    await this.repository.commit(changes);
    return changes;
  }

  async loadDemo() {
    const now = new Date();
    const offset = (days: number) => new Date(now.getTime() + days * 86400000);
    const examples: ApplicationInput[] = [
      {
        company: 'Fable Grove (fictional)',
        jobTitle: 'Product Designer',
        status: 'Interview',
        location: 'London',
        workingArrangement: 'Hybrid',
        tags: ['Design'],
        dateApplied: localDate(offset(-12)),
        interviewDate: localDate(offset(3)),
        requiredSkills: ['Figma', 'Prototyping'],
        desirableSkills: ['HTML', 'CSS'],
        salaryMin: 45000,
        salaryMax: 55000,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Annual',
        expectedSalary: 52000,
        experienceLevel: 'Mid-level',
        employmentType: 'Permanent',
        applicationSource: 'Company website',
        cvVersion: 'Design CV',
        notes: 'Fictional example for exploring CareerLens.',
      },
      {
        company: 'Northstar Lantern (fictional)',
        jobTitle: 'Frontend Engineer',
        status: 'Applied',
        location: 'Remote',
        workingArrangement: 'Remote',
        tags: ['React'],
        dateApplied: localDate(offset(-7)),
        followUpDate: localDate(now),
        requiredSkills: ['React.js', 'TypeScript', 'CSS'],
        desirableSkills: ['Next.js'],
        salaryMin: 50000,
        salaryMax: 65000,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Annual',
        expectedSalary: 60000,
        experienceLevel: 'Mid-level',
        employmentType: 'Permanent',
        applicationSource: 'Job board',
        cvVersion: 'Engineering CV',
      },
      {
        company: 'Cedar Orbit (fictional)',
        jobTitle: 'Data Analyst',
        status: 'Saved',
        location: 'Manchester',
        tags: ['Data'],
        requiredSkills: ['Python', 'SQL'],
        desirableSkills: ['Power BI'],
        salaryMin: 35000,
        salaryMax: 42000,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Annual',
        experienceLevel: 'Entry level',
        employmentType: 'Permanent',
        applicationSource: 'Job board',
      },
      {
        company: 'Paper Finch (fictional)',
        jobTitle: 'Software Engineer',
        status: 'Offer',
        location: 'Bristol',
        tags: ['Engineering'],
        dateApplied: localDate(offset(-20)),
        requiredSkills: ['TypeScript', 'Node.js', 'Postgres'],
        desirableSkills: ['Docker', 'AWS'],
        salaryMin: 60000,
        salaryMax: 75000,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Annual',
        expectedSalary: 70000,
        experienceLevel: 'Senior',
        employmentType: 'Permanent',
        applicationSource: 'Referral',
        cvVersion: 'Engineering CV',
      },
    ];
    const records = examples.map((input, index) =>
      jobApplicationSchema.parse({
        ...input,
        id: 'careerlens-fictional-v1-' + index,
        fictional: true,
        createdAt: input.dateApplied
          ? input.dateApplied + 'T12:00:00.000Z'
          : now.toISOString(),
        updatedAt: now.toISOString(),
      }),
    );
    return this.repository.importRecords(
      records,
      records.flatMap((record) => {
        const initial: ApplicationActivity = {
          id: record.id + '-created',
          applicationId: record.id,
          type: 'created',
          source: 'demo',
          timestamp: record.createdAt,
          newStatus: record.dateApplied ? 'Applied' : 'Saved',
          description: 'Fictional demo application created',
        };
        if (record.status === 'Interview' || record.status === 'Offer') {
          const interview: ApplicationActivity = {
            id: record.id + '-interview',
            applicationId: record.id,
            type: 'status',
            source: 'demo',
            timestamp: offset(-4).toISOString(),
            previousStatus: 'Applied',
            newStatus: 'Interview',
            description: 'Fictional interview invitation',
          };
          return record.status === 'Offer'
            ? [
                initial,
                interview,
                {
                  id: record.id + '-offer',
                  applicationId: record.id,
                  type: 'status' as const,
                  source: 'demo' as const,
                  timestamp: offset(-1).toISOString(),
                  previousStatus: 'Interview' as const,
                  newStatus: 'Offer' as const,
                  description: 'Fictional offer received',
                },
              ]
            : [initial, interview];
        }
        return [initial];
      }),
    );
  }
}
