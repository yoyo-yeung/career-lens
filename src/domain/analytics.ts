import type {
  ApplicationActivity,
  JobApplication,
  Status,
} from './application';
import type { EmailUpdate } from './email/models';

export type AnalyticsFilter = {
  includeFictional: boolean;
  from?: string | undefined;
  to?: string | undefined;
  title?: string | undefined;
  source?: string | undefined;
  experience?: string | undefined;
  cvVersion?: string | undefined;
};
const submittedStatuses = new Set<Status>([
  'Applied',
  'Acknowledged',
  'Under review',
  'Assessment',
  'Interview',
  'Offer',
  'Accepted',
  'Rejected',
]);
const meaningfulStatuses = new Set<Status>([
  'Under review',
  'Recruiter contacted',
  'Assessment',
  'Interview',
  'Offer',
  'Accepted',
  'Rejected',
]);
const meaningfulCategories = new Set([
  'under-review',
  'recruiter-enquiry',
  'assessment-invitation',
  'interview-invitation',
  'interview-rescheduling',
  'interview-feedback',
  'rejection',
  'offer',
]);
type Evidence = { status: Status; date?: string | undefined; knownBy: string };
export type ApplicationOutcome = {
  record: JobApplication;
  submitted: boolean;
  submittedDate?: string | undefined;
  response: boolean;
  meaningful: boolean;
  interview: boolean;
  rejected: boolean;
  offer: boolean;
  responseDays?: number | undefined;
};
export function groupLabel(value?: string) {
  return value?.trim() || 'Unknown';
}
function groupKey(value?: string) {
  return groupLabel(value).normalize('NFKC').toLocaleLowerCase('en');
}
function groupEvents<
  T extends { id: string; applicationId?: string | undefined },
