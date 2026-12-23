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
  textBody,
  waitFor,
} from "./provider-utils";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const base = "https://gmail.googleapis.com/gmail/v1/users/me";
type TokenResponse = {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
};
export type GoogleOAuth = {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (response: TokenResponse) => void;
    error_callback: () => void;
  }): { requestAccessToken(config: { prompt: string }): void };
  revoke(
    token: string,
    callback: (response: { successful?: boolean }) => void,
  ): void;
};
const getOAuth = () =>
  (window as unknown as { google?: { accounts: { oauth2: GoogleOAuth } } })
    .google?.accounts.oauth2;
export async function prepareGoogle(): Promise<GoogleOAuth> {
  const ready = getOAuth();
  if (ready) return ready;
  await waitFor(
    new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error("Unable to load Google Identity Services."));
      };
      document.head.append(script);
    }),
    undefined,
    30_000,
  );
  const oauth = getOAuth();
  if (!oauth) throw new Error("Google Identity Services unavailable.");
  return oauth;
}
const listing = z.object({
  messages: z.array(z.object({ id: z.string().min(1) })).optional(),
  nextPageToken: z.string().min(1).optional(),
  resultSizeEstimate: z.number().optional(),
});
type Part = {
  mimeType?: string;
  filename?: string;
  body?: { data?: string };
  headers?: { name: string; value: string }[];
  parts?: Part[];
};
const part: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    body: z.object({ data: z.string().optional() }).optional(),
    headers: z
      .array(z.object({ name: z.string(), value: z.string() }))
      .optional(),
    parts: z.array(part).optional(),
  }),
);
const details = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  internalDate: z.string().regex(/^\d+$/),
  snippet: z.string().optional(),
  payload: part,
});
function decode(data: string) {
  return new TextDecoder().decode(
    Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    ),
  );
}
function body(p: Part): string {
  if (p.filename) return "";
  if (p.parts) {
    const plain = p.parts.filter(
      (x) => x.mimeType === "text/plain" && !x.filename,
    );
    return (
      p.mimeType === "multipart/alternative" && plain.length ? plain : p.parts
    )
      .filter((x) => x.mimeType !== "message/rfc822")
      .map(body)
      .filter(Boolean)
      .join("\n");
  }
  if (!p.body?.data || !["text/plain", "text/html"].includes(p.mimeType ?? ""))
    return "";
  return textBody(decode(p.body.data), p.mimeType === "text/html");
}
const mask =
  "mimeType,filename,headers(name,value),body(data),parts(mimeType,filename,body(data),parts(mimeType,filename,body(data),parts(mimeType,filename,body(data))))";
