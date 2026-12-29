import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import Papa from 'papaparse';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CareerLensDatabase,
  IndexedDBApplicationRepository,
} from '../persistence/applicationRepository';
import {
  jobApplicationSchema,
  type JobApplication,
  type ApplicationActivity,
} from './application';
import {
  backupSchema,
  csvFields,
  csvTemplate,
  exportActivitiesCsv,
  exportCsv,
  normalizeCsvRows,
  parseBackup,
  parseCsv,
  parseCsvDocument,
  suggestMapping,
} from './portability';
import { buildCsvPlan } from './csvImport';
import { backupReminderDue } from './preferences';

const timestamp = '2026-01-02T12:00:00.000Z';
const fullRecord = jobApplicationSchema.parse({
  id: 'application-1',
  company: '北京科技, Ltd.',
  jobTitle: '开发工程师 "Senior"',
  jobUrl: 'https://example.test/jobs/1',
  jobReference: 'JOB-001',
  originalDescription: '第一行\nSecond line, "quoted"\r\n第三行',
  generatedSummary: '职位摘要',
  salaryMin: 35000,
  salaryMax: 45000,
  salaryCurrency: 'GBP',
  salaryPeriod: 'Annual',
  expectedSalaryCurrency: 'EUR',
  expectedSalaryPeriod: 'Monthly',
  interviewDate: '2025-05-12',
  assessmentDeadline: '2025-05-10',
  expectedSalary: 42000,
  location: '北京',
  workingArrangement: 'Hybrid',
  employmentType: 'Permanent',
  experienceLevel: 'Senior',
  requiredSkills: ['TypeScript', '中文, English'],
  desirableSkills: ['React'],
  visaSponsorship: 'Unknown',
  applicationSource: '招聘网站',
  deadline: '2026-02-01',
  dateApplied: '2026-01-02',
  status: 'Acknowledged',
  cvVersion: '中文 CV 1',
  recruiterContact: 'Recruiter <contact@example.test>',
  followUpDate: '2026-01-20',
  notes: '=not a formula\n"笔记"',
  tags: ['first, second', '中文'],
  createdAt: timestamp,
  updatedAt: timestamp,
  fictional: false,
});
const activity: ApplicationActivity = {
  id: 'activity-1',
  applicationId: fullRecord.id,
  type: 'status',
  previousStatus: 'Applied',
  newStatus: 'Acknowledged',
  description: '状态更新\n"Interview, soon"',
  source: 'manual',
  timestamp,
};
const normalize = (text: string) => {
  const doc = parseCsvDocument(text);
  return normalizeCsvRows(doc, suggestMapping(doc.columns), timestamp);
};

