import {
  demoEmailActivities,
  demoEmailApplications,
  duplicateEmailFixture,
  emailFixtures,
} from '../domain/email/fixtures';
import { EmailReviewService } from '../domain/email/reviewService';
import { repository, service } from './applicationContext';

export async function loadDemoEmailReviews() {
  const applications = await repository.importRecords(
    demoEmailApplications,
    demoEmailActivities,
  );
  const emailService = new EmailReviewService(repository);
  const subjects: Record<string, string> = {};
  const excerpts: Record<string, string> = {};
  let added = 0;
  for (const fixture of emailFixtures.filter(
    (item) => item.id !== 'thread-1',
  )) {
    const result = await emailService.importMessage(fixture.message);
    if (!result.duplicate) added++;
    subjects[result.update.id] = fixture.message.subject ?? '';
    if (result.excerpt) excerpts[result.update.id] = result.excerpt;
  }
  const duplicate = await emailService.importMessage(
    duplicateEmailFixture.message,
  );
  return {
    applications,
    added,
    subjects,
    excerpts,
    duplicate: duplicate.duplicate,
  };
}

export async function loadDemoWorkspace() {
  const applications = await service.loadDemo();
  const email = await loadDemoEmailReviews();
  return {
    applications: applications + email.applications,
    emails: email.added,
  };
}
