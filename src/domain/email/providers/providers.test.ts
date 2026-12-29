import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GmailProvider } from './gmail';
import { OutlookProvider } from './outlook';
import { requestJson } from './http';
import {
  MailboxSyncService,
  type CheckpointStore,
  type SyncCheckpoint,
} from './sync';
import { syncPreferencesSchema, type EmailProvider } from './types';
import { ManualEmailProvider, DemoEmailProvider } from './local';
import { emailFixtures } from '../fixtures';
import { EmailReviewService } from '../reviewService';
import {
  CareerLensDatabase,
  IndexedDBApplicationRepository,
} from '../../../persistence/applicationRepository';

beforeEach(() => vi.stubGlobal('crypto', webcrypto));
afterEach(() => vi.unstubAllGlobals());

const reply = (value: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(value), {
    status,
    ...(headers ? { headers } : {}),
  });
const preferences = syncPreferencesSchema.parse({});
const signal = () => new AbortController().signal;
const gmailOAuth =
  (scope = 'https://www.googleapis.com/auth/gmail.readonly') =>
  async () => ({
    initTokenClient: (config: {
      callback: (value: {
        access_token: string;
        expires_in: number;
        scope: string;
      }) => void;
    }) => ({
      requestAccessToken: () =>
        config.callback({
          access_token: 'mock-token',
          expires_in: 3600,
          scope,
        }),
    }),
    revoke: () => {},
  });
const profile = { emailAddress: 'test@example.com', historyId: '12' };
const gmailMessage = (id: string) => ({
  id,
  threadId: 'thread',
  internalDate: String(Date.now()),
  payload: {
    mimeType: 'text/plain',
    headers: [
      { name: 'Subject', value: 'Your application' },
      { name: 'From', value: 'jobs@example.com' },
      { name: 'Message-ID', value: '<' + id + '@example.com>' },
    ],
    body: {
      data: btoa(
        'Thank you for applying. We received your application.',
      ).replace(/=/g, ''),
    },
  },
});
const graphDelta =
  'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta';
