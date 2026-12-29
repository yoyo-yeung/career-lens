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

const graph = 'https://graph.microsoft.com/v1.0/';
const scopes = ['Mail.Read'];
export function outlookRedirectUri() {
  return new URL('auth-redirect.html', document.baseURI).href;
}
export interface OutlookSession {
  accountId: string;
  token(): Promise<string>;
  clear(): Promise<void>;
}
async function connectMicrosoft(clientId: string): Promise<OutlookSession> {
  const { PublicClientApplication } = await import('@azure/msal-browser');
  const app = new PublicClientApplication({
    auth: {
      clientId,
      authority: 'https://login.microsoftonline.com/common',
      redirectUri: outlookRedirectUri(),
    },
    cache: { cacheLocation: 'memoryStorage' },
  });
  await app.initialize();
  const result = await app.loginPopup({ scopes, prompt: 'select_account' });
  if (
    !result.account ||
    !result.scopes.some((scope) =>
      ['mail.read', 'https://graph.microsoft.com/mail.read'].includes(
        scope.toLowerCase(),
      ),
    )
  ) {
    await app.clearCache();
    throw new Error('Read-only permission was not granted.');
  }
  const account = result.account;
  return {
    accountId: account.homeAccountId,
    token: async () =>
      (await app.acquireTokenSilent({ scopes, account })).accessToken,
    clear: async () => {
      await app.clearCache({ account });
    },
  };
}
const sender = z
  .object({
    emailAddress: z.object({
      address: z.string().optional(),
      name: z.string().optional(),
    }),
  })
  .nullish();
