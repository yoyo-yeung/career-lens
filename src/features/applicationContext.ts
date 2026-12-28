import { ApplicationService } from '../domain/applicationService';
import { IndexedDBApplicationRepository } from '../persistence/applicationRepository';

export const repository = new IndexedDBApplicationRepository();
export const service = new ApplicationService(repository);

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
