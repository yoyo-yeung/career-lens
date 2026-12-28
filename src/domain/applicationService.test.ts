import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CareerLensDatabase,
  IndexedDBApplicationRepository,
} from '../persistence/applicationRepository';
import {
  applicationInputSchema,
  duplicates,
  queryApplications,
} from './application';
import { ApplicationService } from './applicationService';
import { backupSchema, exportCsv, parseCsv } from './portability';

describe('local application tracking', () => {
  let db: CareerLensDatabase;
  let repository: IndexedDBApplicationRepository;
  let service: ApplicationService;
  beforeEach(() => {
    db = new CareerLensDatabase('careerlens-test-' + crypto.randomUUID());
    repository = new IndexedDBApplicationRepository(db);
    service = new ApplicationService(repository);
  });
  afterEach(async () => {
    await db.delete();
  });

  it('creates, edits, persists, deletes and restores applications with history', async () => {
    const [created] = await service.create({
      company: 'Acme',
      jobTitle: 'Developer',
      notes: 'Original notes',
    });
    const before = created!.after;
    await service.edit(before, {
      ...before,
      notes: 'New notes',
      tags: ['React'],
    });
    db.close();
    await db.open();
    const [edited] = await service.list();
    expect(edited?.notes).toBe('New notes');
    expect(edited?.tags).toEqual(['React']);
    const deletion = await service.delete(edited!);
    expect(
      queryApplications(await service.list(), '', '', 'company', false),
    ).toEqual([]);
    await service.undo(deletion);
    expect((await service.list())[0]?.deletedAt).toBeUndefined();
    expect(
      (await service.activities(before.id)).map((event) => event.type),
    ).toEqual(expect.arrayContaining(['created', 'edited', 'deleted', 'undo']));
  });

  it('supports arbitrary status changes, bulk changes and undo', async () => {
    await service.create({
      company: 'A',
      jobTitle: 'Engineering',
      status: 'Rejected',
    });
    await service.create({ company: 'B', jobTitle: 'Design', status: 'Saved' });
    const receipt = await service.setStatus(await service.list(), 'Offer');
    expect((await service.list()).map((record) => record.status)).toEqual([
      'Offer',
      'Offer',
    ]);
    for (const change of receipt) {
      expect(await service.activities(change.after.id)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'status',
            previousStatus: change.before?.status,
            newStatus: 'Offer',
          }),
        ]),
      );
    }
    await service.undo(receipt);
    expect(
      (await service.list()).map((record) => record.status).sort(),
    ).toEqual(['Rejected', 'Saved']);
  });

  it('rolls back the entire transaction if activity insertion fails', async () => {
    const [first] = await service.create({ company: 'A', jobTitle: 'Dev' });
    const [second] = await service.create({ company: 'B', jobTitle: 'Dev' });
    const existing = (await service.activities(second!.after.id))[0]!;
    await expect(
      repository.commit([
        {
          before: first!.after,
          after: { ...first!.after, status: 'Applied' },
          activity: {
            ...existing,
            id: crypto.randomUUID(),
            applicationId: first!.after.id,
          },
        },
        {
          before: second!.after,
          after: { ...second!.after, status: 'Applied' },
          activity: existing,
        },
      ]),
    ).rejects.toThrow();
    expect(
      (await service.list()).every((record) => record.status === 'Saved'),
    ).toBe(true);
    expect(await service.activities(first!.after.id)).toHaveLength(1);
  });

  it('rejects stale modifications without deleting or replacing current records', async () => {
    const [first] = await service.create({ company: 'A', jobTitle: 'Dev' });
    await service.setStatus([first!.after], 'Interview');
    await expect(service.delete(first!.after)).rejects.toThrow('changed');
    expect((await service.list())[0]?.status).toBe('Interview');
  });

  it('validates missing fields, salaries and unsafe URLs', () => {
    expect(
      applicationInputSchema.safeParse({ company: '', jobTitle: 'Dev' })
        .success,
    ).toBe(false);
    expect(
      applicationInputSchema.safeParse({
        company: 'A',
        jobTitle: 'Dev',
        salaryMin: 10,
        salaryMax: 5,
      }).success,
    ).toBe(false);
    expect(
      applicationInputSchema.safeParse({
        company: 'A',
        jobTitle: 'Dev',
        jobUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
    expect(
      applicationInputSchema.parse({ company: 'A', jobTitle: 'Dev' }).salaryMin,
    ).toBeUndefined();
  });

  it('filters, sorts, searches and identifies potential duplicates', async () => {
    await service.create({
      company: 'Zulu',
      jobTitle: 'Developer',
      tags: ['React'],
      followUpDate: '2025-01-01',
    });
    await service.create({
      company: 'Alpha',
      jobTitle: 'Designer',
      status: 'Applied',
    });
    const records = await service.list();
    expect(
      queryApplications(records, '', '', 'company', false).map(
        (record) => record.company,
      ),
    ).toEqual(['Alpha', 'Zulu']);
    expect(
      queryApplications(
        records,
        'react',
        'Saved',
        'company',
        false,
        true,
        '2025-01-02',
      ),
    ).toHaveLength(1);
    expect(
      queryApplications(records, 'react', 'Applied', 'company', false),
    ).toHaveLength(0);
    expect(
      duplicates({ company: '  ZULU ', jobTitle: 'developer' }, records),
    ).toHaveLength(1);
    expect(
      duplicates(
        { company: 'Zulu', jobTitle: 'Developer' },
        records,
        records.find((record) => record.company === 'Zulu')?.id,
      ),
    ).toHaveLength(0);
  });

  it('loads fictional data idempotently and preserves existing data', async () => {
    await service.create({ company: 'Real', jobTitle: 'Dev' });
    expect(await service.loadDemo()).toBe(4);
    expect(await service.loadDemo()).toBe(0);
    expect(
      (await service.list()).filter((record) => record.fictional),
    ).toHaveLength(4);
    expect(
      (await service.list()).some((record) => record.company === 'Real'),
    ).toBe(true);
  });

  it('validates backups, preserves activities and escapes spreadsheet formulae', async () => {
    await service.create({ company: '=1+1', jobTitle: 'Dev', tags: ['React'] });
    const snapshot = await repository.snapshot();
    const backup = backupSchema.parse({ version: 1, ...snapshot });
    expect(
      await repository.importRecords(backup.applications, backup.activities),
    ).toBe(0);
    expect(backupSchema.safeParse({ version: 99, ...snapshot }).success).toBe(
      false,
    );
    expect(exportCsv(snapshot.applications)).toContain("'=1+1");
    expect(
      parseCsv(exportCsv(snapshot.applications)).applications[0]?.tags,
    ).toEqual(['React']);
  });
});