export class GmailProvider implements EmailProvider {
  readonly kind = "gmail" as const;
  accountKey = "";
  private token = "";
  private expires = 0;
  private state: ConnectionStatus = "disconnected";
  constructor(
    private clientId: string,
    private oauth: GoogleOAuth,
    private fetcher: typeof fetch = fetch,
  ) {}
  status(): ConnectionStatus {
    return this.state === "connected" && Date.now() >= this.expires
      ? "expired"
      : this.state;
  }
  private async get(url: URL, signal?: AbortSignal) {
    if (this.status() !== "connected") throw new ExpiredTokenError();
    try {
      return await getJson(this.fetcher, url, this.token, signal);
    } catch (e) {
      if (e instanceof ExpiredTokenError) {
        this.state = "expired";
        this.token = "";
      }
      throw e;
    }
  }
  async connect(signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.state = "connecting";
    this.token = "";
    this.accountKey = "";
    try {
      const response = await waitFor(
        new Promise<TokenResponse>((resolve, reject) => {
          const client = this.oauth.initTokenClient({
            client_id: this.clientId,
            scope: GMAIL_SCOPE,
            include_granted_scopes: false,
            callback: resolve,
            error_callback: () =>
              reject(new Error("Google sign-in was cancelled or blocked.")),
          });
          client.requestAccessToken({ prompt: "select_account" });
        }),
        signal,
      );
      signal?.throwIfAborted();
      if (
        response.error ||
        !response.access_token ||
        !response.scope?.trim().split(/\s+/).includes(GMAIL_SCOPE) ||
        response.scope
          .trim()
          .split(/\s+/)
          .some((s) => s !== GMAIL_SCOPE)
      )
        throw new Error(
          "Google read-only consent was not granted. Verify the OAuth client configuration.",
        );
      const expires = Number(response.expires_in);
      if (!Number.isFinite(expires) || expires <= 0)
        throw new Error("Invalid Google token lifetime.");
      this.token = response.access_token;
      this.expires = Date.now() + expires * 1000 - 5000;
      this.state = "connected";
      const profile = parseResponse(
        z.object({ emailAddress: z.string().email() }),
        await this.get(new URL(base + "/profile?fields=emailAddress"), signal),
      );
      this.accountKey = await hashText(
        "gmail:" + profile.emailAddress.toLowerCase(),
      );
    } catch (e) {
      this.token = "";
      this.state = "error";
      throw e;
    }
  }
  async disconnect(revoke = true) {
    const token = this.token;
    this.token = "";
    this.expires = 0;
    this.accountKey = "";
    this.state = "disconnected";
    if (revoke && token) {
      const response = await waitFor(
        new Promise<{ successful?: boolean }>((resolve) =>
          this.oauth.revoke(token, resolve),
        ),
        undefined,
        15_000,
      );
      if (response.successful !== true)
        throw new Error(
          "Local connection removed. Google revocation could not be confirmed; remove access in your Google account.",
        );
    }
  }
  async folders(signal: AbortSignal) {
    const result = parseResponse(
      z.object({
        labels: z
          .array(z.object({ id: z.string(), name: z.string() }))
          .optional(),
      }),
      await this.get(new URL(base + "/labels?fields=labels(id,name)"), signal),
    );
    return result.labels ?? [];
  }
  async *fetchMessages(
    window: EmailWindow,
    signal: AbortSignal,
  ): AsyncIterable<EmailMessage[]> {
    let pageToken: string | undefined;
    const tokens = new Set<string>();
    const seen = new Set<string>();
    do {
      signal.throwIfAborted();
      const url = new URL(base + "/messages");
      url.searchParams.set("maxResults", "50");
      url.searchParams.set("includeSpamTrash", "false");
      url.searchParams.set(
        "q",
        "after:" +
          Math.floor(Date.parse(window.since) / 1000) +
          " before:" +
          Math.ceil(Date.parse(window.until) / 1000) +
          " " +
          (window.search ? "(" + window.search + ")" : ""),
      );
      if (window.folder) url.searchParams.set("labelIds", window.folder);
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const page = parseResponse(listing, await this.get(url, signal));
      if (!page.messages && page.resultSizeEstimate !== 0)
        throw new Error("Gmail returned an incomplete message list.");
      const messages: EmailMessage[] = [];
      for (const item of page.messages ?? []) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        signal.throwIfAborted();
        const detailUrl = new URL(
          base + "/messages/" + encodeURIComponent(item.id),
        );
        detailUrl.searchParams.set("format", "full");
        detailUrl.searchParams.set(
          "fields",
          "id,threadId,internalDate,snippet,payload(" + mask + ")",
        );
        const detail = parseResponse(
          details,
          await this.get(detailUrl, signal),
        );
        if (detail.id !== item.id)
          throw new Error("Gmail message ID mismatch.");
        const date = new Date(Number(detail.internalDate));
        if (!Number.isFinite(date.getTime()))
          throw new Error("Invalid Gmail message date.");
        const receivedAt = date.toISOString();
        if (receivedAt < window.since || receivedAt > window.until) continue;
        const header = (name: string) =>
          detail.payload.headers?.find((h) => h.name.toLowerCase() === name)
            ?.value ?? "";
        messages.push({
          provider: this.kind,
          accountKey: this.accountKey,
          id: detail.id,
          subject: header("subject"),
          sender: header("from"),
          body: (body(detail.payload) || detail.snippet || "").slice(0, 60_000),
          receivedAt,
          link:
            "https://mail.google.com/mail/u/0/#all/" +
            encodeURIComponent(detail.threadId),
        });
      }
      yield messages;
      pageToken = page.nextPageToken;
      if (pageToken && tokens.has(pageToken))
        throw new Error("Gmail returned a repeated pagination token.");
      if (pageToken) tokens.add(pageToken);
    } while (pageToken);
  }
}
