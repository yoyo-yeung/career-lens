import { jobApplicationSchema, type JobApplication } from './application';
import { importActivity, type CsvRow } from './portability';
import type { Change } from '../persistence/applicationRepository';

export type DuplicatePolicy = 'review' | 'skip' | 'separate' | 'update';
export type RowDecision = 'review' | 'skip' | 'separate' | `update:${string}`;
type Candidate = { record: JobApplication; reasons: string[]; strong: boolean };
export type ReviewedRow = CsvRow & {
  candidates: Candidate[];
  decision: RowDecision;
  outcome: 'add' | 'update' | 'skip' | 'review' | 'invalid';
  after?: JobApplication;
};

const folded = (value?: string) =>
  value?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
function urlKey(value?: string) {
  if (!value) return undefined;
  const url = new URL(value);
  url.hash = '';
  return url.href;
}
function candidatesFor(
  record: JobApplication,
  existing: JobApplication[],
): Candidate[] {
  return existing.flatMap((candidate) => {
    const reasons: string[] = [];
    const sameCompany = folded(record.company) === folded(candidate.company);
    if (record.id === candidate.id) reasons.push('Same application ID');
    if (record.jobUrl && urlKey(record.jobUrl) === urlKey(candidate.jobUrl))
      reasons.push('Same job URL');
    if (
      sameCompany &&
      record.jobReference &&
      folded(record.jobReference) === folded(candidate.jobReference)
    )
      reasons.push('Same company and job reference');
    const strong = reasons.length > 0;
    if (sameCompany && folded(record.jobTitle) === folded(candidate.jobTitle)) {
      reasons.push('Similar company and role — may be a different vacancy');
    }
    return reasons.length ? [{ record: candidate, reasons, strong }] : [];
  });
}

export function buildCsvPlan(
  rows: CsvRow[],
  existing: JobApplication[],
  policy: DuplicatePolicy,
  decisions: Record<number, RowDecision>,
  timestamp = new Date().toISOString(),
) {
  const current = new Map(existing.map((record) => [record.id, record]));
  const changes: Change[] = [];
  const reviewed: ReviewedRow[] = [];
  for (const row of rows) {
    if (!row.record) {
      reviewed.push({
        ...row,
        candidates: [],
        decision: 'review',
        outcome: 'invalid',
      });
      continue;
    }
    const candidates = candidatesFor(row.record, [...current.values()]);
    const decision =
      decisions[row.number] ??
      (!candidates.length
        ? 'separate'
        : policy === 'review'
          ? 'review'
          : policy === 'update'
            ? candidates.length === 1 && candidates[0]!.strong
              ? `update:${candidates[0]!.record.id}`
              : 'review'
            : policy);
    const entry: ReviewedRow = {
      ...row,
      candidates,
      decision,
      outcome: 'review',
    };
    reviewed.push(entry);
    if (decision === 'skip') {
      entry.outcome = 'skip';
      continue;
    }
    if (decision === 'review') continue;
    const before = decision.startsWith('update:')
      ? candidates.find(
          (candidate) => candidate.record.id === decision.slice(7),
        )?.record
      : undefined;
    if (decision.startsWith('update:') && !before) {
      entry.decision = 'review';
      continue;
    }
    // Updating only explicitly supplied mutable fields protects existing values
    // when a third-party CSV omits columns or contains blank cells.
    const provided = { ...row.provided };
    for (const field of [
      'id',
      'createdAt',
      'updatedAt',
      'deletedAt',
      'fictional',
    ] as const)
      delete provided[field];
    const result = jobApplicationSchema.safeParse(
      before
        ? { ...before, ...provided, updatedAt: timestamp }
        : {
            ...row.record,
            id: current.has(row.record.id) ? row.separateId : row.record.id,
          },
    );
    if (!result.success) {
      entry.outcome = 'invalid';
      entry.errors = result.error.issues.map(
        (issue) => issue.path.join('.') + ': ' + issue.message,
      );
      continue;
    }
    const after = result.data;
    if (!before && current.has(after.id)) {
      entry.errors = [
        'Generated ID conflicts with another record. Reopen import and try again.',
      ];
      entry.outcome = 'invalid';
      continue;
    }
    entry.outcome = before ? 'update' : 'add';
    entry.after = after;
    current.set(after.id, after);
    changes.push({
      ...(before ? { before } : {}),
      after,
      activity: importActivity(after, before),
    });
  }
  return {
    rows: reviewed,
    changes,
    added: reviewed.filter((row) => row.outcome === 'add').length,
    updated: reviewed.filter((row) => row.outcome === 'update').length,
    skipped: reviewed.filter((row) => row.outcome === 'skip').length,
    invalid: reviewed.filter((row) => row.outcome === 'invalid').length,
    unresolved: reviewed.filter((row) => row.outcome === 'review').length,
  };
}
