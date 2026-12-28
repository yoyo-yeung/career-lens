import type {
  ApplicationRepository,
  Change,
} from '../persistence/applicationRepository';
import {
  applicationInputSchema,
  jobApplicationSchema,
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
    const examples: ApplicationInput[] = [
      {
        company: 'Fable Grove (fictional)',
        jobTitle: 'Product Designer',
        status: 'Interview',
        location: 'London',
        workingArrangement: 'Hybrid',
        tags: ['Design'],
        notes: 'Fictional example for exploring CareerLens.',
      },
      {
        company: 'Northstar Lantern (fictional)',
        jobTitle: 'Frontend Engineer',
        status: 'Applied',
        location: 'Remote',
        workingArrangement: 'Remote',
        tags: ['React'],
      },
      {
        company: 'Cedar Orbit (fictional)',
        jobTitle: 'Data Analyst',
        status: 'Saved',
        location: 'Manchester',
        tags: ['Data'],
      },
      {
        company: 'Paper Finch (fictional)',
        jobTitle: 'Software Engineer',
        status: 'Offer',
        location: 'Bristol',
        tags: ['Engineering'],
      },
    ];
    const now = new Date().toISOString();
    const records = examples.map((input, index) =>
      jobApplicationSchema.parse({
        ...input,
        id: 'careerlens-fictional-v1-' + index,
        fictional: true,
        createdAt: now,
        updatedAt: now,
      }),
    );
    return this.repository.importRecords(
      records,
      records.map((record) =>
        this.event(record, 'created', 'Fictional demo application loaded'),
      ),
    );
  }
}
