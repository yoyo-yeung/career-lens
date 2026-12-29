import { describe, expect, it } from 'vitest';
import {
  applicationOutcomes,
  distribution,
  filterOutcomes,
  groupOutcomes,
  outcomeMetrics,
  salaryDistributions,
  salaryHistogram,
  submissionsOverTime,
} from './analytics';
import {
  jobApplicationSchema,
  type ApplicationActivity,
  type Status,
  type JobApplication,
} from './application';
import { dashboardQueues, queueRecords } from './productivity';
import {
  cvSkillMentions,
  isKnownTechnicalSkill,
  matchSkills,
  normaliseSkill,
  skillFrequency,
  uniqueSkills,
} from './skills';
import { emailUpdateSchema } from './email/models';
import { backupSchema, exportCsv, parseCsv } from './portability';

const timestamp = '2025-01-01T12:00:00.000Z';
const record = (
  id: string,
  status: Status,
  fields: Partial<JobApplication> = {},
) =>
  jobApplicationSchema.parse({
    id,
    company: 'Example ' + id,
    jobTitle: 'Engineer',
    status,
    createdAt: timestamp,
    updatedAt: '2025-03-01T12:00:00.000Z',
    ...fields,
  });
function event(
  id: string,
  applicationId: string,
  previousStatus: Status,
  newStatus: Status,
  date: string,
  type: ApplicationActivity['type'] = 'status',
): ApplicationActivity {
  return {
    id,
    applicationId,
    previousStatus,
    newStatus,
    timestamp: date + 'T12:00:00.000Z',
    description: 'Recorded transition',
    source: 'manual',
    type,
  };
}

const makeEmail = (id: string, fields: Record<string, unknown>) =>
  emailUpdateSchema.parse({
    id,
    fingerprint: id,
    receivedAt: '2025-01-03T12:00:00.000Z',
    importedAt: '2025-01-10T12:00:00.000Z',
    category: 'interview-invitation',
    suggestedStatus: 'Interview',
    classificationEvidence: [],
    candidates: [],
    ambiguous: false,
    state: 'confirmed',
    applicationId: 'a',
    activityId: 'event',
    reviewedAt: timestamp,
    ...fields,
  });
