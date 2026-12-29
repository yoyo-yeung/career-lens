import { z } from 'zod';
import {
  applicationFieldsSchema,
  statusSchema,
  type JobApplication,
} from '../application';
import { EmailClassifier } from './classifier';
import { ApplicationMatchingService } from './matching';
import {
  emailMessageSchema,
  emailUpdateSchema,
  messageKeys,
  senderDomain,
  type EmailMessageInput,
  type EmailUpdate,
} from './models';

const date = z.string().datetime().nullable().optional();
export const emailReviewSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('existing'),
    applicationId: z.string().min(1),
    status: statusSchema.optional(),
    receivedAt: date,
  }),
  z.object({
    action: z.literal('create'),
    company: applicationFieldsSchema.shape.company,
    jobTitle: applicationFieldsSchema.shape.jobTitle,
    jobReference: applicationFieldsSchema.shape.jobReference,
    dateApplied: applicationFieldsSchema.shape.dateApplied,
    receivedAt: date,
  }),
]);
export type EmailReview = z.infer<typeof emailReviewSchema>;
export interface EmailReviewRepository {
  list(): Promise<JobApplication[]>;
  emailUpdates(): Promise<EmailUpdate[]>;
  saveEmailUpdate(
    update: EmailUpdate,
  ): Promise<{ update: EmailUpdate; duplicate: boolean }>;
  confirmEmailUpdate(id: string, review: EmailReview): Promise<EmailUpdate>;
  dismissEmailUpdate(id: string): Promise<EmailUpdate>;
  removeMailboxReference?(referenceKey: string): Promise<void>;
}
export class EmailReviewService {
  constructor(
    private repository: EmailReviewRepository,
    private classifier = new EmailClassifier(),
    private matcher = new ApplicationMatchingService(),
  ) {}
  async importMessage(input: EmailMessageInput) {
    const message = emailMessageSchema.parse(input);
    const keys = await messageKeys(message);
    const [records, previous] = await Promise.all([
      this.repository.list(),
      this.repository.emailUpdates(),
    ]);
    const classification = this.classifier.classify(message);
    const matches =
      classification.category === 'unrelated'
        ? { candidates: [], ambiguous: false }
        : this.matcher.match(message, records, previous, keys.threadKey);
    const update = emailUpdateSchema.parse({
      ...keys,
      mailboxProvider: message.mailboxProvider,
      mailboxReferenceKey: message.mailboxReferenceKey,
      originalMessageUrl: message.originalMessageUrl,
      senderDomain: senderDomain(message.sender),
      receivedAt: message.receivedAt,
      importedAt: new Date().toISOString(),
      category: classification.category,
      suggestedStatus: classification.suggestedStatus,
      classificationEvidence: classification.evidence,
      ...matches,
      fictional: message.source === 'demo',
      state: 'pending',
    });
    // The repository checks content and provider IDs in a write transaction.
    // Neither the subject, sender address nor full body is written to storage.
    const result = await this.repository.saveEmailUpdate(update);
    return {
      ...result,
      excerpt:
        result.update.category === classification.category
          ? classification.excerpt
          : undefined,
    };
  }
  async removeMailboxReference(referenceKey: string) {
    await this.repository.removeMailboxReference?.(referenceKey);
  }
  list() {
    return this.repository.emailUpdates();
  }
  confirm(id: string, review: EmailReview) {
    return this.repository.confirmEmailUpdate(
      id,
      emailReviewSchema.parse(review),
    );
  }
  dismiss(id: string) {
    return this.repository.dismissEmailUpdate(id);
  }
}