const metadata = z.object({
  id: z.string(),
  internetMessageId: z.string().nullish(),
  conversationId: z.string().nullish(),
  subject: z.string().nullish(),
  from: sender,
  receivedDateTime: z.string().optional(),
  bodyPreview: z.string().nullish(),
  webLink: z.string().nullish(),
  '@removed': z.unknown().optional(),
});
const detail = metadata.extend({
  body: z.object({ contentType: z.string(), content: z.string() }).nullish(),
});
const delta = z.object({
  value: z.array(metadata),
  '@odata.nextLink': z.string().optional(),
  '@odata.deltaLink': z.string().optional(),
});
function deltaUrl(value: string) {
  const url = new URL(value);
  if (
    url.origin !== 'https://graph.microsoft.com' ||
    url.username ||
    url.password ||
    url.hash ||
    !/^\/v1\.0\/me\/mailFolders(?:\/|\().+\/messages\/delta$/i.test(
      url.pathname,
    )
  )
    throw new Error('Invalid Outlook sync cursor.');
  return url.href;
}
export class OutlookProvider implements EmailProvider {
  readonly id = 'outlook' as const;
  status: ConnectionStatus = 'disconnected';
  private session: OutlookSession | undefined;
  accountKey: string | undefined;
  constructor(
    private authenticate = connectMicrosoft,
    private fetcher = fetch,
  ) {}
  async connect(clientId = '') {
    if (!clientId.trim())
      throw new Error('Enter your Microsoft application client ID.');
    this.status = 'connecting';
    try {
      this.session = await this.authenticate(clientId.trim());
      this.accountKey = await accountHash('outlook', this.session.accountId);
      this.status = 'connected';
    } catch {
      this.session = undefined;
      this.accountKey = undefined;
      this.status = 'error';
      throw new Error(
        'Unable to connect Outlook. Check the application ID, SPA redirect URI, account type and consent.',
      );
    }
  }
  async disconnect() {
    const session = this.session;
    this.session = undefined;
    this.accountKey = undefined;
    this.status = 'disconnected';
    await session?.clear();
  }
  async fetchRelevantMessages({
    preferences,
    cursor,
    signal,
    onMessage,
    onRemoved,
  }: SyncRequest) {
    const session = this.session;
    if (!session || !this.accountKey || this.status !== 'connected')
      throw new ProviderError('Reauthorise Outlook before syncing.', 401);
    let token: string;
    try {
      token = await session.token();
    } catch {
      this.status = 'reauthorisation-required';
      throw new ProviderError(
        'Outlook authorisation expired. Reauthorise and try again.',
        401,
      );
    }
    const get = async (url: string) => {
      try {
        return await requestJson(
          url,
          token,
          signal,
          { Prefer: 'outlook.body-content-type="text"' },
          this.fetcher,
        );
      } catch (error) {
        if (error instanceof ProviderError && error.statusCode === 401)
          this.status = 'reauthorisation-required';
        throw error;
      }
    };
    const cutoff = since(preferences.days);
    const fields =
      'id,internetMessageId,conversationId,subject,from,receivedDateTime,bodyPreview,webLink';
    const initial =
      graph +
      'me/mailFolders/' +
      encodeURIComponent(preferences.outlookFolder) +
      '/messages/delta?' +
      new URLSearchParams({
        $select: fields,
        $filter: 'receivedDateTime ge ' + cutoff,
        $top: '100',
      });
    let url = cursor ? deltaUrl(cursor) : initial;
    const keywords = preferences.outlookKeywords
      .split(',')
      .map((word) => word.trim().toLowerCase())
      .filter(Boolean);
    let reset = false;
    const pages = new Set<string>();
    while (true) {
      if (pages.has(url))
        throw new Error('Outlook returned a repeated delta page.');
      pages.add(url);
      checkCancelled(signal);
      let page: z.infer<typeof delta>;
      try {
        page = delta.parse(await get(url));
      } catch (error) {
        if (
          cursor &&
          !reset &&
          error instanceof ProviderError &&
          [404, 410].includes(error.statusCode ?? 0)
        ) {
          reset = true;
          pages.clear();
          url = initial;
          continue;
        }
        throw error;
      }
      for (const message of page.value) {
        checkCancelled(signal);
        if (message['@removed']) {
          await onRemoved?.(
            await mailboxReferenceKey('outlook', this.accountKey, message.id),
          );
          continue;
        }
        if (
          !message.receivedDateTime ||
          Date.parse(message.receivedDateTime) < Date.parse(cutoff)
        )
          continue;
        if (
          keywords.length &&
          !keywords.some((word) =>
            ((message.subject ?? '') + ' ' + (message.bodyPreview ?? ''))
              .toLowerCase()
              .includes(word),
          )
        )
          continue;
        let full: z.infer<typeof detail>;
        try {
          full = detail.parse(
            await get(
              graph +
                'me/messages/' +
                encodeURIComponent(message.id) +
                '?' +
                new URLSearchParams({ $select: fields + ',body' }),
            ),
          );
        } catch (error) {
          if (error instanceof ProviderError && error.statusCode === 404)
            continue;
          throw error;
        }
        const content = (
          full.body?.contentType.toLowerCase() === 'html'
            ? emailHtmlText(full.body.content)
            : (full.body?.content ?? full.bodyPreview ?? '')
        ).slice(0, 100000);
        const subject = full.subject?.slice(0, 1000) ?? '';
        if (!subject && !content.trim()) continue;
        const address = full.from?.emailAddress;
        const originalMessageUrl = safeOutlookLink(full.webLink);
        await onMessage(
          emailMessageSchema.parse({
            source: 'outlook',
            mailboxProvider: 'outlook',
            mailboxReferenceKey: await mailboxReferenceKey(
              'outlook',
              this.accountKey,
              full.id,
            ),
            providerMessageId:
              full.internetMessageId ||
              'outlook:' + this.accountKey + ':' + full.id,
            threadId: full.conversationId
              ? 'outlook:' + this.accountKey + ':' + full.conversationId
              : undefined,
            sender: address?.address?.slice(0, 500),
            subject,
            content,
            receivedAt: new Date(
              full.receivedDateTime ?? message.receivedDateTime,
            ).toISOString(),
            originalMessageUrl,
          }),
        );
      }
      if (page['@odata.nextLink']) url = deltaUrl(page['@odata.nextLink']);
      else if (page['@odata.deltaLink'])
        return deltaUrl(page['@odata.deltaLink']);
      else throw new Error('Outlook did not return a sync checkpoint.');
    }
  }
}
function safeOutlookLink(value?: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      ![
        'outlook.office.com',
        'outlook.office365.com',
        'outlook.live.com',
      ].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      return undefined;
    for (const key of [...url.searchParams.keys()])
      if (
        !['itemid', 'exvsurl', 'viewmodel', 'ispopout'].includes(
          key.toLowerCase(),
        )
      )
        url.searchParams.delete(key);
    url.hash = '';
    return /^\/(?:mail|owa)(?:\/|$)/i.test(url.pathname) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