describe('application analytics', () => {
  it('counts unique submissions and historical milestones, including a rejected interview', () => {
    const records = [
      record('a', 'Rejected', {
        dateApplied: '2025-01-01',
        cvVersion: 'A',
        applicationSource: 'Referral',
      }),
      record('b', 'Acknowledged', {
        dateApplied: '2025-01-05',
        cvVersion: 'A',
      }),
      record('c', 'Accepted', { dateApplied: '2025-01-10', cvVersion: 'B' }),
      record('d', 'Applied', {
        dateApplied: '2025-02-01',
        jobTitle: 'Designer',
      }),
      record('e', 'Saved'),
      record('f', 'Withdrawn'),
      record('g', 'Interview', { fictional: true }),
      record('h', 'Rejected', { deletedAt: timestamp }),
    ];
    const interview = event('1', 'a', 'Applied', 'Interview', '2025-01-05');
    const activities = [
      interview,
      interview,
      { ...interview, id: 'duplicate' },
      event('2', 'a', 'Interview', 'Rejected', '2025-01-07'),
      event('3', 'b', 'Applied', 'Acknowledged', '2025-01-06'),
      event('4', 'c', 'Applied', 'Offer', '2025-01-12'),
      event('5', 'c', 'Offer', 'Accepted', '2025-01-13'),
    ];
    const rows = filterOutcomes(applicationOutcomes(records, activities), {
      includeFictional: false,
    });
    expect(outcomeMetrics(rows)).toEqual({
      submitted: 4,
      responses: 3,
      meaningful: 2,
      interviews: 1,
      rejections: 1,
      offers: 1,
      medianDays: 3,
      durationCount: 2,
      undated: 0,
    });
    expect(groupOutcomes(rows, 'cvVersion')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'A',
          submitted: 2,
          interviews: 1,
          rejections: 1,
        }),
        expect.objectContaining({ label: 'B', submitted: 1, offers: 1 }),
      ]),
    );
    expect(submissionsOverTime(rows)).toEqual([
      { month: '2025-01', count: 3 },
      { month: '2025-02', count: 1 },
    ]);
    expect(
      outcomeMetrics(
        filterOutcomes(rows, {
          includeFictional: false,
          from: '2025-02-01',
          title: 'Designer',
        }),
      ).submitted,
    ).toBe(1);
  });
  it('handles unknown dates, zero denominators, undo and imported snapshots', () => {
    const records = [
      record('a', 'Applied'),
      record('b', 'Rejected'),
      record('c', 'Saved'),
      record('d', 'Interview'),
    ];
    const applied = event('a1', 'a', 'Saved', 'Applied', '2025-02-01');
    const interview = event('a2', 'a', 'Applied', 'Interview', '2025-02-02');
    const activities = [
      applied,
      interview,
      { ...interview, id: 'duplicate-event' },
      event('a3', 'a', 'Interview', 'Applied', '2025-02-03', 'undo'),
      {
        ...event('d1', 'd', 'Saved', 'Interview', '2025-02-04', 'imported'),
        source: 'import' as const,
      },
    ];
    const rows = applicationOutcomes(records, activities);
    expect(outcomeMetrics(rows)).toMatchObject({
      submitted: 3,
      interviews: 1,
      rejections: 1,
      undated: 2,
      durationCount: 0,
      medianDays: undefined,
    });
    expect(
      outcomeMetrics(
        filterOutcomes(rows, {
          includeFictional: false,
          from: '2025-02-01',
          to: '2025-02-01',
        }),
      ),
    ).toMatchObject({ submitted: 1, interviews: 0, responses: 0 });
    expect(outcomeMetrics([])).toMatchObject({
      submitted: 0,
      offers: 0,
      medianDays: undefined,
    });
  });
  it('does not substitute a later rejection date for an earlier undated interview', () => {
    const records = [record('a', 'Rejected', { dateApplied: '2025-01-01' })];
    const activities = [
      event('a1', 'a', 'Interview', 'Rejected', '2025-01-10'),
    ];
    expect(
      outcomeMetrics(applicationOutcomes(records, activities)),
    ).toMatchObject({
      interviews: 1,
      rejections: 1,
      durationCount: 0,
      medianDays: undefined,
    });
  });
  it('uses confirmed email dates, ignores pending messages and respects a corrected category', () => {
    const records = [record('a', 'Rejected', { dateApplied: '2025-01-01' })];
    const confirmed = makeEmail('a'.repeat(64), {});
    const pending = makeEmail('b'.repeat(64), {
      state: 'pending',
      applicationId: undefined,
      activityId: undefined,
      reviewedAt: undefined,
      category: 'offer',
    });
    const corrected = makeEmail('c'.repeat(64), {
      category: 'offer',
      suggestedStatus: 'Offer',
      appliedStatus: 'Acknowledged',
    });
    expect(
      outcomeMetrics(
        applicationOutcomes(records, [], [confirmed, pending, corrected]),
      ),
    ).toMatchObject({
      submitted: 1,
      interviews: 1,
      offers: 0,
      rejections: 1,
      medianDays: 2,
    });
  });
  it('counts confirmed application evidence without inventing a submission date or treating unsolicited contact as an application', () => {
    const records = [
      record('a', 'Saved'),
      record('b', 'Recruiter contacted'),
      record('c', 'Saved'),
      record('d', 'Applied', { dateApplied: '2025-01-01' }),
      record('e', 'Saved'),
    ];
    const acknowledgement = makeEmail('a'.repeat(64), {
      applicationId: 'a',
      category: 'acknowledgement',
      suggestedStatus: 'Acknowledged',
    });
    const enquiry = makeEmail('b'.repeat(64), {
      applicationId: 'b',
      category: 'recruiter-enquiry',
      suggestedStatus: 'Recruiter contacted',
    });
    const invitation = makeEmail('c'.repeat(64), { applicationId: 'c' });
    const pending = makeEmail('e'.repeat(64), {
      state: 'pending',
      applicationId: undefined,
      activityId: undefined,
      reviewedAt: undefined,
      category: 'acknowledgement',
    });
    const rows = applicationOutcomes(
      records,
      [],
      [acknowledgement, enquiry, invitation, pending],
    );
    expect(outcomeMetrics(rows)).toMatchObject({
      submitted: 3,
      responses: 2,
      meaningful: 1,
      interviews: 1,
      undated: 2,
      durationCount: 0,
    });
    expect(
      rows.find((row) => row.record.id === 'a')?.submittedDate,
    ).toBeUndefined();
    expect(rows.find((row) => row.record.id === 'b')?.submitted).toBe(false);
    expect(rows.find((row) => row.record.id === 'e')?.submitted).toBe(false);
  });
  it('excludes timing when an earlier confirmed meaningful message has no receipt date', () => {
    const records = [record('a', 'Interview', { dateApplied: '2025-01-01' })];
    const interview = event('a1', 'a', 'Applied', 'Interview', '2025-01-10');
    const earlier = makeEmail('a'.repeat(64), {
      category: 'under-review',
      suggestedStatus: 'Under review',
      receivedAt: undefined,
      importedAt: '2025-01-03T12:00:00.000Z',
      reviewedAt: '2025-01-03T12:00:00.000Z',
    });
    expect(
      outcomeMetrics(applicationOutcomes(records, [interview], [earlier])),
    ).toMatchObject({
      submitted: 1,
      meaningful: 1,
      interviews: 1,
      durationCount: 0,
    });
    expect(
      outcomeMetrics(applicationOutcomes(records, [interview], [])),
    ).toMatchObject({ durationCount: 1, medianDays: 9 });
  });
  it('keeps salary units separate and missing data out of distributions', () => {
    const records = [
      record('a', 'Saved', {
        salaryMin: 40000,
        salaryMax: 60000,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Annual',
        expectedSalary: 55000,
      }),
      record('b', 'Applied', {
        salaryMin: 25,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Hourly',
        expectedSalary: 5000,
        expectedSalaryCurrency: 'EUR',
        expectedSalaryPeriod: 'Monthly',
      }),
      record('c', 'Saved', { salaryMax: 100 }),
      record('d', 'Saved'),
      record('e', 'Saved', {
        salaryMin: 0,
        salaryCurrency: 'GBP',
        salaryPeriod: 'Annual',
      }),
    ];
    const result = salaryDistributions(records);
    expect(result).toMatchObject({
      missingAdvertised: 1,
      unknownAdvertisedUnits: 1,
      missingExpected: 3,
      unknownExpectedUnits: 0,
    });
    expect(result.groups).toEqual([
      { unit: 'EUR / Monthly', advertised: [], expected: [5000] },
      { unit: 'GBP / Annual', advertised: [50000, 0], expected: [55000] },
      { unit: 'GBP / Hourly', advertised: [25], expected: [] },
    ]);
    expect(
      salaryHistogram([0, 10, 20, 30]).reduce((sum, bin) => sum + bin.count, 0),
    ).toBe(4);
    expect(salaryHistogram([0, 0])).toEqual([{ lower: 0, upper: 0, count: 2 }]);
    expect(distribution(records, 'location')).toEqual([
      { label: 'Unknown', count: 5 },
    ]);
  });
});
describe('daily productivity and skills', () => {
  it('derives actionable queues using current status and real dates', () => {
    const records = [
      record('a', 'Applied', {
        followUpDate: '2025-01-01',
        interviewDate: '2025-01-04',
        assessmentDeadline: '2025-01-02',
      }),
      record('b', 'Rejected', {
        followUpDate: '2025-01-01',
        assessmentDeadline: '2025-01-01',
      }),
      record('c', 'Interview', { interviewDate: '2025-01-05' }),
      record('d', 'Interview', { interviewDate: '2024-12-10' }),
      record('e', 'Assessment', { assessmentDeadline: '2025-01-03' }),
      record('f', 'Saved', { fictional: true }),
      record('g', 'Interview'),
      record('h', 'Assessment'),
    ];
    expect(
      queueRecords(records, 'follow-ups', '2025-01-02').map((row) => row.id),
    ).toEqual(['a', 'b']);
    expect(
      queueRecords(records, 'interviews', '2025-01-02').map((row) => row.id),
    ).toEqual(['a', 'c', 'g']);
    expect(
      queueRecords(records, 'assessments', '2025-01-02').map((row) => row.id),
    ).toEqual(['a', 'e', 'h']);
    expect(
      dashboardQueues(records, [], false, '2025-01-02').queues.find(
        (group) => group.queue === 'saved',
      )?.records,
    ).toEqual([]);
  });
  it('normalises exact aliases, deduplicates per vacancy and matches only confirmed profile skills', () => {
    const records = [
      record('a', 'Saved', {
        requiredSkills: ['JS', 'JavaScript', 'React Native', 'C++'],
        desirableSkills: ['React.js', 'postgres'],
      }),
      record('b', 'Applied', { requiredSkills: ['React', 'PostgreSQL'] }),
    ];
    expect(skillFrequency(records)).toEqual(
      expect.arrayContaining([
        { skill: 'JavaScript', required: 1, desirable: 0, total: 1 },
        { skill: 'React', required: 1, desirable: 1, total: 2 },
        { skill: 'PostgreSQL', required: 1, desirable: 1, total: 2 },
      ]),
    );
    expect(
      uniqueSkills([
        'JS',
        'JavaScript',
        'Java',
        'C',
        'C++',
        'C#',
        'React Native',
        'React.js',
      ]),
    ).toEqual([
      'JavaScript',
      'Java',
      'C',
      'C++',
      'C#',
      'React Native',
      'React',
    ]);
    expect(normaliseSkill('k8s')).toBe('Kubernetes');
    expect(
      matchSkills(records[0]!, ['JavaScript', 'React', 'PostgreSQL']),
    ).toEqual({
      required: { matched: ['JavaScript'], missing: ['React Native', 'C++'] },
      desirable: { matched: ['React', 'PostgreSQL'], missing: [] },
    });
    expect(
      cvSkillMentions(
        'Used React Native, JavaScript, C++ and PostgreSQL. Learning AngularJS.',
      ),
    ).toEqual(['AngularJS', 'C++', 'JavaScript', 'PostgreSQL', 'React Native']);
  });
  it('recognises multilingual and wrapped CV mentions without collapsing distinct technologies', () => {
    const text =
      '熟悉Python和SQL，React\nNative、JavaScript、C++、C#、ASP.NET。 SQL Server. PostgreSQL.';
    expect(cvSkillMentions(text)).toEqual(
      expect.arrayContaining([
        'Python',
        'SQL',
        'SQL Server',
        'React Native',
        'JavaScript',
        'C++',
        'C#',
        'ASP.NET',
        'PostgreSQL',
      ]),
    );
    expect(cvSkillMentions(text)).not.toContain('React');
    expect(cvSkillMentions(text)).not.toContain('Java');
    expect(cvSkillMentions(text)).not.toContain('.NET');
    expect(cvSkillMentions('React Native '.repeat(3000))).toEqual([
      'React Native',
    ]);
    expect(isKnownTechnicalSkill('k8s')).toBe(true);
    expect(isKnownTechnicalSkill('Communication')).toBe(false);
  });
  it('round trips scheduling, expectation units and local productivity preferences', () => {
    const application = record('a', 'Interview', {
      interviewDate: '2025-02-03',
      assessmentDeadline: '2025-02-01',
      expectedSalary: 5500,
      expectedSalaryCurrency: 'EUR',
      expectedSalaryPeriod: 'Monthly',
    });
    expect(parseCsv(exportCsv([application])).applications).toEqual([
      application,
    ]);
    const backup = backupSchema.parse({
      version: 2,
      applications: [application],
      activities: [],
      emailMatches: [],
      preferences: {
        personalSkills: ['React'],
        savedFilters: [
          {
            id: 'one',
            name: 'Interviews',
            query: '',
            status: 'Interview',
            due: false,
            sort: 'updatedAt',
            descending: true,
          },
        ],
      },
    });
    expect(backup.version === 2 && backup.preferences.personalSkills).toEqual([
      'React',
    ]);
    expect(
      backup.version === 2 && backup.preferences.savedFilters[0]?.name,
    ).toBe('Interviews');
  });
});
