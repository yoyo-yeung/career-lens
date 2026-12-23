import {
  emailMessageSchema,
  messageKey,
  suggest,
  type EmailProvider,
  type EmailFilter,
  type Suggestion,
} from "../../domain/email";
import type { Snapshot } from "../../domain/application";
import { RateLimitError } from "./provider-utils";
export class EmailSyncEngine {
  private cursors = new Map<string, string>();
  private seen = new Set<string>();
  private retryUntil = new Map<string, number>();
  clear() {
    this.cursors.clear();
    this.seen.clear();
    this.retryUntil.clear();
  }
  async sync(
    provider: EmailProvider,
    snapshot: Snapshot,
    filter: EmailFilter,
    accept: (suggestion: Suggestion) => void,
    signal: AbortSignal,
    now = new Date(),
  ) {
    const account = JSON.stringify([provider.kind, provider.accountKey]);
    const retry = this.retryUntil.get(account);
    if (retry && retry > Date.now()) throw new RateLimitError(retry);
    const key = JSON.stringify([
      account,
      filter.days,
      filter.folder,
      filter.search,
    ]);
    const lower =
      now.getTime() - Math.max(1, Math.min(90, filter.days)) * 86400000;
    const previous = this.cursors.get(key);
    const since = new Date(
      Math.max(lower, previous ? Date.parse(previous) - 120_000 : lower),
    ).toISOString();
    const until = now.toISOString();
    let found = 0;
    try {
      for await (const page of provider.fetchMessages(
        { since, until, folder: filter.folder, search: filter.search },
        signal,
      )) {
        signal.throwIfAborted();
        for (const raw of page) {
          const message = emailMessageSchema.parse(raw);
          if (
            message.provider !== provider.kind ||
            message.accountKey !== provider.accountKey
          )
            throw new Error("Mailbox response account mismatch.");
          const id = messageKey(message);
          if (this.seen.has(id)) continue;
          const candidate = suggest(message, snapshot);
          if (candidate) {
            accept(candidate);
            found++;
          }
          this.seen.add(id);
        }
      }
      signal.throwIfAborted();
      this.cursors.set(key, until);
      return { lastSuccess: until, found };
    } catch (e) {
      if (e instanceof RateLimitError) this.retryUntil.set(account, e.retryAt);
      throw e;
    }
  }
}
