import { z } from 'zod';
import {
  assertAdvertisement,
  extensionCaptureSchema,
  parseCapture,
  type ExtensionCapturePayload,
} from '../../src/domain/jobs/source';
import { JobExtractionService } from '../../src/domain/jobs/jobExtractionService';
import {
  capturePolicy,
  jobPostingProjection,
  type Projection,
} from './capturePolicy';
import type { PageSnapshot } from './readPage';

const primitive = z.union([
  z.string().max(capturePolicy.maxTextLength),
  z.number().finite(),
]);
function projectionSchema(projection: Projection): z.ZodRawShape {
  return Object.fromEntries(
    Object.entries(projection).map(([field, shape]) => {
      const accepted =
        shape === true
          ? primitive
          : z.union([primitive, z.object(projectionSchema(shape))]);
      return [field, z.union([accepted, z.array(accepted).max(40)]).optional()];
    }),
  );
}
const postingSchema = z.object({
  ...projectionSchema(jobPostingProjection),
  '@type': z.literal('JobPosting'),
});
const snapshotSchema = z.object({
  url: z
    .string()
    .url()
    .refine((value) => {
      const url = new URL(value);
      return (
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.hash &&
        [...url.searchParams].every(
          ([key, value]) =>
            capturePolicy.vacancyQueryKeys.includes(key.toLowerCase()) &&
            /^[A-Za-z0-9_-]{1,64}$/.test(value),
        )
      );
    }, 'Invalid or unsafe vacancy reference'),
  title: z.string().max(300),
  postings: z.array(postingSchema).max(capturePolicy.maxPostings),
  pageText: z.string().max(capturePolicy.maxTextLength),
  selectionText: z.string().max(capturePolicy.maxTextLength),
  warnings: z.array(z.string().max(300)).max(30),
});
export type TextSource = 'metadata' | 'visible' | 'selection';
export type CaptureChoice = { postingIndex?: number; textSource: TextSource };

export function validateSnapshot(value: unknown): PageSnapshot {
  return snapshotSchema.parse(value);
}

export function firstChoice(snapshot: PageSnapshot): CaptureChoice | undefined {
  if (snapshot.postings.length > 1) return undefined;
  if (snapshot.postings.length === 1) return choosePosting(snapshot, 0);
  if (snapshot.selectionText) return { textSource: 'selection' };
  if (snapshot.pageText) return { textSource: 'visible' };
}

export function choosePosting(
  snapshot: PageSnapshot,
  index: number,
): CaptureChoice {
  const posting = snapshot.postings[index];
  if (!posting) throw new Error('Select a valid vacancy.');
  const description =
    typeof posting.description === 'string' ? posting.description.trim() : '';
  const visibleText =
    snapshot.postings.length === 1 ? snapshot.pageText.trim() : '';
  // JSON-LD often contains a brief search-engine teaser instead of the full
  // advertisement. Keep its structured fields, but select the richer description.
  const richerVisibleText =
    visibleText.length > description.length + 160 &&
    visibleText.length > description.length * 1.25;
  return {
    postingIndex: index,
    textSource:
      visibleText && (!description || richerVisibleText)
        ? 'visible'
        : description
          ? 'metadata'
          : snapshot.selectionText && snapshot.postings.length === 1
            ? 'selection'
            : 'metadata',
  };
}

export function payloadForChoice(
  rawSnapshot: PageSnapshot,
  choice: CaptureChoice,
): ExtensionCapturePayload {
  const snapshot = validateSnapshot(rawSnapshot);
  const posting =
    choice.postingIndex === undefined
      ? undefined
      : snapshot.postings[choice.postingIndex];
  if (choice.postingIndex !== undefined && !posting)
    throw new Error('Choose a valid structured vacancy.');
  if (
    snapshot.postings.length > 1 &&
    (choice.textSource === 'visible' ||
      (!posting && choice.textSource !== 'selection'))
  )
    throw new Error('Choose one vacancy or use selected text only.');
  if (choice.textSource === 'metadata' && !posting)
    throw new Error('Select a structured vacancy first.');
  const description =
    choice.textSource === 'metadata'
      ? typeof posting?.description === 'string'
        ? posting.description
        : ''
      : choice.textSource === 'visible'
        ? snapshot.pageText
        : snapshot.selectionText;
  if (description) assertAdvertisement(description);
  if (!description.trim() && choice.textSource !== 'metadata')
    throw new Error('No text was captured for this source.');
  // The reviewed description has exactly one source. Never include an unreviewed
  // second description in structured metadata or preserve unrelated JSON-LD keys.
  const metadata =
    posting &&
    Object.fromEntries(
      Object.entries(posting).filter(([key]) => key !== 'description'),
    );
  const payload = extensionCaptureSchema.parse({
    type: 'careerlens-job-capture',
    version: 1,
    source: 'job-advertisement',
    url: snapshot.url,
    pageTitle: snapshot.title,
    ...(description ? { description } : {}),
    ...(metadata ? { jobPosting: metadata } : {}),
  });
  parseCapture('extension', JSON.stringify(payload));
  return payload;
}

export async function previewPayload(payload: ExtensionCapturePayload) {
  return new JobExtractionService().extract(
    parseCapture('extension', JSON.stringify(payload)),
    { aiEnabled: false, useAI: false },
  );
}

export function postingLabel(posting: Record<string, unknown>, index: number) {
  const title =
    typeof posting.title === 'string'
      ? posting.title
      : typeof posting.name === 'string'
        ? posting.name
        : 'Vacancy ' + (index + 1);
  const organization = posting.hiringOrganization;
  const company =
    typeof organization === 'string'
      ? organization
      : organization &&
          typeof organization === 'object' &&
          'name' in organization &&
          typeof organization.name === 'string'
        ? organization.name
        : '';
  const identifier = posting.identifier;
  const reference =
    typeof identifier === 'string' || typeof identifier === 'number'
      ? String(identifier)
      : identifier && typeof identifier === 'object' && 'value' in identifier
        ? String(identifier.value)
        : '';
  return [title, company, reference].filter(Boolean).join(' · ');
}
