import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CareerLensDatabase,
  IndexedDBApplicationRepository,
} from '../../persistence/applicationRepository';
import { backupSchema } from '../portability';
import { applicationOutcomes } from '../analytics';
import { ApplicationService } from '../applicationService';
import { EmailClassifier } from './classifier';
import { ApplicationMatchingService } from './matching';
import { parseEml } from './eml';
import {
  emailCategories,
  emailMessageSchema,
  messageKeys,
  type EmailUpdate,
} from './models';
import { EmailReviewService } from './reviewService';
import {
  demoEmailApplications,
  demoEmailActivities,
  emailFixtures,
  duplicateEmailFixture,
} from './fixtures';

const fixture = (id: string) => emailFixtures.find((item) => item.id === id)!;
const classifier = new EmailClassifier();
const matcher = new ApplicationMatchingService();
const backend = 'email-demo-aster-backend';
const frontend = 'email-demo-aster-frontend';
const designer = 'email-demo-birch-design';

describe('labelled recruitment email evaluation', () => {
  it('measures classification precision, recall and matching accuracy on labelled fictional fixtures', async () => {
    vi.stubGlobal('crypto', webcrypto);
    try {
      const counts = new Map(
        emailCategories.map((category) => [category, { tp: 0, fp: 0, fn: 0 }]),
      );
      let topCorrect = 0,
        topTotal = 0,
        ambiguityCorrect = 0,
        ambiguityTotal = 0,
        unmatchedCorrect = 0,
        unmatchedTotal = 0,
        exactCorrect = 0;
      const classificationErrors: string[] = [],
        matchingErrors: string[] = [];
      const previous: EmailUpdate[] = [];
      const thread = await messageKeys(fixture('ack-1').message);
      // Establish a prior confirmed conversation for the separately labelled
      // thread-only fixture without changing the application fixture values.
      previous.push({
        id: thread.id,
        fingerprint: thread.fingerprint,
        providerKey: thread.providerKey,
        threadKey: thread.threadKey,
        category: 'acknowledgement',
        classificationEvidence: [],
        candidates: [],
        ambiguous: false,
        fictional: true,
        state: 'confirmed',
        applicationId: backend,
        activityId: 'fictional-history',
        reviewedAt: '2026-01-03T13:00:00.000Z',
        importedAt: '2026-01-03T13:00:00.000Z',
      });
      for (const item of emailFixtures) {
        const prediction = classifier.classify(item.message).category;
        if (prediction === item.expectedCategory) {
          counts.get(prediction)!.tp++;
          exactCorrect++;
        } else {
          counts.get(prediction)!.fp++;
          counts.get(item.expectedCategory)!.fn++;
          classificationErrors.push(
            item.id +
              ': expected ' +
              item.expectedCategory +
              ', got ' +
              prediction,
          );
        }
        const key = await messageKeys(item.message);
        const result =
          prediction === 'unrelated'
            ? { candidates: [], ambiguous: false }
            : matcher.match(
                item.message,
                demoEmailApplications,
                previous,
                key.threadKey,
              );
        if (item.expectedMatch === 'ambiguous') {
          ambiguityTotal++;
          if (result.ambiguous && !result.recommendedApplicationId)
            ambiguityCorrect++;
          else matchingErrors.push(item.id + ': expected ambiguity');
        } else if (item.expectedMatch === 'unmatched') {
          unmatchedTotal++;
          if (!result.candidates.length) unmatchedCorrect++;
          else matchingErrors.push(item.id + ': expected unmatched');
        } else {
          topTotal++;
          if (result.candidates[0]?.applicationId === item.expectedMatch)
            topCorrect++;
          else
            matchingErrors.push(
              item.id +
                ': expected ' +
                item.expectedMatch +
                ', got ' +
                result.candidates[0]?.applicationId,
            );
        }
      }
      const metrics = [...counts.entries()].map(([category, count]) => ({
        category,
        support: count.tp + count.fn,
        precision: count.tp + count.fp ? count.tp / (count.tp + count.fp) : 0,
        recall: count.tp + count.fn ? count.tp / (count.tp + count.fn) : 0,
      }));
      const scored = metrics.filter((metric) => metric.support > 0);
      const report = {
        fixtures: emailFixtures.length,
        correct: exactCorrect,
        microPrecision: exactCorrect / emailFixtures.length,
        microRecall: exactCorrect / emailFixtures.length,
        macroPrecision:
          scored.reduce((sum, metric) => sum + metric.precision, 0) /
          scored.length,
        macroRecall:
          scored.reduce((sum, metric) => sum + metric.recall, 0) /
          scored.length,
        top1: { correct: topCorrect, total: topTotal },
        ambiguity: { correct: ambiguityCorrect, total: ambiguityTotal },
        unmatched: { correct: unmatchedCorrect, total: unmatchedTotal },
        perCategory: metrics,
        classificationErrors,
        matchingErrors,
      };
      console.log(
        'Fictional email evaluation',
        JSON.stringify(report, null, 2),
      );
      expect(classificationErrors).toEqual([]);
      expect(matchingErrors).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('treats negation, misleading offers and quoted previous messages conservatively', () => {
    const classify = (subject: string, content: string) =>
      classifier.classify(emailMessageSchema.parse({ subject, content }))
        .category;
    expect(
      classify(
        'Recruitment update',
        'We have not received your application. Please check the submission.',
      ),
    ).toBe('general-recruitment');
    expect(
      classify('Your interview', 'We are unable to offer you the position.'),
    ).toBe('rejection');
    expect(
      classify('Shop offer', 'We are pleased to offer you a voucher.'),
    ).toBe('unrelated');
    expect(
      classify(
        'Re: Interview invitation',
        'Unfortunately we will not be proceeding with your application.\nOn Monday Lee wrote:\n> Interview invitation',
      ),
    ).toBe('rejection');
    expect(
      classify(
        'Recruitment enquiry',
        'We have not decided whether we will hire you.',
      ),
    ).toBe('uncertain');
  });

  it('does not treat negated current text as positive old-subject evidence', () => {
    const classify = (subject: string, content: string) =>
      classifier.classify(emailMessageSchema.parse({ subject, content }))
        .category;
    expect(
      classify(
        'Application received',
        'We have not received your application.',
      ),
    ).toBe('general-recruitment');
    expect(
      classify(
        'Application update',
        'Your application for the analyst role is not under review.',
      ),
    ).toBe('general-recruitment');
    expect(
      classify('Application unsuccessful', 'Thank you for your application.'),
    ).toBe('rejection');
    expect(
      classify(
        'Assessment invitation',
        'No assessment is required for your application.',
      ),
    ).toBe('general-recruitment');
  });

  it('recognises receipt confirmations with future review language and avoids speculative offers', () => {
    const result = classifier.classify(
      emailMessageSchema.parse({
        subject: 'We have your application! Fictional Employer',
        content:
          'Thank you for your interest in our Software Engineer position! Over the coming days our team will carefully review your application. We may contact you with next steps. Thank you again for your application and patience.',
      }),
    );
    expect(result).toMatchObject({
      category: 'acknowledgement',
      suggestedStatus: 'Acknowledged',
    });
    expect(
      classifier.classify(
        emailMessageSchema.parse({
          subject: 'Application confirmation',
          content:
            'Thank you for applying. If successful, you will receive a formal job offer after the interview.',
        }),
      ).category,
    ).toBe('acknowledgement');
    expect(
      classifier.classify(
        emailMessageSchema.parse({
          subject: 'Employment decision',
          content:
            'After your interview, we are delighted to offer you the Software Engineer position.',
        }),
      ).category,
    ).toBe('offer');
  });

  it('recognises an offered interview as an invitation without suggesting employment offer', () => {
    const result = classifier.classify(
      emailMessageSchema.parse({
        subject: 'Application update',
        content:
          'We are pleased to offer you an interview for the Software Engineer position.',
      }),
    );
    expect(result).toMatchObject({
      category: 'interview-invitation',
      suggestedStatus: 'Interview',
    });
  });

  it('returns ranked supporting/conflicting evidence and no confidence probability', () => {
    const result = matcher.match(
      fixture('ack-1').message,
      demoEmailApplications,
    );
    expect(result.recommendedApplicationId).toBe(backend);
    expect(result.candidates[0]?.supportingEvidence.join(' ')).toContain(
      'Exact job reference',
    );
    const alternative = result.candidates.find(
      (candidate) => candidate.applicationId === 'email-demo-aster-backend-2',
    );
    expect(alternative?.conflictingEvidence.join(' ')).toContain(
      'different job reference',
    );
    expect(result.candidates[0]).not.toHaveProperty('confidence');
    const agency = matcher.match(
      fixture('agency-1').message,
      demoEmailApplications,
    );
    expect(agency.candidates[0]?.supportingEvidence.join(' ')).toContain(
      'recruiter or agency contact',
    );
  });
});

describe('safe email file import', () => {
  it('parses MIME alternatives, coded headers, provider/thread IDs and ignores attachments', () => {
    const input = [
      'From: =?UTF-8?Q?Recruiter_=E6=8B=9B=E8=81=98?= <jobs@example.test>',
      'Subject: =?UTF-8?B?5bqU6IGY56Gu6K6k?=',
      'Date: Mon, 05 Jan 2026 12:00:00 +0000',
      'Message-ID: <message-2@example.test>',
      'References: <root@example.test> <message-1@example.test>',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="outer"',
      '',
      '--outer',
      'Content-Type: multipart/alternative; boundary="inner"',
      '',
      '--inner',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Thank you for applying. =E4=B8=AD=E6=96=87',
      '--inner',
      'Content-Type: text/html',
      '',
      '<p>HTML alternative should not be duplicated</p><img src="https://tracker.example.test/pixel">',
      '--inner--',
      '--outer',
      'Content-Type: text/plain; name="private.txt"',
      'Content-Disposition: attachment; filename="private.txt"',
      'Content-Transfer-Encoding: base64',
      '',
      'cHJpdmF0ZS1hdHRhY2htZW50',
      '--outer--',
    ].join('\r\n');
    const message = parseEml(input);
    expect(message.sender).toContain('招聘');
    expect(message.subject).toBe('应聘确认');
    expect(message.providerMessageId).toBe('<message-2@example.test>');
    expect(message.threadId).toBe('<root@example.test>');
    expect(message.receivedAt).toBe('2026-01-05T12:00:00.000Z');
    expect(message.content).toContain('中文');
    expect(message.content).not.toContain('HTML alternative');
    expect(message.content).not.toContain('private-attachment');
  });

  it('extracts HTML text inertly and rejects malformed input', () => {
    const message = parseEml(
      'Subject: Interview invitation\r\nFrom: jobs@example.test\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>We invite you to an interview.</p><img src="https://example.test/pixel" onerror="alert(1)"><script>window.executed = true;</script>',
    );
    expect(message.content).toContain('We invite you to an interview.');
    expect(message.content).not.toContain('window.executed');
    expect(message.content).not.toContain('https://example.test/pixel');
    expect(document.querySelector('img')).toBeNull();
    expect(() => parseEml('not an email')).toThrow('recognizable email header');
    expect(() => parseEml(new Uint8Array(8 * 1024 * 1024 + 1))).toThrow('8 MB');
  });
});

describe('transactional email review', () => {
  let db: CareerLensDatabase;
  let repository: IndexedDBApplicationRepository;
  let service: EmailReviewService;
  beforeEach(async () => {
    vi.stubGlobal('crypto', webcrypto);
    db = new CareerLensDatabase('email-review-test-' + crypto.randomUUID());
    repository = new IndexedDBApplicationRepository(db);
    service = new EmailReviewService(repository);
    await repository.importRecords(demoEmailApplications, demoEmailActivities);
  });
  afterEach(async () => {
    await db.delete();
    vi.unstubAllGlobals();
  });

  it('isolates fictional email reviews from real applications', async () => {
    const [created] = await new ApplicationService(repository).create({
      company: 'Aster Bridge',
      jobTitle: 'Backend Engineer',
      jobReference: 'AB-101',
      status: 'Applied',
    });
    const suggestion = await service.importMessage(fixture('ack-1').message);
    expect(
      suggestion.update.candidates.map((candidate) => candidate.applicationId),
    ).not.toContain(created!.after.id);
    await expect(
      service.confirm(suggestion.update.id, {
        action: 'existing',
        applicationId: created!.after.id,
        status: 'Acknowledged',
      }),
    ).rejects.toThrow('Choose a fictional application');
    expect(
      (await repository.list()).find(
        (record) => record.id === created!.after.id,
      )?.status,
    ).toBe('Applied');
    expect(
      (await repository.emailUpdates()).find(
        (update) => update.id === suggestion.update.id,
      )?.state,
    ).toBe('pending');
  });

  it('stages without modifying status, deduplicates, confirms explicitly and stores no raw email content', async () => {
    const input = fixture('ack-1').message;
    const before = await repository.list();
    const imported = await service.importMessage(input);
    expect(imported.update.state).toBe('pending');
    expect(await repository.list()).toEqual(before);
    expect(
      (await service.importMessage(duplicateEmailFixture.message)).duplicate,
    ).toBe(true);
    expect(
      (
        await service.importMessage({
          ...input,
          subject: 'changed header',
          content: 'changed body',
        })
      ).duplicate,
    ).toBe(true);
    const confirmed = await service.confirm(imported.update.id, {
      action: 'existing',
      applicationId: backend,
      status: 'Acknowledged',
    });
    expect(confirmed.state).toBe('confirmed');
    expect(
      (await repository.list()).find((record) => record.id === backend)?.status,
    ).toBe('Acknowledged');
    expect(await repository.activities(backend)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'email-update',
          source: 'email',
          previousStatus: 'Applied',
          newStatus: 'Acknowledged',
          emailReceivedAt: input.receivedAt,
        }),
      ]),
    );
    await expect(
      service.confirm(imported.update.id, {
        action: 'existing',
        applicationId: backend,
        status: 'Interview',
      }),
    ).rejects.toThrow('already been reviewed');
    const snapshot = await repository.snapshot();
    const json = JSON.stringify(
      backupSchema.parse({ version: 2, ...snapshot }),
    );
    expect(json).not.toContain(input.content);
    expect(json).not.toContain(input.subject);
    expect(json).not.toContain(input.providerMessageId);
    expect(json).not.toContain(input.sender);
    expect(snapshot.emailMatches).toEqual([
      expect.objectContaining({
        applicationId: backend,
        decision: 'confirmed',
      }),
    ]);
    const thread = await service.importMessage(fixture('thread-1').message);
    expect(thread.update.recommendedApplicationId).toBe(backend);
  });

  it('deduplicates copies without conflating identical content from distinct provider messages', async () => {
    const original = fixture('ack-1').message;
    const first = await service.importMessage(original);
    const pasted = await service.importMessage({
      ...original,
      providerMessageId: undefined,
      threadId: undefined,
      source: 'paste',
    });
    expect(pasted.duplicate).toBe(true);
    expect(pasted.update.id).toBe(first.update.id);
    const separate = await service.importMessage({
      ...original,
      providerMessageId: '<another-message@fictional.example>',
    });
    expect(separate.duplicate).toBe(false);
    expect(separate.update.id).not.toBe(first.update.id);
  });

  it('enriches a pasted duplicate with identifiers from a later file without applying a change', async () => {
    const original = fixture('ack-1').message;
    const pasted = await service.importMessage({
      ...original,
      providerMessageId: undefined,
      threadId: undefined,
      receivedAt: undefined,
      source: 'paste',
    });
    const file = await service.importMessage(original);
    expect(file.duplicate).toBe(true);
    expect(file.update.id).toBe(pasted.update.id);
    expect(file.update.providerKey).toBeTruthy();
    expect(file.update.threadKey).toBeTruthy();
    expect(file.update.receivedAt).toBe(original.receivedAt);
    expect(file.update.state).toBe('pending');
    expect(
      (await repository.list()).find((record) => record.id === backend)?.status,
    ).toBe('Applied');
    await service.confirm(file.update.id, {
      action: 'existing',
      applicationId: backend,
      status: 'Acknowledged',
    });
    expect(
      (await service.importMessage(fixture('thread-1').message)).update
        .recommendedApplicationId,
    ).toBe(backend);
  });

  it('refreshes an incorrect pending offer suggestion on reimport without changing application status', async () => {
    const input = {
      subject: 'We have your application!',
      content:
        'Thank you again for your application. Our talent team will review your application for Backend Engineer. Job reference: AB-101.',
      sender: 'jobs@asterbridge.example',
      receivedAt: '2026-01-05T12:00:00.000Z',
    };
    const initial = await service.importMessage(input);
    await db.emailUpdates.put({
      ...initial.update,
      category: 'offer',
      suggestedStatus: 'Offer',
      classificationEvidence: ['Old classification'],
    });
    const refreshed = await service.importMessage(input);
    expect(refreshed.duplicate).toBe(true);
    expect(refreshed.update).toMatchObject({
      id: initial.update.id,
      state: 'pending',
      category: 'acknowledgement',
      suggestedStatus: 'Acknowledged',
    });
    expect(
      (await service.list()).filter(
        (update) => update.id === initial.update.id,
      ),
    ).toHaveLength(1);
    expect(
      (await repository.list()).find((record) => record.id === backend)?.status,
    ).toBe('Applied');
    await service.confirm(initial.update.id, {
      action: 'existing',
      applicationId: backend,
      status: 'Acknowledged',
    });
    const duplicate = await service.importMessage(input);
    expect(duplicate.update.state).toBe('confirmed');
    expect(duplicate.update.appliedStatus).toBe('Acknowledged');
  });

  it('requires clarification, permits edited decisions and dismisses without changing applications', async () => {
    const ambiguous = await service.importMessage(
      fixture('ambiguous-1').message,
    );
    expect(ambiguous.update.ambiguous).toBe(true);
    expect(ambiguous.update.recommendedApplicationId).toBeUndefined();
    await service.confirm(ambiguous.update.id, {
      action: 'existing',
      applicationId: 'email-demo-aster-backend-2',
      status: 'Under review',
    });
    expect(
      (await repository.list()).find(
        (record) => record.id === 'email-demo-aster-backend-2',
      )?.status,
    ).toBe('Under review');
    const unrelated = await service.importMessage(
      fixture('unrelated-1').message,
    );
    const before = await repository.list();
    await service.dismiss(unrelated.update.id);
    expect(await repository.list()).toEqual(before);
    expect(
      (await service.importMessage(fixture('unrelated-1').message)).update
        .state,
    ).toBe('dismissed');
  });

  it('prevents out-of-order status changes and allows older messages in history only', async () => {
    const newer = await service.importMessage(fixture('reject-1').message);
    await service.confirm(newer.update.id, {
      action: 'existing',
      applicationId: frontend,
      status: 'Rejected',
    });
    const older = await service.importMessage(fixture('older-1').message);
    await expect(
      service.confirm(older.update.id, {
        action: 'existing',
        applicationId: frontend,
        status: 'Acknowledged',
      }),
    ).rejects.toThrow('older than');
    expect(
      (await service.list()).find((update) => update.id === older.update.id)
        ?.state,
    ).toBe('pending');
    await service.confirm(older.update.id, {
      action: 'existing',
      applicationId: frontend,
    });
    expect(
      (await repository.list()).find((record) => record.id === frontend)
        ?.status,
    ).toBe('Rejected');
    expect(
      (await repository.activities(frontend)).find(
        (event) => event.id === 'email-' + older.update.id,
      )?.newStatus,
    ).toBeUndefined();
    const unknown = await service.importMessage({
      subject: 'Application received',
      content: 'Thank you for applying to Aster Bridge. Job reference: AB-101.',
    });
    await expect(
      service.confirm(unknown.update.id, {
        action: 'existing',
        applicationId: backend,
        status: 'Acknowledged',
      }),
    ).rejects.toThrow('received date');
  });

  it('protects a newer explicitly confirmed unchanged status against older and simultaneous emails', async () => {
    const newer = await service.importMessage({
      ...fixture('review-1').message,
      receivedAt: '2026-01-12T12:00:00.000Z',
    });
    await service.confirm(newer.update.id, {
      action: 'existing',
      applicationId: frontend,
      status: 'Applied',
    });
    const older = await service.importMessage(fixture('older-1').message);
    await expect(
      service.confirm(older.update.id, {
        action: 'existing',
        applicationId: frontend,
        status: 'Acknowledged',
      }),
    ).rejects.toThrow('older than');
    const simultaneous = await service.importMessage({
      ...fixture('reject-1').message,
      receivedAt: '2026-01-12T12:00:00.000Z',
    });
    await expect(
      service.confirm(simultaneous.update.id, {
        action: 'existing',
        applicationId: frontend,
        status: 'Rejected',
      }),
    ).rejects.toThrow('same timestamp');
    expect(
      (await repository.list()).find((record) => record.id === frontend)
        ?.status,
    ).toBe('Applied');
  });

  it('excludes misclassified email milestones when the reviewer explicitly retains the current status', async () => {
    const message = await service.importMessage(fixture('offer-1').message);
    const confirmed = await service.confirm(message.update.id, {
      action: 'existing',
      applicationId: designer,
      status: 'Applied',
    });
    expect(confirmed.appliedStatus).toBe('Applied');
    const snapshot = await repository.snapshot();
    const outcome = applicationOutcomes(
      snapshot.applications,
      snapshot.activities,
      snapshot.emailUpdates,
    ).find((item) => item.record.id === designer);
    expect(outcome).toMatchObject({
      submitted: true,
      offer: false,
      response: false,
    });
  });

  it('protects a manually changed status against an older email', async () => {
    const record = (await repository.list()).find(
      (record) => record.id === designer,
    )!;
    await new ApplicationService(repository).setStatus([record], 'Interview');
    const older = await service.importMessage(fixture('interview-1').message);
    await expect(
      service.confirm(older.update.id, {
        action: 'existing',
        applicationId: designer,
        status: 'Acknowledged',
      }),
    ).rejects.toThrow('older than');
  });

  it('creates an application from an unmatched acknowledgement only after confirmation', async () => {
    const unmatched = await service.importMessage(
      fixture('unmatched-ack').message,
    );
    expect(unmatched.update.candidates).toEqual([]);
    expect(await repository.list()).toHaveLength(demoEmailApplications.length);
    const confirmed = await service.confirm(unmatched.update.id, {
      action: 'create',
      company: 'Fictional Meadow Works',
      jobTitle: 'Research Coordinator',
    });
    expect(
      (await repository.list()).find(
        (record) => record.id === confirmed.applicationId,
      ),
    ).toMatchObject({
      status: 'Acknowledged',
      company: 'Fictional Meadow Works',
      fictional: true,
    });
    expect(await repository.activities(confirmed.applicationId!)).toHaveLength(
      1,
    );
  });

  it('rolls back an email confirmation if history or matching persistence fails and retries safely', async () => {
    const pending = await service.importMessage(
      fixture('assessment-1').message,
    );
    const before = await repository.snapshot();
    vi.spyOn(db.emailMatches, 'add').mockRejectedValueOnce(
      new Error('Injected matching failure'),
    );
    await expect(
      service.confirm(pending.update.id, {
        action: 'existing',
        applicationId: backend,
        status: 'Assessment',
      }),
    ).rejects.toThrow('Injected matching failure');
    expect(await repository.snapshot()).toEqual(before);
    await service.confirm(pending.update.id, {
      action: 'existing',
      applicationId: backend,
      status: 'Assessment',
    });
    expect(
      (await repository.list()).find((record) => record.id === backend)?.status,
    ).toBe('Assessment');
  });

  it('retains previously connected mailbox reviews and deduplicates manual copies after connector removal', async () => {
    const input = fixture('ack-1').message;
    const pending = await service.importMessage(input);
    await service.confirm(pending.update.id, {
      action: 'existing',
      applicationId: backend,
      status: 'Acknowledged',
    });
    const snapshot = await repository.snapshot();
    const legacy = backupSchema.parse({
      version: 2,
      ...snapshot,
      emailUpdates: snapshot.emailUpdates?.map((update) => ({
        ...update,
        mailboxProvider: 'gmail',
        mailboxReferenceKey: 'a'.repeat(64),
        originalMessageUrl:
          'https://mail.google.com/mail/u/0/#all/example-thread',
      })),
    });
    await repository.restoreBackup(legacy, 'replace');
    const restored = await repository.emailUpdates();
    expect(restored[0]).toMatchObject({
      mailboxProvider: 'gmail',
      originalMessageUrl:
        'https://mail.google.com/mail/u/0/#all/example-thread',
      state: 'confirmed',
    });
    expect((await service.importMessage(input)).duplicate).toBe(true);
    expect(await repository.emailUpdates()).toEqual(restored);
    expect(await repository.activities(backend)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'email-update',
          newStatus: 'Acknowledged',
        }),
      ]),
    );
  });

  it('restores minimum review metadata and linked history across browsers without losing deduplication', async () => {
    const pending = await service.importMessage(fixture('ack-1').message);
    await service.confirm(pending.update.id, {
      action: 'existing',
      applicationId: backend,
      status: 'Acknowledged',
    });
    await service.importMessage(fixture('assessment-1').message);
    const dashboard = await repository.dashboardSnapshot();
    expect(dashboard.emailUpdates).toHaveLength(1);
    expect(dashboard.emailUpdates[0]?.state).toBe('pending');
    expect(dashboard.applications).toHaveLength(demoEmailApplications.length);
    const snapshot = await repository.snapshot();
    const backup = backupSchema.parse({ version: 2, ...snapshot });
    const other = new CareerLensDatabase('email-other-' + crypto.randomUUID());
    try {
      const target = new IndexedDBApplicationRepository(other);
      await target.restoreBackup(backup, 'replace');
      expect(await target.snapshot()).toEqual(snapshot);
      expect(
        (
          await new EmailReviewService(target).importMessage(
            fixture('ack-1').message,
          )
        ).duplicate,
      ).toBe(true);
      expect(
        (await repository.restoreBackup(backup, 'merge')).emailUpdatesAdded,
      ).toBe(0);
      expect(await repository.snapshot()).toEqual(snapshot);
    } finally {
      await other.delete();
    }
  });
});
