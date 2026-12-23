import { z } from "zod";
import type { JobApplication, Status, Snapshot, Changes } from "./application";
import {
  jobApplicationSchema,
  statuses,
  terminalStatuses,
} from "./application";
import { activity } from "./service";
export const emailKinds = ["gmail", "outlook", "manual", "demo"] as const;
export type EmailKind = (typeof emailKinds)[number];
export const emailMessageSchema = z.object({
  provider: z.enum(emailKinds),
  accountKey: z.string().min(1),
  id: z.string().min(1),
  subject: z.string(),
  sender: z.string(),
  body: z.string(),
  receivedAt: z.iso.datetime().optional(),
  link: z.url({ protocol: /^https$/ }).optional(),
});
export type EmailMessage = z.infer<typeof emailMessageSchema>;
export type ConnectionStatus =
  "disconnected" | "connecting" | "connected" | "expired" | "error";
export type EmailFilter = { days: number; folder: string; search: string };
export type EmailWindow = {
  since: string;
  until: string;
  folder: string;
  search: string;
};
export type EmailFolder = { id: string; name: string };
export interface EmailProvider {
  readonly kind: EmailKind;
  readonly accountKey: string;
  status(): ConnectionStatus;
  connect(signal?: AbortSignal): Promise<void>;
  disconnect(revoke?: boolean): Promise<void>;
  fetchMessages(
    window: EmailWindow,
    signal: AbortSignal,
  ): AsyncIterable<EmailMessage[]>;
  folders(signal: AbortSignal): Promise<EmailFolder[]>;
}
export async function hashText(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
const normalize = (v: string) =>
  v
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const contains = (hay: string, needle: string) =>
  needle.length >= 2 && (" " + hay + " ").includes(" " + needle + " ");
export type Classification = { status: Status; evidence: string };
const rules: { status: Status; pattern: RegExp }[] = [
  {
    status: "Rejected",
    pattern:
      /\b(?:not (?:been )?selected|not moving forward with (?:your application|you)|not proceed with (?:your application|you)|application (?:was |is )?unsuccessful|proceed(?:ing)? with other candidates|unable to offer you (?:a |the )?(?:role|position|job))\b/i,
  },
  {
    status: "Offer",
    pattern:
      /\b(?:offer of employment|job offer|pleased to offer|offer you (?:the|a) (?:role|position|job))\b/i,
  },
  {
    status: "Interview",
    pattern:
      /\b(?:invite you (?:to|for) (?:an? |the )?interview|interview invitation|schedule (?:an? |your )?interview|interview confirmation|interview availability)\b/i,
  },
  {
    status: "Assessment",
    pattern:
      /\b(?:complete (?:an? |the |your )?(?:assessment|coding challenge|technical test)|assessment invitation|take.home (?:test|assignment))\b/i,
  },
  {
    status: "Under review",
    pattern:
      /\b(?:application (?:is |currently )?(?:under review|being reviewed)|reviewing your application)\b/i,
  },
  {
    status: "Acknowledged",
    pattern:
      /\b(?:thank you for (?:your application|applying)|application (?:has been |was )?received|received your application|application confirmation)\b/i,
  },
  {
    status: "Recruiter contacted",
    pattern:
      /\b(?:recruiter (?:reaching out|contacted)|discuss (?:your application|the role|the opportunity)|reaching out about (?:your application|the role))\b/i,
  },
];
function latestBody(body: string) {
  return (
    body.split(/\n(?:On .+wrote:|[- ]*Original Message[- ]*|From:|>)/i)[0] ?? ""
  );
}
export function classifyEmail(
  message: EmailMessage,
): Classification | undefined {
  // Ignore common quoted reply history, and only propose a status on explicit wording.
  const body = latestBody(message.body);
  const classify = (text: string) => {
    for (const rule of rules) {
      const found = rule.pattern.exec(text);
      if (!found) continue;
      const before = text.slice(Math.max(0, found.index - 60), found.index);
      // A positive phrase inside an explicit negation is insufficient evidence.
      if (
        /\b(?:not|never|no longer|unable to|cannot|can't|won't|will not)\s+(?:[\w'-]+\s+){0,4}$/i.test(
          before,
        )
      )
        continue;
      return { status: rule.status, evidence: found[0] };
    }
  };
  // The current body can supersede a subject carried over from a previous reply.
  const fromBody = classify(body);
  if (fromBody) return fromBody;
  if (
    /\b(?:cancel(?:led|ed|lation)?|rescind(?:ed)?|withdrawn|postponed|no longer|not|never|cannot|can't|won't)\b/i.test(
      body,
    )
  )
    return;
  return classify(message.subject);
}
export function matchApplications(
  message: EmailMessage,
  jobs: JobApplication[],
) {
  const hay = normalize(
    message.subject + " " + message.sender + " " + latestBody(message.body),
  );
  const references = jobs.filter(
    (j) =>
      j.reference &&
      j.reference.length >= 3 &&
      contains(hay, normalize(j.reference)),
  );
  if (references.length) {
    const companyMatches = references.filter((j) =>
      contains(hay, normalize(j.company)),
    );
    return companyMatches.length ? companyMatches : references;
  }
  return jobs.filter(
    (j) =>
      contains(hay, normalize(j.company)) && contains(hay, normalize(j.role)),
  );
}
export type Suggestion = {
  message: EmailMessage;
  classification: Classification;
  applicationIds: string[];
};
export function messageKey(
  message: Pick<EmailMessage, "provider" | "accountKey" | "id">,
) {
  return JSON.stringify([message.provider, message.accountKey, message.id]);
}
export function alreadyMatched(snapshot: Snapshot, message: EmailMessage) {
  return (
    snapshot.portable?.emailMatches.some(
      (m) =>
        m.provider === message.provider &&
        m.messageId === message.id &&
        (!m.accountKey || m.accountKey === message.accountKey),
    ) ?? false
  );
}
export function suggest(
  message: EmailMessage,
  snapshot: Snapshot,
): Suggestion | undefined {
  if (alreadyMatched(snapshot, message)) return;
  const classification = classifyEmail(message);
  if (classification)
    return {
      message: { ...message, body: "" },
      classification,
      applicationIds: matchApplications(message, snapshot.jobs).map(
        (j) => j.id,
      ),
    };
}
export function emailUpdateWarning(
  snapshot: Snapshot,
  suggestion: Suggestion,
  job: JobApplication,
): string | undefined {
  const proposed = suggestion.classification.status;
  if (proposed === job.status) return;
  const receivedAt = suggestion.message.receivedAt;
  if (
    receivedAt &&
    snapshot.activities.some(
      (event) =>
        event.applicationId === job.id &&
        event.type === "status" &&
        Date.parse(event.timestamp) > Date.parse(receivedAt),
    )
  )
    return "This message predates a recorded status change.";
  if (
    terminalStatuses.has(job.status) ||
    (proposed !== "Rejected" &&
      statuses.indexOf(proposed) < statuses.indexOf(job.status))
  )
    return "This update would move the application to an earlier or closed stage.";
}

export function approveSuggestion(
  current: Snapshot,
  suggestion: Suggestion,
  target: JobApplication,
  override = false,
): Changes {
  if (alreadyMatched(current, suggestion.message))
    throw new Error("This message was already applied.");
  const old = current.jobs.find((j) => j.id === target.id);
  if (!old || JSON.stringify(old) !== JSON.stringify(target))
    throw new Error(
      "Application changed. Review the current record before approving.",
    );
  const warning = emailUpdateWarning(current, suggestion, old);
  if (warning && !override)
    throw new Error(warning + " Confirm explicitly to proceed.");
  const status = suggestion.classification.status;
  const updatedAt = new Date(
    Math.max(Date.now(), Date.parse(old.updatedAt) + 1),
  ).toISOString();
  const job = jobApplicationSchema.parse({ ...old, status, updatedAt });
  const match = {
    id: crypto.randomUUID(),
    applicationId: job.id,
    provider: suggestion.message.provider,
    accountKey: suggestion.message.accountKey,
    messageId: suggestion.message.id,
    matchedAt: updatedAt,
  };
  const changed = old.status !== status;
  return {
    save: [job],
    append: [
      activity(
        job,
        changed ? "status" : "edited",
        changed
          ? old.status + " → " + status + " (email approved)"
          : "Email update reviewed (" + status + ")",
        "email",
        changed ? old.status : undefined,
      ),
    ],
    portable: {
      ...current.portable,
      emailMatches: [...(current.portable?.emailMatches ?? []), match],
    },
  };
}
