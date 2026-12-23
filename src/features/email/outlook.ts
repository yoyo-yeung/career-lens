import {
  PublicClientApplication,
  BrowserCacheLocation,
  type AccountInfo,
  type AuthenticationResult,
} from "@azure/msal-browser";
import { z } from "zod";
import {
  hashText,
  type EmailProvider,
  type EmailWindow,
  type EmailMessage,
  type ConnectionStatus,
} from "../../domain/email";
import {
  ExpiredTokenError,
  getJson,
  parseResponse,
  safeLink,
  textBody,
  waitFor,
} from "./provider-utils";
export const OUTLOOK_SCOPE = "https://graph.microsoft.com/Mail.Read";
const graph = "https://graph.microsoft.com";
const base = graph + "/v1.0/me";
export const outlookRedirectUri = () =>
  new URL(import.meta.env.BASE_URL + "email-redirect.html", location.origin)
    .href;
export type OutlookToken = {
  accessToken: string;
  expiresAt: number;
  accountKey: string;
};
export interface OutlookAuth {
  connect(signal?: AbortSignal): Promise<OutlookToken>;
  refresh(force: boolean, signal?: AbortSignal): Promise<OutlookToken>;
  clear(): Promise<void>;
}
export async function prepareOutlook(clientId: string): Promise<OutlookAuth> {
  const client = new PublicClientApplication({
    auth: {
      clientId,
      authority: "https://login.microsoftonline.com/common",
      redirectUri: outlookRedirectUri(),
    },
    cache: { cacheLocation: BrowserCacheLocation.MemoryStorage },
    system: {
      loggerOptions: { loggerCallback: () => {}, piiLoggingEnabled: false },
    },
  });
  await client.initialize();
  let account: AccountInfo | undefined;
  async function token(result: AuthenticationResult) {
    if (
      !result.account ||
      !result.accessToken ||
      !result.expiresOn ||
      !result.scopes.some(
        (s) =>
          s.toLowerCase() === "mail.read" ||
          s.toLowerCase() === OUTLOOK_SCOPE.toLowerCase(),
      ) ||
      result.scopes.some((s) => /mail\.(readwrite|send)/i.test(s))
    )
      throw new Error("Microsoft read-only mailbox consent was not granted.");
    account = result.account;
    return {
      accessToken: result.accessToken,
      expiresAt: result.expiresOn.getTime() - 5000,
      accountKey: await hashText("outlook:" + account.homeAccountId),
    };
  }
  return {
    async connect(signal) {
      const promise = client.loginPopup({
        scopes: [OUTLOOK_SCOPE],
        prompt: "select_account",
        overrideInteractionInProgress: true,
      });
      try {
        return await token(await waitFor(promise, signal));
      } catch {
        void promise.then(() => client.clearCache()).catch(() => {});
        throw new Error(
          "Microsoft sign-in was cancelled, blocked or not authorised. Check the SPA registration and redirect URI.",
        );
      }
    },
    async refresh(force, signal) {
      if (!account) throw new ExpiredTokenError();
      try {
        return await token(
          await waitFor(
            client.acquireTokenSilent({
              account,
              scopes: [OUTLOOK_SCOPE],
              forceRefresh: force,
            }),
            signal,
            30_000,
          ),
        );
      } catch {
        throw new ExpiredTokenError();
      }
    },
    async clear() {
      account = undefined;
      await client.clearCache();
    },
  };
}
const message = z.object({
  id: z.string().min(1),
  subject: z.string().nullable().optional(),
  from: z
    .object({
      emailAddress: z.object({
        address: z.string().optional(),
        name: z.string().optional(),
      }),
    })
    .nullable()
    .optional(),
  receivedDateTime: z.iso.datetime({ offset: true }),
  body: z.object({
    contentType: z.enum(["text", "html"]),
    content: z.string(),
  }),
  webLink: z.string().optional(),
});
export class OutlookProvider implements EmailProvider {
  readonly kind = "outlook" as const;
  accountKey = "";
  private token?: OutlookToken;
  private state: ConnectionStatus = "disconnected";
  constructor(
    private auth: OutlookAuth,
    private fetcher: typeof fetch = fetch,
  ) {}
  status() {
    return this.state;
  }
  async connect(signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.state = "connecting";
    try {
      const result = await this.auth.connect(signal);
      signal?.throwIfAborted();
      this.token = result;
      this.accountKey = result.accountKey;
      this.state = "connected";
    } catch (e) {
      this.token = undefined;
      this.accountKey = "";
      this.state = "error";
      throw e;
    }
  }
  async disconnect() {
    this.token = undefined;
    this.accountKey = "";
    this.state = "disconnected";
    await this.auth.clear();
  }
  private async get(url: URL, signal: AbortSignal) {
    if (
      url.origin !== graph ||
      url.username ||
      url.password ||
      !url.pathname.toLowerCase().startsWith("/v1.0/me/")
    )
      throw new Error("Invalid Microsoft Graph pagination URL.");
    if (this.state !== "connected" || !this.token)
      throw new ExpiredTokenError();
    async function refresh(self: OutlookProvider, force: boolean) {
      try {
        const token = await self.auth.refresh(force, signal);
        signal.throwIfAborted();
        if (token.accountKey !== self.accountKey) throw new ExpiredTokenError();
        self.token = token;
      } catch (e) {
        if (!signal.aborted) {
          self.token = undefined;
          self.state = "expired";
        }
        throw e;
      }
    }
    if (Date.now() >= this.token.expiresAt) await refresh(this, false);
    const headers = {
      Prefer: 'outlook.body-content-type="text", IdType="ImmutableId"',
    };
    try {
      return await getJson(
        this.fetcher,
        url,
        this.token!.accessToken,
        signal,
        headers,
      );
    } catch (e) {
      if (!(e instanceof ExpiredTokenError)) throw e;
      await refresh(this, true);
      try {
        return await getJson(
          this.fetcher,
          url,
          this.token!.accessToken,
          signal,
          headers,
        );
      } catch (err) {
        if (err instanceof ExpiredTokenError) {
          this.state = "expired";
          this.token = undefined;
        }
        throw err;
      }
    }
  }
  async folders(signal: AbortSignal) {
    let url: URL | undefined = new URL(
      base + "/mailFolders?$select=id,displayName&$top=100",
    );
    const result: { id: string; name: string }[] = [];
    const seen = new Set<string>();
    while (url) {
      if (seen.has(url.href))
        throw new Error("Microsoft Graph repeated a pagination link.");
      seen.add(url.href);
      const page: {
        value: { id: string; displayName: string }[];
        "@odata.nextLink"?: string;
      } = parseResponse(
        z.object({
          value: z.array(z.object({ id: z.string(), displayName: z.string() })),
          "@odata.nextLink": z.string().optional(),
        }),
        await this.get(url, signal),
      );
      result.push(
        ...page.value.map((f) => ({ id: f.id, name: f.displayName })),
      );
      url = page["@odata.nextLink"]
        ? new URL(page["@odata.nextLink"])
        : undefined;
      if (url && !/^\/v1\.0\/me\/mailfolders$/i.test(url.pathname))
        throw new Error("Invalid folder pagination link.");
    }
    return result;
  }
  async *fetchMessages(
    window: EmailWindow,
    signal: AbortSignal,
  ): AsyncIterable<EmailMessage[]> {
    const path = window.folder
      ? "/mailFolders/" + encodeURIComponent(window.folder) + "/messages"
      : "/messages";
    let url: URL | undefined = new URL(base + path);
    url.searchParams.set(
      "$select",
      "id,subject,from,receivedDateTime,body,webLink",
    );
    url.searchParams.set("$top", "25");
    const filter =
      "receivedDateTime ge " +
      window.since +
      " and receivedDateTime le " +
      window.until +
      (window.search
        ? " and contains(subject,'" + window.search.replace(/'/g, "''") + "')"
        : "");
    url.searchParams.set("$filter", filter);
    const seen = new Set<string>();
    while (url) {
      signal.throwIfAborted();
      if (seen.has(url.href))
        throw new Error("Microsoft Graph repeated a pagination link.");
      seen.add(url.href);
      const page: {
        value: z.infer<typeof message>[];
        "@odata.nextLink"?: string;
      } = parseResponse(
        z.object({
          value: z.array(message),
          "@odata.nextLink": z.string().optional(),
        }),
        await this.get(url, signal),
      );
      yield page.value.flatMap((m) => {
        const receivedAt = new Date(m.receivedDateTime).toISOString();
        if (receivedAt < window.since || receivedAt > window.until) return [];
        return [
          {
            provider: this.kind,
            accountKey: this.accountKey,
            id: m.id,
            subject: m.subject ?? "",
            sender: m.from?.emailAddress?.address ?? "",
            body: textBody(m.body.content, m.body.contentType === "html"),
            receivedAt,
            link: safeLink(m.webLink),
          },
        ];
      });
      url = page["@odata.nextLink"]
        ? new URL(page["@odata.nextLink"])
        : undefined;
      if (
        url &&
        !/^\/v1\.0\/me\/(?:mailfolders(?:\/[^/]+|\([^/]+\))\/)?messages$/i.test(
          url.pathname,
        )
      )
        throw new Error("Invalid message pagination link.");
    }
  }
}
