// @vitest-environment jsdom
import { test, expect, vi } from "vitest";
import {
  classifyEmail,
  matchApplications,
  suggest,
  approveSuggestion,
  type EmailMessage,
  type EmailWindow,
  type EmailProvider,
} from "../../domain/email";
import { jobApplicationSchema, type Snapshot } from "../../domain/application";
import { GmailProvider, GMAIL_SCOPE, type GoogleOAuth } from "./gmail";
import { OutlookProvider, type OutlookAuth } from "./outlook";
import { EmailSyncEngine } from "./sync";
import { ExpiredTokenError, RateLimitError, textBody } from "./provider-utils";
import { ManualEmailProvider, DemoEmailProvider } from "./manual";
import { demoJobs } from "../../data/demo";
import { exportBackup } from "../portability/backup";
const now = "2026-12-23T12:00:00.000Z";
const job = jobApplicationSchema.parse({
  id: "job",
  company: "Example Labs",
  role: "Engineer",
  reference: "EX-123",
  status: "Applied",
  createdAt: now,
  updatedAt: now,
});
const snapshot: Snapshot = { jobs: [job], activities: [] };
const msg: EmailMessage = {
  provider: "gmail",
  accountKey: "hash",
  id: "m1",
  subject: "Interview invitation for Engineer at Example Labs",
  sender: "jobs@example.invalid",
  body: "We invite you to an interview. Reference EX-123",
  receivedAt: now,
};
const window = {
  since: "2026-12-01T00:00:00.000Z",
  until: now,
  folder: "INBOX",
  search: "interview",
};
const json = (
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
const gmailOAuth = (): GoogleOAuth => ({
  initTokenClient: vi.fn((config) => ({
    requestAccessToken: () =>
      config.callback({
        access_token: "test-token",
        expires_in: 3600,
        scope: GMAIL_SCOPE,
      }),
  })),
  revoke: vi.fn((_token, done) => done({ successful: true })),
});
const detail = (id: string) => ({
  id,
  threadId: "t-" + id,
  internalDate: String(Date.parse(now)),
  payload: {
    mimeType: "text/plain",
    headers: [
      { name: "Subject", value: msg.subject },
      { name: "From", value: msg.sender },
    ],
    body: { data: "V2UgaW52aXRlIHlvdSB0byBhbiBpbnRlcnZpZXcu" },
  },
});
const collect = async (
  p: EmailProvider,
  signal = new AbortController().signal,
) => {
  const result: EmailMessage[] = [];
  for await (const page of p.fetchMessages(window, signal))
    result.push(...page);
  return result;
};
test("classification, unique and ambiguous matches, approval stores only derived reference and deduplicates", () => {
  expect(classifyEmail(msg)?.status).toBe("Interview");
  expect(
    classifyEmail({
      ...msg,
      subject: "Hello",
      body: "Unfortunately we need to reschedule.",
    }),
  ).toBeUndefined();
  expect(matchApplications(msg, [job])).toEqual([job]);
  expect(matchApplications(msg, [job, { ...job, id: "other" }])).toHaveLength(
    2,
  );
  const candidate = suggest(msg, snapshot)!;
  expect(candidate.message.body).toBe("");
  const changes = approveSuggestion(snapshot, candidate, job);
  expect(changes.save?.[0]?.status).toBe("Interview");
  expect(changes.append?.[0]).toMatchObject({
    previousStatus: "Applied",
    newStatus: "Interview",
    source: "email",
  });
  expect(changes.portable?.emailMatches[0]).toMatchObject({
    provider: "gmail",
    messageId: "m1",
    accountKey: "hash",
  });
  const restored = {
    jobs: changes.save!,
    activities: changes.append!,
    portable: changes.portable,
  };
  expect(suggest(msg, restored)).toBeUndefined();
  expect(() => approveSuggestion(restored, candidate, job)).toThrow(
    /already applied/,
  );
  expect(exportBackup(restored)).not.toContain(msg.subject);
  expect(exportBackup(restored)).not.toContain(msg.sender);
});
test("Gmail uses read-only scope, pagination, query filters and decoder; revokes on disconnect", async () => {
  const oauth = gmailOAuth();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json({ emailAddress: "test@example.invalid" }))
    .mockResolvedValueOnce(
      json({ messages: [{ id: "1" }], nextPageToken: "p2" }),
    )
    .mockResolvedValueOnce(json(detail("1")))
    .mockResolvedValueOnce(json({ messages: [{ id: "1" }, { id: "2" }] }))
    .mockResolvedValueOnce(json(detail("2")));
  const provider = new GmailProvider("public-test", oauth, fetcher);
  await provider.connect();
  expect(oauth.initTokenClient).toHaveBeenCalledWith(
    expect.objectContaining({
      scope: GMAIL_SCOPE,
      include_granted_scopes: false,
    }),
  );
  const messages = await collect(provider);
  expect(messages.map((m) => m.id)).toEqual(["1", "2"]);
  expect(messages[0]?.body).toContain("invite you");
  expect(fetcher.mock.calls[1]?.[0]).toContain("labelIds=INBOX");
  expect(fetcher.mock.calls[3]?.[0]).toContain("pageToken=p2");
  for (const call of fetcher.mock.calls) expect(call[1]?.method).toBe("GET");
  await provider.disconnect();
  expect(oauth.revoke).toHaveBeenCalled();
  expect(provider.status()).toBe("disconnected");
});
test("Gmail denied consent, expired token, partial response, rate limit and cancelled request", async () => {
  const denied: GoogleOAuth = {
    ...gmailOAuth(),
    initTokenClient: (config) => ({
      requestAccessToken: () => config.callback({ error: "access_denied" }),
    }),
  };
  await expect(new GmailProvider("public", denied).connect()).rejects.toThrow(
    /consent/,
  );
  for (const [response, error] of [
    [json({}, 401), ExpiredTokenError],
    [json({}), Error],
    [
      json({ error: { errors: [{ reason: "userRateLimitExceeded" }] } }, 403),
      RateLimitError,
    ],
  ] as const) {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ emailAddress: "test@example.invalid" }))
      .mockResolvedValueOnce(response);
    const p = new GmailProvider("public", gmailOAuth(), fetcher);
    await p.connect();
    await expect(collect(p)).rejects.toBeInstanceOf(error);
  }
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json({ emailAddress: "test@example.invalid" }));
  const p = new GmailProvider("public", gmailOAuth(), fetcher);
  await p.connect();
  await expect(collect(p, AbortSignal.abort())).rejects.toBeDefined();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
