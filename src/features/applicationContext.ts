import { ApplicationService } from '../domain/applicationService';
import { EmailReviewService } from '../domain/email/reviewService';
import { preferencesSchema } from '../domain/preferences';
import { IndexedDBApplicationRepository } from '../persistence/applicationRepository';

function legacyTheme() {
  try {
    return localStorage.getItem('careerlens:theme') === 'dark'
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

export const defaultPreferences = preferencesSchema.parse({
  theme: legacyTheme(),
});
export const repository = new IndexedDBApplicationRepository(
  undefined,
  defaultPreferences,
);
export const service = new ApplicationService(repository);
export const emailService = new EmailReviewService(repository);

export function storageMessage(error: unknown) {
  if (
    error instanceof Error &&
    (error.name === 'QuotaExceededError' ||
      error.message.includes('QuotaExceeded'))
  )
    return 'Browser storage is full. Free up space and try again. Your previous records are preserved.';
  return error instanceof Error
    ? error.message
    : 'Unable to access browser storage. Please try again.';
}