const graphMessage = {
  id: 'one',
  subject: 'Interview invitation',
  receivedDateTime: new Date().toISOString(),
  bodyPreview: 'We invite you to an interview for the position',
  internetMessageId: '<one@example.com>',
  conversationId: 'thread',
  from: { emailAddress: { address: 'jobs@example.com' } },
  webLink: 'https://outlook.office.com/mail/inbox/id/one',
};
describe('Gmail provider', () => {
  it('connects, pages messages, and performs incremental history sync without retrieving unchanged bodies', async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = new URL(url);
      if (target.pathname.endsWith('/profile')) return reply(profile);
      if (target.pathname.endsWith('/history'))
        return reply({
          historyId: '14',
          history: [{ messagesAdded: [{ message: { id: 'two' } }] }],
        });
      if (target.pathname.endsWith('/messages'))
        return target.searchParams.has('pageToken')
          ? reply({ messages: [{ id: 'two' }] })
          : reply({ messages: [{ id: 'one' }], nextPageToken: 'second' });
      return reply(gmailMessage(target.pathname.split('/').at(-1)!));
    });
    const provider = new GmailProvider(gmailOAuth(), fetcher as typeof fetch);
    await provider.connect('client');
    const onMessage = vi.fn(async () => {});
    expect(
      await provider.fetchRelevantMessages({
        preferences,
        signal: signal(),
        onMessage,
      }),
    ).toBe('12');
    expect(onMessage).toHaveBeenCalledTimes(2);
    fetcher.mockClear();
    onMessage.mockClear();
    expect(
      await provider.fetchRelevantMessages({
        preferences,
        cursor: '12',
        signal: signal(),
        onMessage,
      }),
    ).toBe('14');
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(
      fetcher.mock.calls.some(([url]) => url.includes('/messages/one')),
    ).toBe(false);
  });
  it('recovers expired history and requires reauthorisation on HTTP 401', async () => {
    let expired = false;
    const fetcher = vi.fn(async (url: string) =>
      url.endsWith('/profile')
        ? reply(profile)
        : url.includes('/history?')
          ? reply({}, 404)
          : expired
            ? reply({}, 401)
            : reply({ messages: [] }),
    );
    const provider = new GmailProvider(gmailOAuth(), fetcher as typeof fetch);
    await provider.connect('client');
    const request = {
      preferences,
      cursor: '10',
      signal: signal(),
      onMessage: vi.fn(async () => {}),
    };
    expect(await provider.fetchRelevantMessages(request)).toBe('12');
    expired = true;
    await expect(provider.fetchRelevantMessages(request)).rejects.toThrow(
      'authorisation expired',
    );
    expect(provider.status).toBe('reauthorisation-required');
  });
  it('removes a deleted provider reference without fetching a message body', async () => {
    const fetcher = vi.fn(async (url: string) =>
      url.endsWith('/profile')
        ? reply(profile)
        : reply({
            historyId: '15',
            history: [{ messagesDeleted: [{ message: { id: 'removed' } }] }],
          }),
    );
    const provider = new GmailProvider(gmailOAuth(), fetcher as typeof fetch);
    await provider.connect('client');
    const onRemoved = vi.fn(async () => {});
    const onMessage = vi.fn(async () => {});
    expect(
      await provider.fetchRelevantMessages({
        preferences,
        cursor: '12',
        signal: signal(),
        onRemoved,
        onMessage,
      }),
    ).toBe('15');
    expect(onRemoved).toHaveBeenCalledWith(
      expect.stringMatching(/^[a-f0-9]{64}$/),
    );
    expect(onMessage).not.toHaveBeenCalled();
  });
  it('revokes the grant and clears the connected account on disconnect', async () => {
    const oauth = await gmailOAuth()();
    const revoke = vi.fn(
      (_token: string, callback: (value: { successful: boolean }) => void) =>
        callback({ successful: true }),
    );
    const provider = new GmailProvider(
      async () => ({ ...oauth, revoke }),
      (async () => reply(profile)) as typeof fetch,
    );
    await provider.connect('client');
    await provider.disconnect();
    expect(revoke).toHaveBeenCalledWith('mock-token', expect.any(Function));
    expect(provider.status).toBe('disconnected');
    expect(provider.accountKey).toBeUndefined();
  });
  it('rejects missing read scope', async () => {
    const provider = new GmailProvider(gmailOAuth('other'));
    await expect(provider.connect('client')).rejects.toThrow(
      'Unable to connect',
    );
    expect(provider.status).toBe('error');
  });
});
describe('Outlook provider', () => {
  it('uses delta pagination, reads only relevant messages, and validates continuation hosts', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/me/messages/'))
        return reply({
          ...graphMessage,
          body: {
            contentType: 'html',
            content:
              '<p>We invite you to an interview</p><script>bad()</script>',
          },
        });
      if (url.includes('page=2'))
        return reply({
          value: [],
          '@odata.deltaLink': graphDelta + '?token=next',
        });
      if (url.includes('token=next'))
        return reply({
          value: [],
          '@odata.deltaLink': graphDelta + '?token=final',
        });
      return reply({
        value: [
          graphMessage,
          {
            ...graphMessage,
            id: 'unrelated',
            subject: 'Lunch',
            bodyPreview: 'Lunch plans',
          },
        ],
        '@odata.nextLink': graphDelta + '?page=2',
      });
    });
    const provider = new OutlookProvider(
      async () => ({
        accountId: 'test',
        token: async () => 'mock-token',
        clear: async () => {},
      }),
      fetcher as typeof fetch,
    );
    await provider.connect('client');
    const onMessage = vi.fn(async () => {});
    const cursor = await provider.fetchRelevantMessages({
      preferences,
      signal: signal(),
      onMessage,
    });
    expect(cursor).toBe(graphDelta + '?token=next');
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.not.stringContaining('bad()'),
      }),
    );
    expect(
      await provider.fetchRelevantMessages({
        preferences,
        cursor,
        signal: signal(),
        onMessage,
      }),
    ).toBe(graphDelta + '?token=final');
    await expect(
      provider.fetchRelevantMessages({
        preferences,
        cursor: 'https://evil.test/steal',
        signal: signal(),
        onMessage,
      }),
    ).rejects.toThrow('Invalid Outlook');
  });
  it('handles failed connection and expired silent token', async () => {
    const failed = new OutlookProvider(async () => {
      throw new Error('denied');
    });
    await expect(failed.connect('client')).rejects.toThrow('Unable to connect');
    const provider = new OutlookProvider(async () => ({
      accountId: 'test',
      token: async () => {
        throw new Error('expired');
      },
      clear: async () => {},
    }));
    await provider.connect('client');
    await expect(
      provider.fetchRelevantMessages({
        preferences,
        signal: signal(),
        onMessage: vi.fn(),
      }),
    ).rejects.toThrow('expired');
    expect(provider.status).toBe('reauthorisation-required');
    await provider.disconnect();
    expect(provider.status).toBe('disconnected');
  });
});
describe('mailbox sync', () => {
  it('retries short throttling and respects long Retry-After', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(reply({}, 429, { 'Retry-After': '0' }))
      .mockResolvedValueOnce(reply({ ok: true }));
    expect(
      await requestJson('https://example.com', 'token', signal(), {}, fetcher),
    ).toEqual({ ok: true });
    fetcher.mockResolvedValueOnce(reply({}, 429, { 'Retry-After': '60' }));
    await expect(
      requestJson('https://example.com', 'token', signal(), {}, fetcher),
    ).rejects.toMatchObject({ retryAfter: 60 });
  });
  it('keeps a successful checkpoint on failure, deduplicates replay and never changes status', async () => {
    const db = new CareerLensDatabase('mailbox-sync-test');
    const repository = new IndexedDBApplicationRepository(db);
    const service = new EmailReviewService(repository);
    const values = new Map<string, SyncCheckpoint>();
    const checkpoints: CheckpointStore = {
      get: (id) => values.get(id),
      put: (id, value) => {
        values.set(id, value);
      },
      clear: () => values.clear(),
    };
    const sync = new MailboxSyncService(service, checkpoints);
    const message = emailFixtures.find((f) =>
      f.message.subject?.toLowerCase().includes('application'),
    )!.message;
    let fail = true;
    const provider: EmailProvider = {
      id: 'gmail',
      status: 'connected',
      accountKey: 'test',
      connect: async () => {},
      disconnect: async () => {},
      fetchRelevantMessages: async (request) => {
        await request.onMessage({
          ...message,
          source: 'gmail',
          mailboxProvider: 'gmail',
        });
        if (fail) throw new Error('network');
        return 'cursor';
      },
    };
    try {
      await expect(sync.sync(provider, preferences)).rejects.toThrow('network');
      expect(values.size).toBe(0);
      expect(await repository.emailUpdates()).toHaveLength(1);
      fail = false;
      expect(await sync.sync(provider, preferences)).toMatchObject({
        duplicates: 1,
        imported: 0,
      });
      expect([...values.values()][0]?.cursor).toBe('cursor');
      expect((await repository.emailUpdates())[0]?.state).toBe('pending');
      expect(await repository.removeMailboxData('gmail')).toBe(1);
      expect(await repository.emailUpdates()).toHaveLength(0);
    } finally {
      await db.delete();
    }
  });
  it('retains the previous checkpoint when a provider sync is cancelled', async () => {
    const result = {
      at: new Date().toISOString(),
      imported: 0,
      duplicates: 0,
      unrelated: 0,
    };
    const stored: SyncCheckpoint = { cursor: 'previous', result };
    const put = vi.fn();
    const service = new MailboxSyncService(
      { importMessage: vi.fn(), removeMailboxReference: vi.fn() },
      { get: () => stored, put, clear: vi.fn() },
    );
    const provider: EmailProvider = {
      id: 'gmail',
      status: 'connected',
      accountKey: 'test',
      connect: async () => {},
      disconnect: async () => {},
      fetchRelevantMessages: async (request) => {
        expect(request.cursor).toBe('previous');
        service.cancel();
        request.signal.throwIfAborted();
        return 'new';
      },
    };
    await expect(service.sync(provider, preferences)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(put).not.toHaveBeenCalled();
  });
  it('cancels and supports manual and demo providers', async () => {
    const manual = new ManualEmailProvider([emailFixtures[0]!.message]);
    await manual.connect();
    const controller = new AbortController();
    controller.abort();
    await expect(
      manual.fetchRelevantMessages({
        preferences,
        signal: controller.signal,
        onMessage: vi.fn(),
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    const demo = new DemoEmailProvider();
    await demo.connect();
    const onMessage = vi.fn(async () => {});
    await demo.fetchRelevantMessages({
      preferences,
      signal: signal(),
      onMessage,
    });
    expect(onMessage).toHaveBeenCalledTimes(emailFixtures.length);
  });
});