const auth = (): OutlookAuth => ({
  connect: vi.fn(async () => ({
    accessToken: "test-token",
    expiresAt: Date.now() + 60000,
    accountKey: "hash",
  })),
  refresh: vi.fn(async () => ({
    accessToken: "refreshed-token",
    expiresAt: Date.now() + 60000,
    accountKey: "hash",
  })),
  clear: vi.fn(async () => {}),
});
const graphMessage = (id: string) => ({
  id,
  subject: msg.subject,
  from: { emailAddress: { address: msg.sender } },
  receivedDateTime: now,
  body: {
    contentType: "html",
    content:
      '<p>Interview invitation</p><img src="https://tracker.invalid/a"><script>window.evil=true</script>',
  },
  webLink: "https://outlook.office.com/mail/deeplink/read/" + id,
});
test("Outlook follows trusted nextLink, refreshes after 401, sanitises HTML and clears cache", async () => {
  const access = auth();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json({}, 401))
    .mockResolvedValueOnce(
      json({
        value: [graphMessage("a")],
        "@odata.nextLink":
          "https://graph.microsoft.com/v1.0/me/mailFolders/INBOX/messages?$skip=25",
      }),
    )
    .mockResolvedValueOnce(json({ value: [graphMessage("b")] }));
  const p = new OutlookProvider(access, fetcher);
  await p.connect();
  const messages = await collect(p);
  expect(messages.map((m) => m.id)).toEqual(["a", "b"]);
  expect(messages[0]?.body).not.toMatch(/tracker|evil/);
  expect(access.refresh).toHaveBeenCalledWith(true, expect.anything());
  expect(fetcher.mock.calls[0]?.[0]).toContain("receivedDateTime");
  expect(fetcher.mock.calls[1]?.[1]?.headers).toMatchObject({
    Authorization: "Bearer refreshed-token",
  });
  await p.disconnect();
  expect(access.clear).toHaveBeenCalled();
});
test("Outlook rejects untrusted nextLink, missing body and failed silent refresh", async () => {
  const f = vi.fn<typeof fetch>().mockResolvedValueOnce(
    json({
      value: [graphMessage("a")],
      "@odata.nextLink": "https://evil.invalid/v1.0/me/messages",
    }),
  );
  const p = new OutlookProvider(auth(), f);
  await p.connect();
  await expect(collect(p)).rejects.toThrow(/pagination/);
  expect(f).toHaveBeenCalledTimes(1);
  const partial = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      json({ value: [{ ...graphMessage("a"), body: undefined }] }),
    );
  const second = new OutlookProvider(auth(), partial);
  await second.connect();
  await expect(collect(second)).rejects.toThrow(/incomplete/);
  const access = auth();
  vi.mocked(access.refresh).mockRejectedValue(
    new Error("interaction required"),
  );
  const third = new OutlookProvider(
    access,
    vi.fn<typeof fetch>().mockResolvedValueOnce(json({}, 401)),
  );
  await third.connect();
  await expect(collect(third)).rejects.toThrow();
  expect(third.status()).toBe("expired");
});
test("sync cursor advances only on success, deduplicates pages, handles partial failure and rate limits", async () => {
  let fail = true;
  const fetchMessages = vi.fn(async function* (
    range: EmailWindow,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    expect(range.since <= range.until).toBe(true);
    yield [msg, msg];
    if (fail) throw new Error("partial failure");
  });
  const p: EmailProvider = {
    kind: "gmail",
    accountKey: "hash",
    status: () => "connected",
    connect: async () => {},
    disconnect: async () => {},
    folders: async () => [],
    fetchMessages,
  };
  const engine = new EmailSyncEngine();
  const accept = vi.fn();
  const filter = { days: 30, folder: "INBOX", search: "" };
  const signal = new AbortController().signal;
  await expect(
    engine.sync(p, snapshot, filter, accept, signal, new Date(now)),
  ).rejects.toThrow(/partial/);
  expect(accept).toHaveBeenCalledTimes(1);
  fail = false;
  await engine.sync(p, snapshot, filter, accept, signal, new Date(now));
  expect(accept).toHaveBeenCalledTimes(1);
  await engine.sync(
    p,
    snapshot,
    filter,
    accept,
    signal,
    new Date(Date.parse(now) + 300000),
  );
  expect(fetchMessages.mock.calls[2]?.[0]).toMatchObject({
    since: "2026-12-23T11:58:00.000Z",
  });
});
test("manual and demo providers work without external APIs and HTML is inert", async () => {
  const p = new ManualEmailProvider();
  await p.connect();
  await p.add({
    sender: "test@example.invalid",
    subject: msg.subject,
    body: '<p>Interview invitation</p><img src="https://tracker.invalid/x"><script>window.evil=true</script>',
  });
  expect((await collect(p))[0]?.body).toBe("Interview invitation\n");
  const demo = new DemoEmailProvider();
  await demo.connect();
  const messages = await collect(demo);
  expect(messages).toHaveLength(6);
  expect(messages.map((message) => classifyEmail(message)?.status)).toEqual([
    "Interview",
    "Under review",
    "Acknowledged",
    "Assessment",
    "Rejected",
    "Interview",
  ]);
  expect(matchApplications(messages[5]!, demoJobs).length).toBeGreaterThan(1);
  for (const message of messages.slice(0, 5)) {
    expect(matchApplications(message, demoJobs).length).toBeGreaterThan(0);
  }
  expect(
    textBody("<script>window.evil=true</script><p>Text</p>", true),
  ).not.toContain("evil");
});

