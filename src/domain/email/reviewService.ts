import type { JobApplication } from '../application';
import { EmailClassifier } from './classifier';
import { ApplicationMatchingService } from './matching';
import {
  emailMessageSchema,
  emailReviewSchema,
  type EmailReview,
  emailUpdateSchema,
  messageKeys,
  senderDomain,
  type EmailMessageInput,
  type EmailUpdate,
} from './models';

export { emailReviewSchema, type EmailReview } from './models';

export interface EmailReviewRepository {
  list(): Promise<JobApplication[]>;
  emailUpdates(): Promise<EmailUpdate[]>;
  saveEmailUpdate(
    update: EmailUpdate,
  ): Promise<{ update: EmailUpdate; duplicate: boolean }>;
  confirmEmailUpdate(id: string, review: EmailReview): Promise<EmailUpdate>;
  dismissEmailUpdate(id: string): Promise<EmailUpdate>;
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
