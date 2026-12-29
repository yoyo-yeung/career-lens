import { z } from 'zod';
import { emailHtmlText } from '../eml';
import { emailMessageSchema } from '../models';
import { requestJson } from './http';
import {
  accountHash,
  mailboxReferenceKey,
  checkCancelled,
  ProviderError,
  since,
  type EmailProvider,
  type ConnectionStatus,
  type SyncRequest,
} from './types';

const scope = 'https://www.googleapis.com/auth/gmail.readonly';
const base = 'https://gmail.googleapis.com/gmail/v1/users/me/';
type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
};
type GoogleOAuth = {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (response: TokenResponse) => void;
    error_callback: () => void;
  }): { requestAccessToken(options: { prompt: string }): void };
  revoke(
    token: string,
    callback: (response: { successful: boolean }) => void,
  ): void;
};
function googleOAuth() {
  return (
    window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } }
  ).google?.accounts?.oauth2;
}
let scriptPromise: Promise<GoogleOAuth> | undefined;
export function loadGoogleOAuth(): Promise<GoogleOAuth> {
  const existing = googleOAuth();
  if (existing) return Promise.resolve(existing);
  scriptPromise ??= new Promise<GoogleOAuth>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const timeout = setTimeout(fail, 15000);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('Google authorisation library could not load.'));
    }
    script.onload = () => {
      clearTimeout(timeout);
      const oauth = googleOAuth();
      if (oauth) resolve(oauth);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch((error) => {
    scriptPromise = undefined;
    throw error;
  });
  return scriptPromise;
}
const idSchema = z.object({ id: z.string().min(1) });
const profileSchema = z.object({
  emailAddress: z.string().email(),
  historyId: z.string().regex(/^\d+$/),
});
const listSchema = z.object({
  messages: z.array(idSchema).default([]),
  nextPageToken: z.string().optional(),
});
const historySchema = z.object({
  historyId: z.string().regex(/^\d+$/),
  nextPageToken: z.string().optional(),
  history: z
    .array(
      z.object({
        messagesAdded: z.array(z.object({ message: idSchema })).default([]),
        messagesDeleted: z.array(z.object({ message: idSchema })).default([]),
        labelsAdded: z.array(z.object({ message: idSchema })).default([]),
      }),
    )
    .default([]),
});
type Part = {
  mimeType?: string | undefined;
  filename?: string | undefined;
  headers?: { name: string; value: string }[] | undefined;
  body?:
    | { data?: string | undefined; attachmentId?: string | undefined }
    | undefined;
  parts?: Part[] | undefined;
};
const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z
      .array(z.object({ name: z.string(), value: z.string() }))
      .optional(),
    body: z
      .object({
        data: z.string().optional(),
        attachmentId: z.string().optional(),
      })
      .optional(),
    parts: z.array(partSchema).optional(),
  }),
);
const messageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  internalDate: z.string(),
  payload: partSchema,
});
function header(part: Part, name: string) {
  return part.headers?.find((h) => h.name.toLowerCase() === name)?.value;
}
function textParts(part: Part, depth = 0): { plain: string[]; html: string[] } {
  const result = { plain: [] as string[], html: [] as string[] };
  if (
    depth > 12 ||
    part.filename ||
    /^attachment/i.test(header(part, 'content-disposition') ?? '') ||
    part.body?.attachmentId
  )
    return result;
  if (part.mimeType?.startsWith('multipart/')) {
    for (const child of part.parts ?? []) {
      const nested = textParts(child, depth + 1);
      result.plain.push(...nested.plain);
      result.html.push(...nested.html);
    }
    return result;
  }
  if (
    part.body?.data &&
    ['text/plain', 'text/html'].includes(part.mimeType ?? '')
  ) {
    const bytes = Uint8Array.from(
      atob(part.body.data.replace(/-/g, '+').replace(/_/g, '/')),
      (c) => c.charCodeAt(0),
    );
    const decoded = new TextDecoder().decode(bytes).slice(0, 100000);
    if (part.mimeType === 'text/plain') result.plain.push(decoded);
    else result.html.push(emailHtmlText(decoded));
  }
  return result;
}
export class GmailProvider implements EmailProvider {
  readonly id = 'gmail' as const;
  private state: ConnectionStatus = 'disconnected';
  private token: string | undefined;
  private oauthClient: GoogleOAuth | undefined;
  private expiry = 0;
  private account: string | undefined;
  get accountKey() {
    return this.account;
  }
  get status(): ConnectionStatus {
    return this.state === 'connected' && Date.now() >= this.expiry
      ? 'reauthorisation-required'
      : this.state;
  }
  constructor(
    private oauth = loadGoogleOAuth,
    private fetcher = fetch,
  ) {}
  private async get(path: string, signal: AbortSignal) {
    if (this.status !== 'connected' || !this.token)
      throw new ProviderError('Reauthorise Gmail before syncing.', 401);
    try {
      return await requestJson(
        base + path,
        this.token,
        signal,
        {},
        this.fetcher,
      );
    } catch (error) {
      if (error instanceof ProviderError && error.statusCode === 401) {
        this.state = 'reauthorisation-required';
      }
      throw error;
    }
  }
  async connect(clientId = '') {
    if (!clientId.trim()) throw new Error('Enter your Google OAuth client ID.');
    this.state = 'connecting';
    this.token = undefined;
    this.account = undefined;
    try {
      const oauth = await this.oauth();
      this.oauthClient = oauth;
      const response = await new Promise<TokenResponse>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Google authorisation timed out.')),
          120000,
        );
        const client = oauth.initTokenClient({
          client_id: clientId.trim(),
          scope,
          include_granted_scopes: false,
          callback: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          error_callback: () => {
            clearTimeout(timer);
            reject(new Error('Google authorisation was cancelled or blocked.'));
          },
        });
        client.requestAccessToken({ prompt: 'select_account' });
      });
      if (
        !response.access_token ||
        !response.scope?.split(' ').includes(scope) ||
        !response.expires_in
      )
        throw new Error('Gmail read-only authorisation was not granted.');
      this.token = response.access_token;
      this.expiry = Date.now() + response.expires_in * 1000 - 15000;
      this.state = 'connected';
      const profile = profileSchema.parse(
        await this.get('profile', new AbortController().signal),
      );
      this.account = await accountHash('gmail', profile.emailAddress);
    } catch {
      this.state = 'error';
      this.token = undefined;
      throw new Error(
        'Unable to connect Gmail. Check the client ID, allowed origin, test user access and consent.',
      );
    }
  }
  async disconnect() {
    const token = this.token,
      oauth = this.oauthClient;
    this.oauthClient = undefined;
    this.token = undefined;
    this.account = undefined;
    this.state = 'disconnected';
    if (!token || !oauth) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              'Google revocation could not be confirmed. Remove access in your Google Account.',
            ),
          ),
        10000,
      );
      oauth.revoke(token, (result) => {
        clearTimeout(timer);
        if (result.successful) resolve();
        else
          reject(
            new Error(
              'Google revocation could not be confirmed. Remove access in your Google Account.',
            ),
          );
      });
    });
  }
  async fetchRelevantMessages({
    preferences,
    cursor,
    signal,
    onMessage,
    onRemoved,
  }: SyncRequest) {
    if (!this.account) throw new ProviderError('Connect Gmail first.', 401);
    const cutoff = Date.parse(since(preferences.days));
    let changed: Set<string> | undefined;
    let checkpoint = cursor;
    if (cursor && /^\d+$/.test(cursor)) {
      changed = new Set();
      try {
        let pageToken: string | undefined;
        const historyPages = new Set<string>();
        do {
          if (pageToken && historyPages.has(pageToken))
            throw new Error('Gmail returned a repeated history page.');
          if (pageToken) historyPages.add(pageToken);
          const params = new URLSearchParams({
            startHistoryId: cursor,
            maxResults: '100',
          });
          params.append('historyTypes', 'messageAdded');
          params.append('historyTypes', 'labelAdded');
          params.append('historyTypes', 'messageDeleted');
          if (pageToken) params.set('pageToken', pageToken);
          const page = historySchema.parse(
            await this.get('history?' + params, signal),
          );
          for (const record of page.history)
            for (const entry of [
              ...record.messagesAdded,
              ...record.labelsAdded,
            ])
              changed.add(entry.message.id);
          for (const record of page.history) {
            for (const entry of record.messagesDeleted) {
              await onRemoved?.(
                await mailboxReferenceKey(
                  'gmail',
                  this.account,
                  entry.message.id,
                ),
              );
            }
          }
          checkpoint = page.historyId;
          pageToken = page.nextPageToken;
        } while (pageToken);
      } catch (error) {
        if (!(error instanceof ProviderError) || error.statusCode !== 404)
          throw error;
        changed = undefined;
        checkpoint = undefined;
      }
    } else checkpoint = undefined;
    checkpoint ??= profileSchema.parse(
      await this.get('profile', signal),
    ).historyId;
    if (changed?.size === 0) return checkpoint;
    let pageToken: string | undefined;
    const seen = new Set<string>();
    const pages = new Set<string>();
    do {
      if (pageToken && pages.has(pageToken))
        throw new Error('Gmail returned a repeated message page.');
      if (pageToken) pages.add(pageToken);
      const query =
        'after:' + Math.floor(cutoff / 1000) + ' ' + preferences.gmailQuery;
      const params = new URLSearchParams({ q: query, maxResults: '100' });
      for (const label of preferences.gmailLabels
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean))
        params.append('labelIds', label);
      if (pageToken) params.set('pageToken', pageToken);
      const page = listSchema.parse(
        await this.get('messages?' + params, signal),
      );
      for (const { id } of page.messages) {
        checkCancelled(signal);
        if (seen.has(id) || (changed && !changed.has(id))) continue;
        seen.add(id);
        let message: z.infer<typeof messageSchema>;
        try {
          message = messageSchema.parse(
            await this.get(
              'messages/' + encodeURIComponent(id) + '?format=full',
              signal,
            ),
          );
        } catch (error) {
          if (error instanceof ProviderError && error.statusCode === 404)
            continue;
          throw error;
        }
        if (Number(message.internalDate) < cutoff) continue;
        const parts = textParts(message.payload);
        const content = (parts.plain.length ? parts.plain : parts.html)
          .join('\n\n')
          .slice(0, 100000);
        const subject =
          header(message.payload, 'subject')?.slice(0, 1000) ?? '';
        if (!subject && !content.trim()) continue;
        await onMessage(
          emailMessageSchema.parse({
            source: 'gmail',
            mailboxProvider: 'gmail',
            mailboxReferenceKey: await mailboxReferenceKey(
              'gmail',
              this.account,
              message.id,
            ),
            providerMessageId:
              header(message.payload, 'message-id') ||
              'gmail:' + this.account + ':' + message.id,
            threadId: 'gmail:' + this.account + ':' + message.threadId,
            sender: header(message.payload, 'from')?.slice(0, 500),
            subject,
            content,
            receivedAt: new Date(Number(message.internalDate)).toISOString(),
            originalMessageUrl:
              'https://mail.google.com/mail/u/0/#all/' +
              encodeURIComponent(message.threadId),
          }),
        );
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return checkpoint;
  }
}