test("sync backs off after rate limit and cannot advance cursor during cancelled or partial work", async () => {
  const provider: EmailProvider = {
    kind: "gmail",
    accountKey: "hash",
    status: () => "connected",
    connect: async () => {},
    disconnect: async () => {},
    folders: async () => [],
    fetchMessages: vi.fn(async function* () {
      yield [msg];
      throw new RateLimitError(Date.now() + 60000);
    }),
  };
  const engine = new EmailSyncEngine();
  const filter = { days: 30, folder: "INBOX", search: "" };
  const accept = vi.fn();
  await expect(
    engine.sync(
      provider,
      snapshot,
      filter,
      accept,
      new AbortController().signal,
    ),
  ).rejects.toBeInstanceOf(RateLimitError);
  await expect(
    engine.sync(
      provider,
      snapshot,
      filter,
      accept,
      new AbortController().signal,
    ),
  ).rejects.toBeInstanceOf(RateLimitError);
  expect(provider.fetchMessages).toHaveBeenCalledTimes(1);
  expect(accept).toHaveBeenCalledTimes(1);
  engine.clear();
  const abort = new AbortController();
  abort.abort();
  await expect(
    engine.sync(provider, snapshot, filter, accept, abort.signal),
  ).rejects.toBeDefined();
  expect(accept).toHaveBeenCalledTimes(1);
});