>(items: T[]) {
  const groups = new Map<string, T[]>();
  const ids = new Set<string>();
  for (const item of items) {
    if (!item.applicationId || ids.has(item.id)) continue;
    ids.add(item.id);
    const group = groups.get(item.applicationId) ?? [];
    group.push(item);
    groups.set(item.applicationId, group);
  }
  return groups;
}
function statusEvidence(
  record: JobApplication,
  activities: ApplicationActivity[],
) {
  const transitions: ApplicationActivity[] = [];
  const seenTransitions = new Set<string>();
  for (const event of [...activities].sort((a, b) =>
    a.timestamp.localeCompare(b.timestamp),
  )) {
    if (!event.newStatus) continue;
    const key = JSON.stringify([
      event.timestamp,
      event.type,
      event.previousStatus,
      event.newStatus,
      event.emailReceivedAt,
    ]);
    if (seenTransitions.has(key)) continue;
    seenTransitions.add(key);
    const last = transitions.at(-1);
    // Undo of a status edit removes the immediately preceding inverse transition.
    if (
      event.type === 'undo' &&
      last &&
      last.newStatus === event.previousStatus &&
      last.previousStatus === event.newStatus
    ) {
      transitions.pop();
      continue;
    }
    if (event.newStatus !== event.previousStatus) transitions.push(event);
  }
  const evidence: Evidence[] = [];
  for (const event of transitions) {
    const knownBy =
      event.emailReceivedAt?.slice(0, 10) ?? event.timestamp.slice(0, 10);
    if (event.previousStatus)
      evidence.push({ status: event.previousStatus, knownBy });
    const dated =
      event.type === 'status' ||
      event.type === 'email-update' ||
      (event.type === 'created' && event.newStatus === 'Applied');
    evidence.push({
      status: event.newStatus!,
      knownBy,
      date:
        event.source === 'email'
          ? event.newStatus === 'Applied'
            ? undefined
            : event.emailReceivedAt?.slice(0, 10)
          : dated && event.source !== 'import'
            ? event.timestamp.slice(0, 10)
            : undefined,
    });
  }
  evidence.push({
    status: record.status,
    knownBy: record.updatedAt.slice(0, 10),
  });
  return evidence;
}
export function applicationOutcomes(
  records: JobApplication[],
  activities: ApplicationActivity[],
  updates: EmailUpdate[] = [],
): ApplicationOutcome[] {
  const events = groupEvents(activities);
  const confirmations = groupEvents(
    updates.filter((update) => update.state === 'confirmed'),
  );
  const unique = new Map<string, JobApplication>();
  for (const record of records)
    if (!record.deletedAt && !unique.has(record.id))
      unique.set(record.id, record);
  return [...unique.values()].map((record) => {
    const evidence = statusEvidence(record, events.get(record.id) ?? []);
    const emails = (confirmations.get(record.id) ?? []).filter(
      (email) =>
        !email.appliedStatus ||
        !email.suggestedStatus ||
        email.appliedStatus === email.suggestedStatus,
    );
    const submittedDate =
      record.dateApplied ??
      evidence
        .filter((item) => item.status === 'Applied' && item.date)
        .map((item) => item.date!)
        .sort()[0];
    const submitted = Boolean(
      submittedDate ||
      evidence.some((item) => submittedStatuses.has(item.status)) ||
      emails.some(
        (email) =>
          email.category === 'acknowledgement' ||
          (meaningfulCategories.has(email.category) &&
            email.category !== 'recruiter-enquiry'),
      ),
    );
    const statuses = new Set(evidence.map((item) => item.status));
    const emailMeaningful = emails.filter((email) =>
      meaningfulCategories.has(email.category),
    );
    const meaningful =
      evidence.some((item) => meaningfulStatuses.has(item.status)) ||
      emailMeaningful.length > 0;
    const response =
      meaningful ||
      statuses.has('Acknowledged') ||
      emails.some((email) => email.category === 'acknowledgement');
    const datedEvidence = [
      ...evidence
        .filter((item) => meaningfulStatuses.has(item.status) && item.date)
        .map((item) => ({ status: item.status, date: item.date! })),
      ...emailMeaningful
        .filter((email) => email.receivedAt)
        .map((email) => ({
          status: email.suggestedStatus,
          date: email.receivedAt!.slice(0, 10),
        })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    const first = datedEvidence[0]?.date;
    // A prior undated milestone cannot be timed using a later response date.
    const earlierUndated =
      first &&
      (evidence.some(
        (item) =>
          meaningfulStatuses.has(item.status) &&
          !item.date &&
          item.knownBy <= first &&
          !datedEvidence.some(
            (dated) =>
              dated.status === item.status && dated.date <= item.knownBy,
          ),
      ) ||
        emailMeaningful.some(
          (email) =>
            !email.receivedAt && email.importedAt.slice(0, 10) <= first,
        ));
    const responseDays =
      submittedDate && first && first >= submittedDate && !earlierUndated
        ? (Date.parse(first) - Date.parse(submittedDate)) / 86400000
        : undefined;
    return {
      record,
      submitted,
      submittedDate,
      response,
      meaningful,
      interview:
        statuses.has('Interview') ||
        emails.some((email) =>
          [
            'interview-invitation',
            'interview-rescheduling',
            'interview-feedback',
          ].includes(email.category),
        ),
      rejected:
        statuses.has('Rejected') ||
        emails.some((email) => email.category === 'rejection'),
      offer:
        statuses.has('Offer') ||
        statuses.has('Accepted') ||
        emails.some((email) => email.category === 'offer'),
      responseDays,
    };
  });
}
export function filterOutcomes(
  outcomes: ApplicationOutcome[],
  filter: AnalyticsFilter,
) {
  return outcomes.filter(
    ({ record, submittedDate }) =>
      (filter.includeFictional || !record.fictional) &&
      (!filter.from ||
        Boolean(submittedDate && submittedDate >= filter.from)) &&
      (!filter.to || Boolean(submittedDate && submittedDate <= filter.to)) &&
      (!filter.title || groupKey(record.jobTitle) === groupKey(filter.title)) &&
      (!filter.source ||
        groupKey(record.applicationSource) === groupKey(filter.source)) &&
      (!filter.experience ||
        groupKey(record.experienceLevel) === groupKey(filter.experience)) &&
      (!filter.cvVersion ||
        groupKey(record.cvVersion) === groupKey(filter.cvVersion)),
  );
}
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length
    ? sorted.length % 2
      ? sorted[middle]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2
    : undefined;
}
export function outcomeMetrics(outcomes: ApplicationOutcome[]) {
  const submitted = outcomes.filter((row) => row.submitted);
  const count = submitted.length;
  const durations = submitted.flatMap((row) =>
    row.responseDays === undefined ? [] : [row.responseDays],
  );
  return {
    submitted: count,
    responses: submitted.filter((item) => item.response).length,
    meaningful: submitted.filter((item) => item.meaningful).length,
    interviews: submitted.filter((item) => item.interview).length,
    rejections: submitted.filter((item) => item.rejected).length,
    offers: submitted.filter((item) => item.offer).length,
    medianDays: median(durations),
    durationCount: durations.length,
    undated: submitted.filter((item) => !item.submittedDate).length,
  };
}
export type GroupField =
  'jobTitle' | 'experienceLevel' | 'applicationSource' | 'cvVersion';
export function groupOutcomes(
  outcomes: ApplicationOutcome[],
  field: GroupField,
) {
  const map = new Map<string, { label: string; rows: ApplicationOutcome[] }>();
  for (const row of outcomes.filter((item) => item.submitted)) {
    const label = groupLabel(row.record[field]),
      key = groupKey(label);
    const group = map.get(key) ?? { label, rows: [] };
    group.rows.push(row);
    map.set(key, group);
  }
  return [...map.values()]
    .map((group) => ({ label: group.label, ...outcomeMetrics(group.rows) }))
    .sort(
      (a, b) => b.submitted - a.submitted || a.label.localeCompare(b.label),
    );
}
export function submissionsOverTime(outcomes: ApplicationOutcome[]) {
  const months = new Map<string, number>();
  for (const row of outcomes)
    if (row.submitted && row.submittedDate) {
      const month = row.submittedDate.slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
    }
  const ordered = [...months.keys()].sort();
  const first = ordered[0],
    last = ordered.at(-1);
  if (first && last) {
    const [firstYear, firstMonth] = first.split('-').map(Number) as [
      number,
      number,
    ];
    const [lastYear, lastMonth] = last.split('-').map(Number) as [
      number,
      number,
    ];
    const start = firstYear * 12 + firstMonth - 1,
      end = lastYear * 12 + lastMonth - 1;
    // Avoid thousands of empty chart buckets in a long historical import.
    if (end - start <= 120)
      for (let index = start; index <= end; index++) {
        const month =
          String(Math.floor(index / 12)).padStart(4, '0') +
          '-' +
          String((index % 12) + 1).padStart(2, '0');
        if (!months.has(month)) months.set(month, 0);
      }
  }
  return [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({ month, count }));
}
export function distribution(
  records: JobApplication[],
  field: 'location' | 'workingArrangement' | 'employmentType' | 'status',
) {
  const groups = new Map<string, { label: string; count: number }>();
  for (const record of records) {
    const label = groupLabel(record[field]),
      key = groupKey(label);
    const group = groups.get(key) ?? { label, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}
export function salaryDistributions(records: JobApplication[]) {
  const groups = new Map<
    string,
    { unit: string; advertised: number[]; expected: number[] }
  >();
  let missingAdvertised = 0,
    missingExpected = 0,
    unknownAdvertisedUnits = 0,
    unknownExpectedUnits = 0;
  function add(
    currency: string | undefined,
    period: string | undefined,
    value: number,
    type: 'advertised' | 'expected',
  ) {
    if (!currency || !period) {
      if (type === 'advertised') unknownAdvertisedUnits++;
      else unknownExpectedUnits++;
      return;
    }
    const unit = currency + ' / ' + period;
    const group = groups.get(unit) ?? { unit, advertised: [], expected: [] };
    group[type].push(value);
    groups.set(unit, group);
  }
  for (const record of records) {
    const {
      salaryMin,
      salaryMax,
      salaryCurrency,
      salaryPeriod,
      expectedSalary,
    } = record;
    if (salaryMin === undefined && salaryMax === undefined) missingAdvertised++;
    else
      add(
        salaryCurrency,
        salaryPeriod,
        salaryMin !== undefined && salaryMax !== undefined
          ? salaryMin / 2 + salaryMax / 2
          : (salaryMin ?? salaryMax)!,
        'advertised',
      );
    if (expectedSalary === undefined) missingExpected++;
    else
      add(
        record.expectedSalaryCurrency ?? salaryCurrency,
        record.expectedSalaryPeriod ?? salaryPeriod,
        expectedSalary,
        'expected',
      );
  }
  return {
    groups: [...groups.values()].sort((a, b) => a.unit.localeCompare(b.unit)),
    missingAdvertised,
    missingExpected,
    unknownAdvertisedUnits,
    unknownExpectedUnits,
  };
}
export function salaryHistogram(values: number[]) {
  if (!values.length) return [];
  const min = values.reduce(
      (minimum, value) => Math.min(minimum, value),
      Infinity,
    ),
    max = values.reduce(
      (maximum, value) => Math.max(maximum, value),
      -Infinity,
    ),
    bins = min === max ? 1 : Math.min(8, Math.ceil(Math.sqrt(values.length)));
  const width = (max - min) / bins;
  const counts = Array.from({ length: bins }, (_, index) => ({
    lower: min + index * width,
    upper: index === bins - 1 ? max : min + (index + 1) * width,
    count: 0,
  }));
  for (const value of values)
    counts[width ? Math.min(bins - 1, Math.floor((value - min) / width)) : 0]!
      .count++;
  return counts;
}
