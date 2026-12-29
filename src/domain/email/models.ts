import { z } from 'zod';
import { applicationFieldsSchema, statusSchema } from '../application';

export const emailCategories = [
  'acknowledgement',
  'under-review',
  'recruiter-enquiry',
  'assessment-invitation',
  'interview-invitation',
  'interview-rescheduling',
  'interview-feedback',
  'rejection',
  'offer',
  'general-recruitment',
  'unrelated',
  'uncertain',
] as const;
export const emailCategorySchema = z.enum(emailCategories);
export type EmailCategory = z.infer<typeof emailCategorySchema>;
export const categoryLabels: Record<EmailCategory, string> = {
  acknowledgement: 'Application acknowledgement',
  'under-review': 'Application under review',
  'recruiter-enquiry': 'Recruiter enquiry',
  'assessment-invitation': 'Assessment invitation',
  'interview-invitation': 'Interview invitation',
  'interview-rescheduling': 'Interview rescheduling',
  'interview-feedback': 'Interview feedback',
  rejection: 'Rejection',
  offer: 'Offer',
  'general-recruitment': 'General recruitment correspondence',
  unrelated: 'Unrelated message',
  uncertain: 'Uncertain message',
};
const optionalId = z.string().trim().min(1).max(1000).optional();
const datetime = z.string().datetime();
// Retained on persisted reviews for compatibility with earlier mailbox imports and backups.
const mailboxFields = {
  mailboxReferenceKey: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  mailboxProvider: z.enum(['gmail', 'outlook']).optional(),
  originalMessageUrl: z
    .string()
    .max(4000)
    .url()
    .refine((value) => {
      try {
        const url = new URL(value);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.port
        )
          return false;
        if (url.hostname === 'mail.google.com') {
          return (
            /^\/mail\/u\/0\/$/.test(url.pathname) &&
            !url.search &&
            /^#all\/[a-zA-Z0-9_-]+$/.test(url.hash)
          );
        }
        return (
          [
            'outlook.office.com',
            'outlook.office365.com',
            'outlook.live.com',
          ].includes(url.hostname) &&
          !url.hash &&
          /^\/(?:mail|owa)(?:\/|$)/i.test(url.pathname) &&
          [...url.searchParams.keys()].every((key) =>
            ['itemid', 'exvsurl', 'viewmodel', 'ispopout'].includes(
              key.toLowerCase(),
            ),
          )
        );
      } catch {
        return false;
      }
    })
    .optional(),
};
export const emailMessageSchema = z
  .object({
    providerMessageId: optionalId,
    threadId: optionalId,
    sender: z.string().trim().max(500).optional(),
    subject: z.string().trim().max(1000).default(''),
    receivedAt: datetime.optional(),
    content: z.string().max(100_000),
    source: z.enum(['paste', 'eml', 'demo']).default('paste'),
  })
  .refine((value) => Boolean(value.subject || value.content.trim()), {
    message: 'Enter an email subject or message content.',
  });
export type EmailMessage = z.infer<typeof emailMessageSchema>;
export type EmailMessageInput = z.input<typeof emailMessageSchema>;

export const matchingCandidateSchema = z.object({
  applicationId: z.string().min(1),
  score: z.number().int(),
  supportingEvidence: z.array(z.string().max(220)).max(14),
  conflictingEvidence: z.array(z.string().max(220)).max(10),
});
export type MatchingCandidate = z.infer<typeof matchingCandidateSchema>;
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const emailUpdateSchema = z
  .object({
    ...mailboxFields,
    id: hash, // Provider key when available; otherwise the content fingerprint.
    fingerprint: hash,
    providerKey: hash.optional(),
    threadKey: hash.optional(),
    senderDomain: z
      .string()
      .max(253)
      .regex(/^[a-z0-9.-]+$/)
      .optional(),
    receivedAt: datetime.optional(),
    importedAt: datetime,
    category: emailCategorySchema,
    suggestedStatus: statusSchema.optional(),
    classificationEvidence: z.array(z.string().max(220)).max(12),
    candidates: z.array(matchingCandidateSchema).max(20),
    recommendedApplicationId: z.string().min(1).optional(),
    ambiguous: z.boolean(),
    fictional: z.boolean().default(false),
    state: z.enum(['pending', 'confirmed', 'dismissed']).default('pending'),
    applicationId: z.string().min(1).optional(),
    activityId: z.string().min(1).optional(),
    appliedStatus: statusSchema.optional(),
    reviewedAt: datetime.optional(),
  })
  .superRefine((value, context) => {
    if (value.id !== value.fingerprint && value.id !== value.providerKey)
      context.addIssue({
        code: 'custom',
        message: 'Invalid email identity key.',
      });
    if (
      value.state === 'confirmed' &&
      (!value.applicationId || !value.activityId || !value.reviewedAt)
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Confirmed update requires an application, activity and review timestamp.',
      });
    }
    if (
      value.state !== 'confirmed' &&
      (value.applicationId || value.activityId || value.appliedStatus)
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Only confirmed email updates may link to an application activity.',
      });
    }
    if (
      value.recommendedApplicationId &&
      (value.ambiguous ||
        !value.candidates.some(
          (candidate) =>
            candidate.applicationId === value.recommendedApplicationId,
        ))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Recommended application must be a ranked candidate.',
      });
    }
  });
export type EmailUpdate = z.infer<typeof emailUpdateSchema>;

export function senderDomain(sender?: string) {
  const address = sender
    ?.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@([A-Z0-9.-]+\.[A-Z]{2,})/i)?.[1]
    ?.toLowerCase();
  return address && /^[a-z0-9.-]+$/.test(address) ? address : undefined;
}

async function hashText(value: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
const normal = (value?: string) =>
  (value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export async function messageKeys(message: EmailMessage) {
  const address =
    message.sender?.match(
      /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
    )?.[0] ?? message.sender;
  const [fingerprint, providerKey, threadKey] = await Promise.all([
    hashText(
      JSON.stringify([
        normal(address),
        normal(message.subject),
        normal(message.content),
      ]),
    ),
    message.providerMessageId
      ? hashText(message.providerMessageId.trim().replace(/^<|>$/g, ''))
      : undefined,
    message.threadId
      ? hashText(message.threadId.trim().replace(/^<|>$/g, ''))
      : undefined,
  ]);
  return {
    id: providerKey ?? fingerprint,
    fingerprint,
    providerKey,
    threadKey,
  };
}

const date = z.string().datetime().nullable().optional();
export const emailReviewSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('existing'),
    applicationId: z.string().min(1),
    status: statusSchema.optional(),
    receivedAt: date,
  }),
  z.object({
    action: z.literal('create'),
    company: applicationFieldsSchema.shape.company,
    jobTitle: applicationFieldsSchema.shape.jobTitle,
    jobReference: applicationFieldsSchema.shape.jobReference,
    dateApplied: applicationFieldsSchema.shape.dateApplied,
    receivedAt: date,
  }),
]);
export type EmailReview = z.infer<typeof emailReviewSchema>;