test("classification uses current message body, ignores negated phrases and quoted replies", () => {
  expect(
    classifyEmail({
      ...msg,
      subject: "Re: Interview invitation",
      body: "We regret to inform you that the interview is cancelled.",
    }),
  ).toBeUndefined();
  expect(
    classifyEmail({
      ...msg,
      subject: "Update",
      body: "We cannot offer you the role.",
    }),
  ).toBeUndefined();
  expect(
    classifyEmail({
      ...msg,
      subject: "Re: Job offer",
      body: "Your application was unsuccessful.",
    })?.status,
  ).toBe("Rejected");
  expect(
    classifyEmail({
      ...msg,
      subject: "Hello",
      body: "We will contact you soon.\nOn Monday someone wrote:\nInterview invitation",
    }),
  ).toBeUndefined();
});

test("references reused across employers are narrowed by explicit company evidence", () => {
  const other = { ...job, id: "another", company: "Other Labs" };
  expect(matchApplications(msg, [job, other])).toEqual([job]);
  expect(
    matchApplications(
      { ...msg, subject: "Interview invitation", body: "Reference EX-123" },
      [job, other],
    ),
  ).toEqual([job, other]);
});

test("older and regressive email updates require explicit override, including closed applications", () => {
  const currentJob = {
    ...job,
    status: "Offer" as const,
    updatedAt: "2026-12-24T12:00:00.000Z",
  };
  const candidate = suggest(msg, { jobs: [currentJob], activities: [] })!;
  const current: Snapshot = { jobs: [currentJob], activities: [] };
  expect(() => approveSuggestion(current, candidate, currentJob)).toThrow(
    /earlier or closed/,
  );
  expect(
    approveSuggestion(current, candidate, currentJob, true).save?.[0]?.status,
  ).toBe("Interview");
  const rejected = {
    ...candidate,
    classification: { status: "Rejected" as const, evidence: "not selected" },
  };
  const withHistory: Snapshot = {
    ...current,
    activities: [
      {
        id: "offer",
        applicationId: job.id,
        type: "status",
        previousStatus: "Interview",
        newStatus: "Offer",
        description: "Offer",
        source: "manual",
        timestamp: currentJob.updatedAt,
      },
    ],
  };
  expect(() => approveSuggestion(withHistory, rejected, currentJob)).toThrow(
    /predates/,
  );
  const closed = { ...currentJob, status: "Accepted" as const };
  expect(() =>
    approveSuggestion({ jobs: [closed], activities: [] }, rejected, closed),
  ).toThrow(/closed/);
});

test("manual email keeps an unknown received date absent", async () => {
  const provider = new ManualEmailProvider();
  await provider.connect();
  await provider.add({
    sender: "",
    subject: "Interview invitation",
    body: "Test",
  });
  const messages = await collect(provider);
  expect(messages[0]?.receivedAt).toBeUndefined();
});
