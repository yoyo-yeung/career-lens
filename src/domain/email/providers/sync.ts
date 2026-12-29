import { z } from 'zod';
import { EmailClassifier } from '../classifier';
import { emailMessageSchema } from '../models';
import type { EmailReviewService } from '../reviewService';
import {
  checkCancelled,
  ProviderError,
  type EmailProvider,
  type MailboxProvider,
  type SyncPreferences,
} from './types';

export const syncResultSchema = z.object({
  at: z.string().datetime(),
  imported: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  unrelated: z.number().int().nonnegative(),
});
export type SyncResult = z.infer<typeof syncResultSchema>;
const checkpointSchema = z.object({
  cursor: z.string().max(100000).optional(),
  result: syncResultSchema,
});
export type SyncCheckpoint = z.infer<typeof checkpointSchema>;
const key = 'careerlens:mailbox-checkpoints:v1';
export interface CheckpointStore {
  get(key: string): SyncCheckpoint | undefined;
  put(key: string, checkpoint: SyncCheckpoint): void;
  clear(provider: MailboxProvider): void;
}
export class BrowserCheckpoints implements CheckpointStore {
  private read() {
    const value = localStorage.getItem(key);
    if (!value) return {};
    try {
      const parsed = z.record(z.unknown()).parse(JSON.parse(value));
      const valid: Record<string, SyncCheckpoint> = {};
      for (const [id, data] of Object.entries(parsed)) {
        const result = checkpointSchema.safeParse(data);
        if (result.success) valid[id] = result.data;
      }
      return valid;
    } catch {
      return {};
    }
  }
  get(id: string) {
    return this.read()[id];
  }
  put(id: string, checkpoint: SyncCheckpoint) {
    localStorage.setItem(
      key,
      JSON.stringify({
        ...this.read(),
        [id]: checkpointSchema.parse(checkpoint),
      }),
    );
  }
  clear(provider: MailboxProvider) {
    const records = this.read();
    for (const id of Object.keys(records))
      if (id.startsWith(provider + ':')) delete records[id];
    localStorage.setItem(key, JSON.stringify(records));
  }
}
export function checkpointKey(
  provider: EmailProvider,
  preferences: SyncPreferences,
) {
  const filters =
    provider.id === 'gmail'
      ? [preferences.gmailQuery, preferences.gmailLabels]
      : [preferences.outlookFolder, preferences.outlookKeywords];
  return (
    provider.id +
    ':' +
    provider.accountKey +
    ':' +
    JSON.stringify([preferences.days, ...filters])
  );
}
export class MailboxSyncService {
  private controller: AbortController | undefined;
  private retryAt = 0;
  constructor(
    private reviews: Pick<
      EmailReviewService,
      'importMessage' | 'removeMailboxReference'
    >,
    private checkpoints: CheckpointStore,
    private classifier = new EmailClassifier(),
  ) {}
  cancel() {
    this.controller?.abort();
  }
  async sync(provider: EmailProvider, preferences: SyncPreferences) {
    if (this.controller) throw new Error('A mailbox sync is already running.');
    if (Date.now() < this.retryAt)
      throw new Error('Mailbox rate limit reached. Wait before retrying.');
    const controller = new AbortController();
    this.controller = controller;
    const result = { at: '', imported: 0, duplicates: 0, unrelated: 0 };
    try {
      const id = checkpointKey(provider, preferences);
      const cursor = await provider.fetchRelevantMessages({
        preferences,
        cursor: this.checkpoints.get(id)?.cursor,
        signal: controller.signal,
        onRemoved: async (referenceKey) => {
          checkCancelled(controller.signal);
          await this.reviews.removeMailboxReference(referenceKey);
        },
        onMessage: async (input) => {
          checkCancelled(controller.signal);
          const message = emailMessageSchema.parse(input);
          if (this.classifier.classify(message).category === 'unrelated') {
            result.unrelated++;
            return;
          }
          const review = await this.reviews.importMessage(message);
          if (review.duplicate) result.duplicates++;
          else result.imported++;
        },
      });
      checkCancelled(controller.signal);
      result.at = new Date().toISOString();
      this.checkpoints.put(id, { cursor, result });
      return result;
    } catch (error) {
      if (error instanceof ProviderError && error.retryAfter !== undefined)
        this.retryAt = Date.now() + Math.max(1, error.retryAfter) * 1000;
      throw error;
    } finally {
      this.controller = undefined;
    }
  }
}
