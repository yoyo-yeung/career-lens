import Fuse from 'fuse.js';
import type { JobApplication } from '../application';
import { currentMessageText } from './classifier';
import {
  senderDomain,
  type EmailMessage,
  type EmailUpdate,
  type MatchingCandidate,
} from './models';

const normalize = (text: string | undefined) =>
  (text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
function phrase(text: string, value: string) {
  return Boolean(value && (' ' + text + ' ').includes(' ' + value + ' '));
}
function companyName(value: string) {
  return normalize(value)
    .replace(
      /\b(?:fictional|incorporated|limited|ltd|inc|llc|plc|corp|corporation|gmbh)\b/g,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}
function domainMatches(first?: string, second?: string) {
  return Boolean(
    first &&
    second &&
    (first === second ||
      first.endsWith('.' + second) ||
      second.endsWith('.' + first)),
  );
}
function vacancyDomain(record: JobApplication) {
  if (!record.jobUrl) return undefined;
  try {
    return new URL(record.jobUrl).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return undefined;
  }
}
const emailHosts = new Set([
  'gmail.com',
  'outlook.com',
  'hotmail.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'live.com',
]);
const ignoredWords = new Set([
  'the',
  'a',
  'an',
  'for',
  'of',
  'and',
  'to',
  'at',
  'role',
  'job',
  'position',
  'application',
  'interview',
  'invitation',
  'assessment',
  'rejection',
  'offer',
  'received',
  'update',
  'your',
  're',
  'fwd',
  'fw',
]);
function meaningful(value: string) {
  return [
    ...new Set(
      normalize(value)
        .split(' ')
        .filter((word) => word.length > 1 && !ignoredWords.has(word)),
    ),
  ];
}
function overlap(reference: string, text: string) {
  const words = meaningful(reference);
  const observed = new Set(meaningful(text));
  return words.length
    ? words.filter((word) => observed.has(word)).length / words.length
    : 0;
}
const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function referenceMatch(message: string, reference: string) {
  if (!reference.trim()) return false;
  const escaped = escapeRegex(reference.trim());
  return new RegExp(
    '(?:^|[^\\p{L}\\p{N}])' + escaped + '(?=$|[^\\p{L}\\p{N}])',
    'iu',
  ).test(message);
}
function explicitReferences(text: string) {
  return [
    ...text.matchAll(
      /\b(?:job\s+(?:reference|ref|id)|vacancy\s+(?:reference|id)|requisition\s+(?:id|number)|req\s*(?:id|#)|reference)\s*[:#]\s*([A-Z0-9][A-Z0-9._/-]{1,50})/gi,
    ),
  ].map((item) => item[1]!.toLowerCase());
}
function labelValue(text: string, pattern: RegExp) {
  return pattern.exec(text)?.[1]?.trim();
}

export type MatchingResult = {
  candidates: MatchingCandidate[];
  recommendedApplicationId?: string;
  ambiguous: boolean;
};
export class ApplicationMatchingService {
  match(
    message: EmailMessage,
    records: JobApplication[],
    previous: EmailUpdate[] = [],
    threadKey?: string,
  ): MatchingResult {
    const active = records.filter(
      (record) =>
        !record.deletedAt && (message.source !== 'demo' || record.fictional),
    );
    const body = currentMessageText(message.content);
    const combined = message.subject + '\n' + body;
    const text = normalize(combined);
    const subject = normalize(message.subject);
    const domain = senderDomain(message.sender);
    const references = explicitReferences(combined);
    const declaredTitle = labelValue(
      combined,
      /(?:^|\n)\s*(?:job title|position|role)\s*:\s*([^\n]{2,120})/i,
    );
    const declaredCompany = labelValue(
      combined,
      /(?:^|\n)\s*(?:company|employer|client)\s*:\s*([^\n]{2,120})/i,
    );
    const titleQuery = declaredTitle ?? meaningful(message.subject).join(' ');
    const fuzzy = new Fuse(active, {
      keys: ['jobTitle'],
      includeScore: true,
      threshold: 0.32,
      ignoreLocation: true,
    });
    const fuzzyTitles = new Set(
      titleQuery.length >= 5
        ? fuzzy.search(titleQuery).map((match) => match.item.id)
        : [],
    );
    const threadApplications = new Set(
      previous
        .filter(
          (update) =>
            update.state === 'confirmed' &&
            threadKey &&
            update.threadKey === threadKey,
        )
        .map((update) => update.applicationId),
    );
    const candidates: MatchingCandidate[] = [];
    for (const record of active) {
      let score = 0;
      const supportingEvidence: string[] = [],
        conflictingEvidence: string[] = [];
      function support(points: number, evidence: string) {
        score += points;
        supportingEvidence.push(evidence);
      }
      function conflict(points: number, evidence: string) {
        score -= points;
        conflictingEvidence.push(evidence);
      }
      const ref = record.jobReference?.trim();
      if (
        ref &&
        ((ref.length >= 3 && referenceMatch(combined, ref)) ||
          references.includes(ref.toLowerCase()))
      )
        support(100, 'Exact job reference matches the application.');
      else if (ref && references.length)
        conflict(60, 'Message explicitly names a different job reference.');
      if (threadApplications.has(record.id))
        support(
          90,
          'Conversation thread was previously confirmed for this application.',
        );
      else if (threadApplications.size)
        conflict(
          30,
          'Conversation thread was previously linked to another application.',
        );
      const company = companyName(record.company);
      if (company.length >= 2 && phrase(text, company))
        support(30, 'Company name appears in the current message.');
      else if (
        declaredCompany &&
        company.length >= 2 &&
        companyName(declaredCompany) !== company
      )
        conflict(24, 'The explicitly named company or client differs.');
      const recruiterDomain = senderDomain(record.recruiterContact);
      const companyDomain = vacancyDomain(record);
      if (domain && !emailHosts.has(domain)) {
        if (domainMatches(domain, companyDomain))
          support(28, 'Sender domain matches the vacancy website.');
        else if (domainMatches(domain, recruiterDomain))
          support(
            27,
            'Sender domain matches the recorded recruiter or agency contact.',
          );
        else if (
          company.replace(/ /g, '').length >= 3 &&
          domain.split('.')[0] === company.replace(/ /g, '')
        )
          support(18, 'Sender domain resembles the company name.');
      }
      const recordedSource = normalize(record.applicationSource);
      if (
        recordedSource.length >= 5 &&
        /agency|recruit|staffing|talent|headhunt/i.test(recordedSource) &&
        phrase(
          text,
          recordedSource.replace(
            /^(?:recruitment agency|agency|recruiter|source)\s+/,
            '',
          ),
        )
      ) {
        support(20, 'Message names the recorded recruitment agency.');
      }
      const title = normalize(record.jobTitle);
      if (title.length >= 4 && (phrase(subject, title) || phrase(text, title)))
        support(45, 'Job title appears in the subject or current message.');
      else if (
        title.length >= 4 &&
        (fuzzyTitles.has(record.id) ||
          (meaningful(record.jobTitle).length >= 2 &&
            overlap(record.jobTitle, titleQuery) >= 0.75))
      )
        support(18, 'Job title is similar to the message wording.');
      if (
        declaredTitle &&
        normalize(declaredTitle) !== title &&
        overlap(record.jobTitle, declaredTitle) < 0.6 &&
        !fuzzyTitles.has(record.id)
      )
        conflict(
          32,
          'The explicitly named role differs from the application title.',
        );
      // Date is corroboration, never an identity match by itself.
      if (
        supportingEvidence.length &&
        record.dateApplied &&
        message.receivedAt
      ) {
        const days =
          (Date.parse(message.receivedAt) -
            Date.parse(record.dateApplied + 'T00:00:00Z')) /
          86400000;
        if (days < 0)
          conflict(25, 'Message predates the recorded application date.');
        else if (days <= 30)
          support(5, 'Message date is within 30 days of the application date.');
      }
      if (supportingEvidence.length && score > 0)
        candidates.push({
          applicationId: record.id,
          score,
          supportingEvidence,
          conflictingEvidence,
        });
    }
    candidates.sort(
      (a, b) =>
        b.score - a.score || a.applicationId.localeCompare(b.applicationId),
    );
    const ranked = candidates.slice(0, 20);
    const top = ranked[0],
      next = ranked[1];
    // Scores are uncalibrated heuristic points. Weak or competing identity
    // evidence requires a deliberate choice; explicit conflicts cannot auto-select.
    const ambiguous = Boolean(
      top &&
      (top.score < 40 ||
        top.conflictingEvidence.length ||
        (next && top.score - next.score < 25)),
    );
    return {
      candidates: ranked,
      ambiguous,
      ...(top && !ambiguous
        ? { recommendedApplicationId: top.applicationId }
        : {}),
    };
  }
}
