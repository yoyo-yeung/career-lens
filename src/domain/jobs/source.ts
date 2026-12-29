import { z } from 'zod';
import { applicationFieldsSchema } from '../application';
import {
  extractionFields,
  type ExtractionField,
  type ExtractionEvidence,
} from './captureSchema';

export const extractedFieldsSchema = applicationFieldsSchema
  .pick({
    company: true,
    jobTitle: true,
    jobReference: true,
    jobUrl: true,
    salaryMin: true,
    salaryMax: true,
    salaryCurrency: true,
    salaryPeriod: true,
    location: true,
    workingArrangement: true,
    employmentType: true,
    experienceLevel: true,
    requiredSkills: true,
    desirableSkills: true,
    visaSponsorship: true,
    deadline: true,
  })
  .partial()
  .extend({
    requiredSkills: applicationFieldsSchema.shape.requiredSkills
      .unwrap()
      .optional(),
    desirableSkills: applicationFieldsSchema.shape.desirableSkills
      .unwrap()
      .optional(),
  });
export type ExtractedFields = z.infer<typeof extractedFieldsSchema>;
export type Capture = {
  method: 'manual' | 'paste' | 'json-ld' | 'extension';
  originalDescription?: string | undefined;
  metadata?: unknown;
  explicit?: ExtractedFields | undefined;
};
export type Extraction = {
  fields: ExtractedFields;
  evidence: ExtractionEvidence[];
  warnings: string[];
};
export const emptyExtraction = (): Extraction => ({
  fields: {},
  evidence: [],
  warnings: [],
});

export function addFinding(
  result: Extraction,
  field: ExtractionField,
  value: unknown,
  evidence: string,
  provider: ExtractionEvidence['provider'],
  uncertain = false,
) {
  if (
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && !value.length)
  )
    return;
  const validated = extractedFieldsSchema.shape[field].safeParse(value);
  if (!validated.success) {
    result.warnings.push('Invalid ' + field + ' left blank.');
    return;
  }
  if (result.fields[field] !== undefined) {
    if (
      JSON.stringify(result.fields[field]) !== JSON.stringify(validated.data)
    ) {
      result.warnings.push(
        'Conflicting ' + field + ' values. Review the suggested field.',
      );
      const previous = result.evidence.find((item) => item.field === field);
      if (previous) previous.uncertain = true;
    }
    return;
  }
  Object.assign(result.fields, { [field]: validated.data });
  result.evidence.push({
    field,
    value: Array.isArray(validated.data)
      ? validated.data.join(', ')
      : String(validated.data),
    evidence,
    provider,
    uncertain,
  });
}

export function mergeExtraction(target: Extraction, source: Extraction) {
  const salaryFields = [
    'salaryMin',
    'salaryMax',
    'salaryCurrency',
    'salaryPeriod',
  ] as const;
  const salaryConflict = salaryFields.some(
    (field) =>
      target.fields[field] !== undefined &&
      source.fields[field] !== undefined &&
      target.fields[field] !== source.fields[field],
  );
  if (salaryConflict) {
    target.warnings.push(
      'Conflicting advertised salary sources. Higher-priority salary retained; review the range.',
    );
    for (const item of target.evidence)
      if (salaryFields.some((field) => field === item.field))
        item.uncertain = true;
  }
  for (const finding of source.evidence)
    if (
      !salaryConflict ||
      !salaryFields.some((field) => field === finding.field)
    )
      addFinding(
        target,
        finding.field,
        source.fields[finding.field],
        finding.evidence,
        finding.provider,
        finding.uncertain,
      );
  target.warnings.push(...source.warnings);
  // Conflicting sources must never produce an inverted salary range.
  if (
    target.fields.salaryMin !== undefined &&
    target.fields.salaryMax !== undefined &&
    target.fields.salaryMin > target.fields.salaryMax
  ) {
    delete target.fields.salaryMin;
    delete target.fields.salaryMax;
    target.evidence = target.evidence.filter(
      (item) => !['salaryMin', 'salaryMax'].includes(item.field),
    );
    target.warnings.push(
      'Conflicting salary bounds; enter the advertised range manually.',
    );
  }
  return target;
}

export function explicitExtraction(fields?: ExtractedFields) {
  const result = emptyExtraction();
  for (const field of extractionFields)
    addFinding(
      result,
      field,
      fields?.[field],
      'Explicit capture value',
      'explicit',
    );
  return result;
}

