import {
  jobApplicationSchema,
  duplicateVacancyEvidence,
  vacancyKeys,
  type JobApplication,
} from './application';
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

function candidatesFor(
  record: JobApplication,
  existing: JobApplication[],
): Candidate[] {
  return existing.flatMap((candidate) => {
    const vacancy = duplicateVacancyEvidence(record, candidate);
    const sameId = record.id === candidate.id;
    const reasons = sameId
      ? ['Same application ID', ...vacancy.reasons]
      : vacancy.reasons;
    return reasons.length
      ? [{ record: candidate, reasons, strong: sameId || vacancy.strong }]
      : [];
  });
}
function indexKeys(record: JobApplication) {
  return [
    'id:' + record.id,
    ...Object.entries(vacancyKeys(record)).flatMap(([kind, value]) =>
      value ? [kind + ':' + value] : [],
    ),
  ];
}
export function buildCsvPlan(
  rows: CsvRow[],
  existing: JobApplication[],
  policy: DuplicatePolicy,
  decisions: Record<number, RowDecision>,
  timestamp = new Date().toISOString(),
) {
  const current = new Map(existing.map((record) => [record.id, record]));
  const index = new Map<string, Set<string>>();
  const order = new Map<string, number>();
  function addToIndex(record: JobApplication) {
    if (!order.has(record.id)) order.set(record.id, order.size);
    for (const key of indexKeys(record)) {
      const ids = index.get(key) ?? new Set<string>();
      ids.add(record.id);
      index.set(key, ids);
    }
  }
  for (const record of current.values()) addToIndex(record);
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
    const ids = new Set(
      indexKeys(row.record).flatMap((key) => [...(index.get(key) ?? [])]),
    );
    const candidates = candidatesFor(
      row.record,
      [...ids]
        .sort((a, b) => order.get(a)! - order.get(b)!)
        .map((id) => current.get(id)!),
    );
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
    if (before?.originalDescription !== undefined) {
      delete provided.originalDescription;
      delete provided.captureMethod;
      delete provided.extractionEvidence;
    } else {
      if (before?.captureMethod !== undefined) delete provided.captureMethod;
      if (before?.extractionEvidence !== undefined)
        delete provided.extractionEvidence;
    }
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
    if (before)
      for (const key of indexKeys(before)) index.get(key)?.delete(before.id);
    current.set(after.id, after);
    addToIndex(after);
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
