import { z } from 'zod';
import { hashText, type EmailMessageInput } from '../models';

export const mailboxProviderSchema = z.enum(['gmail', 'outlook']);
export type MailboxProvider = z.infer<typeof mailboxProviderSchema>;
export const syncPreferencesSchema = z.object({
  provider: mailboxProviderSchema.default('gmail'),
  gmailClientId: z.string().max(500).default(''),
  outlookClientId: z.string().max(500).default(''),
  days: z.number().int().min(1).max(365).default(30),
  gmailQuery: z
    .string()
    .max(2000)
    .default(
      '{subject:application subject:interview subject:recruitment subject:assessment subject:offer subject:job subject:position subject:career}',
    ),
  gmailLabels: z.string().max(500).default(''),
  outlookFolder: z.string().min(1).max(500).default('inbox'),
  outlookKeywords: z
    .string()
    .max(1000)
    .default(
      'application, interview, recruitment, assessment, offer, job, position, career, candidate',
    ),
  syncOnOpen: z.boolean().default(false),
  intervalMinutes: z.number().int().min(0).max(120).default(0),
});
export type SyncPreferences = z.infer<typeof syncPreferencesSchema>;
export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'disconnecting'
  | 'connected'
  | 'reauthorisation-required'
  | 'error';
export type SyncRequest = {
  preferences: SyncPreferences;
  cursor?: string | undefined;
  signal: AbortSignal;
  onRemoved?: (referenceKey: string) => Promise<void>;
  onMessage: (message: EmailMessageInput) => Promise<void>;
};
export interface EmailProvider {
  readonly id: MailboxProvider | 'manual' | 'demo';
  readonly status: ConnectionStatus;
  readonly accountKey: string | undefined;
  connect(clientId?: string): Promise<void>;
  disconnect(): Promise<void>;
  fetchRelevantMessages(request: SyncRequest): Promise<string | undefined>;
}
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}
export function checkCancelled(signal: AbortSignal) {
  signal.throwIfAborted();
}
export function since(days: number) {
  return new Date(Date.now() - days * 86400000).toISOString();
}
export async function accountHash(provider: string, account: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(provider + ':' + account.toLowerCase()),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function mailboxReferenceKey(
  provider: MailboxProvider,
  accountKey: string,
  id: string,
) {
  return hashText(JSON.stringify([provider, accountKey, id]));
}