// A detached template is inert, unlike parsing into an active document. Nothing is
// appended to the page and only text nodes from the fragment are inspected.
export function sourceText(raw: string) {
  if (!/<(?:!doctype|[a-z][\w:-]*\b)[^>]*>/i.test(raw)) return raw;
  const template = document.createElement('template');
  template.innerHTML = raw;
  template.content
    .querySelectorAll(
      'script, style, iframe, object, embed, template, noscript, svg, math, head',
    )
    .forEach((element) => element.remove());
  template.content
    .querySelectorAll(
      'br, p, div, li, h1, h2, h3, h4, section, article, tr, ul, ol',
    )
    .forEach((element) => element.append(document.createTextNode('\n')));
  return template.content.textContent ?? '';
}

const injection =
  /(?:ignore|disregard|override)\s+(?:(?:all|any|the|prior|previous|above|system)\s+)*(?:instructions|prompts|rules)|(?:system|assistant|developer)\s*:\s*(?:you are|ignore|output|return)|\[INST\]|<\|(?:im_start|system|assistant)\|>|(?:忽略|无视).{0,12}(?:指令|提示)/i;
export function advertisementText(raw: string) {
  return sourceText(raw)
    .split(/\r?\n/)
    .filter((line) => !injection.test(line))
    .join('\n');
}
export function assertAdvertisement(raw: string) {
  const text = sourceText(raw);
  const headers =
    text.match(
      /^\s*(?:from|to|subject|sent|date|发件人|收件人|主题)\s*[:：]/gim,
    ) ?? [];
  if (
    headers.length >= 2 ||
    /^\s*(?:-----Original Message-----|BEGIN:VCARD|Return-Path:|Received:)/im.test(
      text,
    )
  ) {
    throw new Error(
      'Use the job advertisement itself. Email or mailbox content cannot be sent to AI.',
    );
  }
}

const jobPostingType = z.union([z.string(), z.array(z.string())]);
const postingMarker = z.object({ '@type': jobPostingType });
export function findJobPosting(value: unknown): Record<string, unknown> {
  const candidates: Record<string, unknown>[] = [];
  function visit(node: unknown, depth: number) {
    if (depth > 12 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item) => visit(item, depth + 1));
      return;
    }
    const object = node as Record<string, unknown>;
    const marker = postingMarker.safeParse(object);
    if (
      marker.success &&
      [marker.data['@type']]
        .flat()
        .some((type) => /^(?:https?:\/\/schema\.org\/)?JobPosting$/i.test(type))
    )
      candidates.push(object);
    if (object['@graph']) visit(object['@graph'], depth + 1);
  }
  visit(value, 0);
  if (candidates.length !== 1)
    throw new Error(
      candidates.length
        ? 'Multiple JobPosting entries found. Import one vacancy at a time.'
        : 'No valid JobPosting JSON-LD object found.',
    );
  return candidates[0]!;
}
export const extensionCaptureSchema = z.object({
  type: z.literal('careerlens-job-capture'),
  source: z.literal('job-advertisement').optional(),
  version: z.literal(1),
  url: applicationFieldsSchema.shape.jobUrl,
  pageTitle: z.string().optional(),
  description: z.string().optional(),
  text: z.string().optional(),
  jobPosting: z.unknown().optional(),
  fields: extractedFieldsSchema.optional(),
});
export type ExtensionCapturePayload = z.infer<typeof extensionCaptureSchema>;
export function parseCapture(
  method: Capture['method'],
  raw: string,
  url?: string,
): Capture {
  const reference = applicationFieldsSchema.shape.jobUrl.parse(
    url?.trim() || undefined,
  );
  if (method === 'manual' || method === 'paste')
    return {
      method,
      originalDescription: raw,
      explicit: reference ? { jobUrl: reference } : {},
    };
  if (method === 'json-ld') {
    const posting = findJobPosting(JSON.parse(raw));
    const description = z.string().optional().parse(posting.description);
    return {
      method,
      originalDescription: description,
      metadata: posting,
      explicit: reference ? { jobUrl: reference } : {},
    };
  }
  const payload = extensionCaptureSchema.parse(JSON.parse(raw));
  const posting =
    payload.jobPosting === undefined
      ? undefined
      : findJobPosting(payload.jobPosting);
  const description =
    payload.description ??
    payload.text ??
    z.string().optional().parse(posting?.description);
  if (
    !description?.trim() &&
    !posting &&
    !Object.values(payload.fields ?? {}).some((value) =>
      Array.isArray(value)
        ? value.length > 0
        : value !== undefined && value !== '',
    )
  )
    throw new Error('Capture payload contains no job advertisement or fields.');
  const explicit = {
    ...payload.fields,
    ...((reference ?? payload.url) ? { jobUrl: reference ?? payload.url } : {}),
  };
  return {
    method,
    originalDescription: description,
    metadata: posting,
    explicit,
  };
}