describe('CSV portability', () => {
  it('round-trips every supported field, Unicode, quoted commas and multiline text', () => {
    const deleted = { ...fullRecord, id: 'deleted', deletedAt: timestamp };
    const csv = exportCsv([fullRecord, deleted]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(parseCsv(csv).applications).toEqual([fullRecord, deleted]);
    const template = Papa.parse<string[]>(
      csvTemplate().replace(/^\uFEFF/, ''),
      { skipEmptyLines: true },
    ).data;
    expect(template).toEqual([['careerlensCsvVersion', ...csvFields]]);
    expect(
      Papa.parse<string[]>(
        exportActivitiesCsv([activity]).replace(/^\uFEFF/, ''),
        { header: true },
      ).data,
    ).toEqual([{ ...activity, emailReceivedAt: '' }]);
  });

  it('escapes risky spreadsheet cells and reverses only native CSV escaping', () => {
    const notes = [
      '=1+1',
      '+cmd',
      '-1+2',
      '@SUM(A1)',
      '\ttext',
      '\rtext',
      '\ntext',
      '  =formula',
      '＝公式',
      "'literal",
      "  'literal",
      'normal',
    ];
    const records = notes.map((note, index) => ({
      ...fullRecord,
      id: String(index),
      notes: note,
    }));
    const csv = exportCsv(records);
    const exported = Papa.parse<Record<string, string>>(
      csv.replace(/^\uFEFF/, ''),
      { header: true },
    ).data;
    for (const [index, note] of notes.entries())
      expect(exported[index]?.notes).toBe(
        note === 'normal' ? note : "'" + note,
      );
    expect(parseCsv(csv).applications).toEqual(records);
    expect(
      parseCsv("Company,Role,Notes\nAcme,Dev,'=literal").applications[0]?.notes,
    ).toBe("'=literal");
    expect(
      exportActivitiesCsv([{ ...activity, description: ' =formula' }]),
    ).toContain("' =formula");
  });

  it('suggests aliases, normalises data and supports manual mappings', () => {
    const document = parseCsvDocument(
      'Organisation,Position,Link,Date Submitted,Result,Minimum Salary,Currency,Extra\nAcme,Developer,https://example.test,31/01/2026,submitted,"35,000",gbp,private',
    );
    const mapping = suggestMapping(document.columns);
    expect(mapping).toMatchObject({
      company: 0,
      jobTitle: 1,
      jobUrl: 2,
      dateApplied: 3,
      status: 4,
      salaryMin: 5,
      salaryCurrency: 6,
    });
    const [row] = normalizeCsvRows(
      document,
      { ...mapping, notes: 7 },
      timestamp,
    );
    expect(row?.record).toMatchObject({
      company: 'Acme',
      jobTitle: 'Developer',
      dateApplied: '2026-01-31',
      status: 'Applied',
      salaryMin: 35000,
      salaryCurrency: 'GBP',
      notes: 'private',
    });
    expect(row?.errors).toEqual([]);
  });

  it('reports invalid files and rows without dropping valid rows', () => {
    expect(() => parseCsvDocument('')).toThrow();
    expect(() =>
      parseCsvDocument('company,jobTitle\n"unterminated,Dev'),
    ).toThrow();
    expect(() => parseCsvDocument('company,jobTitle')).toThrow();
    const rows = normalize(
      'Company,Role,Date Applied,Status,Salary Min,Salary Max\nAcme,Dev,2026-01-01,Applied,10,20\n,Dev,01/02/2026,Unknown,30,10\nAcme,Dev,2026-01-01',
    );
    expect(rows[0]?.errors).toEqual([]);
    expect(rows[1]?.errors.join(' ')).toMatch(/Ambiguous date/);
    expect(rows[1]?.errors.join(' ')).toMatch(/Company is required/);
    expect(rows[2]?.errors.join(' ')).toMatch(/differs from the header/);
    expect(() => parseCsv('Company,Role\n,Dev')).toThrow('Row 2');
    expect(
      normalize('careerlensCsvVersion,company,jobTitle\n9,A,B')[0]?.errors,
    ).toContain('Unsupported CareerLens CSV version.');
  });

  it('retains the original source during CSV updates and reindexes changed vacancy identities', () => {
    const existing = {
      ...fullRecord,
      company: 'Acme',
      jobTitle: 'Developer',
      jobReference: 'A1',
    };
    const rows = normalize(
      'id,Company,Role,Job Reference,Description,Notes\napplication-1,Newco,Engineer,B2,Replacement text,Updated\nnew-id,Newco,Engineer,B2,,Second update\nother-id,Acme,Developer,A1,,Different vacancy',
    );
    const plan = buildCsvPlan(rows, [existing], 'update', {}, timestamp);
    expect(plan.updated).toBe(2);
    expect(plan.added).toBe(1);
    expect(plan.changes[1]?.after.originalDescription).toBe(
      existing.originalDescription,
    );
    expect(plan.changes[1]?.after.notes).toBe('Second update');
    expect(plan.rows[2]?.candidates).toEqual([]);
  });

  it('requires review for weak matches and supports all duplicate choices including same-file matches', () => {
    const existing = [
      { ...fullRecord, company: 'Acme', jobTitle: 'Dev', jobReference: 'A1' },
    ];
    const rows = normalize(
      'Company,Role,Job Reference,Notes\nAcme,Dev,A2,New role\nAcme,Dev,A2,Second row',
    );
    expect(buildCsvPlan(rows, existing, 'review', {}).unresolved).toBe(2);
    expect(buildCsvPlan(rows, existing, 'update', {}).unresolved).toBe(2);
    expect(buildCsvPlan(rows, existing, 'skip', {}).skipped).toBe(2);
    const separately = buildCsvPlan(rows, existing, 'separate', {});
    expect(separately.added).toBe(2);
    expect(separately.rows[1]?.candidates).toHaveLength(2);
    const reviewed = buildCsvPlan(rows, existing, 'review', {
      2: 'separate',
      3: 'skip',
    });
    expect(reviewed.added).toBe(1);
    expect(reviewed.skipped).toBe(1);
    const strong = normalize(
      'Company,Role,Job Reference,Notes\nAcme,Dev,A1,Updated',
    );
    const updated = buildCsvPlan(strong, existing, 'update', {}, timestamp);
    expect(updated.updated).toBe(1);
    expect(updated.changes[0]?.after).toMatchObject({
      id: fullRecord.id,
      notes: 'Updated',
      salaryMin: fullRecord.salaryMin,
      status: fullRecord.status,
      createdAt: timestamp,
    });
    expect(updated.changes[0]?.activity.applicationId).toBe(fullRecord.id);
  });

  it('does not treat a conflicting CSV ID as a new record unless separate import is chosen', () => {
    const rows = normalize(exportCsv([{ ...fullRecord, notes: 'new' }]));
    const plan = buildCsvPlan(rows, [fullRecord], 'review', {});
    expect(plan.unresolved).toBe(1);
    const separate = buildCsvPlan(rows, [fullRecord], 'separate', {});
    expect(separate.changes[0]?.after.id).not.toBe(fullRecord.id);
  });
});

describe('transactional backup and import', () => {
  let db: CareerLensDatabase;
  let repository: IndexedDBApplicationRepository;
  beforeEach(() => {
    db = new CareerLensDatabase('portability-test-' + crypto.randomUUID());
    repository = new IndexedDBApplicationRepository(db);
  });
  afterEach(async () => {
    await db.delete();
  });
  const backup = () =>
    backupSchema.parse({
      version: 2,
      applications: [
        fullRecord,
        { ...fullRecord, id: 'deleted', deletedAt: timestamp },
      ],
      activities: [activity],
      preferences: {
        theme: 'dark',
        backupReminderDays: 7,
        lastBackupAt: timestamp,
        reminderStartedAt: timestamp,
      },
      emailMatches: [
        {
          id: 'match-1',
          applicationId: fullRecord.id,
          decision: 'confirmed',
          matchedAt: timestamp,
          confidence: 0.8,
        },
      ],
    });

  it('restores complete JSON into another browser database and retains all relationships and preferences', async () => {
    const source = backup();
    await repository.restoreBackup(source, 'replace');
    const snapshot = await repository.snapshot();
    const json = JSON.stringify(
      backupSchema.parse({ version: 2, ...snapshot }),
    );
    const other = new CareerLensDatabase(
      'portability-other-' + crypto.randomUUID(),
    );
    const target = new IndexedDBApplicationRepository(other);
    try {
      await target.restoreBackup(parseBackup(json), 'merge', true);
      expect(await target.snapshot()).toEqual(snapshot);
      expect((await target.activities(fullRecord.id))[0]).toEqual(activity);
      expect((await target.preferences()).theme).toBe('dark');
      expect(
        backupReminderDue(
          await target.preferences(),
          new Date('2026-01-10T12:00:00.000Z'),
        ),
      ).toBe(true);
    } finally {
      await other.delete();
    }
  });

  it('strips unsupported credential and raw-mailbox fields at every export boundary', () => {
    const unsafe = {
      ...backup(),
      apiKey: 'root-secret',
      oauthToken: 'token-secret',
      password: 'password-secret',
      applications: [
        {
          ...fullRecord,
          apiKey: 'nested-secret',
          password: 'nested-password',
          rawMailbox: 'mail-secret',
        },
      ],
      activities: [{ ...activity, oauthToken: 'activity-secret' }],
      preferences: {
        theme: 'dark',
        backupReminderDays: 7,
        authenticationState: 'auth-secret',
      },
      emailMatches: [
        {
          id: 'match-1',
          applicationId: fullRecord.id,
          matchedAt: timestamp,
          decision: 'confirmed',
          rawMailbox: 'raw-secret',
          oauthToken: 'email-secret',
        },
      ],
    };
    expect(JSON.stringify(backupSchema.parse(unsafe))).not.toContain('secret');
    expect(JSON.stringify(backupSchema.parse(unsafe))).not.toContain(
      'nested-password',
    );
    expect(exportCsv(unsafe.applications)).not.toContain('secret');
    expect(exportActivitiesCsv(unsafe.activities)).not.toContain('secret');
  });

  it('strips recognizable credentials from structured job URLs in CSV and JSON', () => {
    const unsafe = {
      ...fullRecord,
      jobUrl:
        'https://user:password@example.test/jobs/1?jobId=123&access_token=secret#access_token=fragment-secret',
    };
    const expected = 'https://example.test/jobs/1?jobId=123';
    expect(parseCsv(exportCsv([unsafe])).applications[0]?.jobUrl).toBe(
      expected,
    );
    expect(
      backupSchema.parse({ version: 1, applications: [unsafe], activities: [] })
        .applications[0]?.jobUrl,
    ).toBe(expected);
    expect(exportCsv([unsafe])).not.toContain('secret');
  });

  it('validates unsupported versions, duplicate IDs and orphaned history before touching existing data', async () => {
    await repository.restoreBackup(backup(), 'replace');
    const before = await repository.snapshot();
    expect(() => parseBackup('{"version":99}')).toThrow(
      'Unsupported backup version',
    );
    expect(() => parseBackup('bad JSON')).toThrow();
    const invalid = { ...backup(), applications: [fullRecord, fullRecord] };
    await expect(
      repository.restoreBackup(invalid, 'replace'),
    ).rejects.toThrow();
    expect(() =>
      backupSchema.parse({
        ...backup(),
        activities: [{ ...activity, applicationId: 'unknown' }],
      }),
    ).toThrow();
    expect(() =>
      backupSchema.parse({
        ...backup(),
        emailMatches: [
          {
            id: 'match-1',
            applicationId: 'unknown',
            matchedAt: timestamp,
            decision: 'confirmed',
          },
        ],
      }),
    ).toThrow();
    expect(await repository.snapshot()).toEqual(before);
  });

  it('merges without overwriting conflicts and restores missing history for identical records', async () => {
    await repository.restoreBackup(
      { version: 1, applications: [fullRecord], activities: [] },
      'merge',
    );
    const result = await repository.restoreBackup(backup(), 'merge');
    expect(result).toMatchObject({
      added: 1,
      skipped: 1,
      activitiesAdded: 1,
      matchesAdded: 1,
    });
    const before = await repository.snapshot();
    const conflicting = { ...fullRecord, notes: 'different notes' };
    expect(
      (
        await repository.restoreBackup(
          { version: 1, applications: [conflicting], activities: [activity] },
          'merge',
        )
      ).conflicts,
    ).toBe(1);
    expect(await repository.snapshot()).toEqual(before);
  });

  it('rolls back replacement even after existing tables have been cleared', async () => {
    await repository.restoreBackup(backup(), 'replace');
    const before = await repository.snapshot();
    vi.spyOn(db.activities, 'bulkAdd').mockRejectedValueOnce(
      new Error('Injected storage failure'),
    );
    const replacement = {
      version: 1 as const,
      applications: [{ ...fullRecord, id: 'new' }],
      activities: [],
    };
    await expect(
      repository.restoreBackup(replacement, 'replace'),
    ).rejects.toThrow('Injected storage failure');
    expect(await repository.snapshot()).toEqual(before);
    await repository.restoreBackup(replacement, 'replace');
    expect((await repository.list()).map((record) => record.id)).toEqual([
      'new',
    ]);
  });

  it('rolls back merge and CSV changes on transaction failure and retries successfully', async () => {
    await repository.restoreBackup(
      { version: 1, applications: [fullRecord], activities: [activity] },
      'replace',
    );
    const before = await repository.snapshot();
    const second = { ...fullRecord, id: 'second', jobReference: 'JOB-002' };
    await expect(
      repository.restoreBackup(
        {
          version: 1,
          applications: [second],
          activities: [{ ...activity, applicationId: second.id }],
        },
        'merge',
      ),
    ).rejects.toThrow('Activity ID conflict');
    expect(await repository.snapshot()).toEqual(before);
    const rows = normalize(
      'Company,Role,Job Reference\nNew,Developer,1\nAnother,Designer,2',
    );
    const plan = buildCsvPlan(rows, before.applications, 'review', {});
    const changes = plan.changes.map((change, index) =>
      index === 1
        ? { ...change, activity: { ...change.activity, id: activity.id } }
        : change,
    );
    await expect(
      repository.commit(changes, before.applications),
    ).rejects.toThrow();
    expect(await repository.snapshot()).toEqual(before);
    await repository.commit(plan.changes, before.applications);
    expect(await repository.list()).toHaveLength(3);
    await expect(
      repository.commit(plan.changes, before.applications),
    ).rejects.toThrow('since the import preview');
  });

  it('removes authentication values from legacy vacancy URLs without changing descriptions or history', async () => {
    const name = 'credential-migration-' + crypto.randomUUID();
    const legacy = new Dexie(name);
    legacy.version(1).stores({
      applications: 'id, status, company, updatedAt, followUpDate',
      activities: 'id, applicationId, timestamp',
    });
    legacy
      .version(2)
      .stores({ preferences: 'id', emailMatches: 'id, applicationId' });
    legacy.version(3).stores({
      emailUpdates:
        'id, &providerKey, fingerprint, threadKey, state, applicationId',
    });
    await legacy.table<JobApplication>('applications').add({
      ...fullRecord,
      jobUrl: 'https://user:pass@example.test/jobs/1?jobId=123&api_key=secret',
    });
    await legacy.table<ApplicationActivity>('activities').add(activity);
    legacy.close();
    const migrated = new CareerLensDatabase(name);
    try {
      const upgraded = new IndexedDBApplicationRepository(migrated);
      const expected = {
        ...fullRecord,
        jobUrl: 'https://example.test/jobs/1?jobId=123',
      };
      expect(await upgraded.list()).toEqual([expected]);
      expect(await migrated.applications.get(fullRecord.id)).toEqual(expected);
      expect(await upgraded.activities(fullRecord.id)).toEqual([activity]);
    } finally {
      await migrated.delete();
    }
  });

  it('preserves existing version-one database records through additive migration', async () => {
    const name = 'portability-migration-' + crypto.randomUUID();
    const old = new Dexie(name);
    old.version(1).stores({
      applications: 'id, status, company, updatedAt, followUpDate',
      activities: 'id, applicationId, timestamp',
    });
    await old.table<JobApplication>('applications').add(fullRecord);
    await old.table<ApplicationActivity>('activities').add(activity);
    old.close();
    const migrated = new CareerLensDatabase(name);
    try {
      const upgraded = new IndexedDBApplicationRepository(migrated);
      expect(await upgraded.list()).toEqual([fullRecord]);
      expect(await upgraded.activities(fullRecord.id)).toEqual([activity]);
      expect((await upgraded.preferences()).theme).toBe('light');
      expect((await upgraded.snapshot()).emailMatches).toEqual([]);
    } finally {
      await migrated.delete();
    }
  });
});
