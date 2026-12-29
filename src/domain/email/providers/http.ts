import { ProviderError, checkCancelled } from './types';

function retrySeconds(response: Response) {
  const value = response.headers.get('Retry-After');
  if (!value) return 2;
  const seconds = Number(value);
  return Math.max(
    0,
    Number.isFinite(seconds)
      ? seconds
      : Math.ceil((Date.parse(value) - Date.now()) / 1000) || 2,
  );
}
function delay(seconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function cleanup() {
      signal.removeEventListener('abort', abort);
    }
    function abort() {
      clearTimeout(timer);
      cleanup();
      reject(signal.reason);
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, seconds * 1000);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
export async function requestJson(
  url: string,
  token: string,
  signal: AbortSignal,
  headers: Record<string, string> = {},
  fetcher = fetch,
): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    checkCancelled(signal);
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetcher(url, {
        headers: { Authorization: 'Bearer ' + token, ...headers },
        signal: controller.signal,
        redirect: 'error',
        cache: 'no-store',
      });
      if (response.ok) return await response.json();
      let throttled = response.status === 429 || response.status === 503;
      if (
        response.status === 403 &&
        new URL(url).hostname === 'gmail.googleapis.com'
      ) {
        // Gmail also reports per-user and per-project rate limits as HTTP 403.
        const body: unknown = await response.json().catch(() => undefined);
        if (body && typeof body === 'object' && 'error' in body) {
          const error = body.error;
          if (
            error &&
            typeof error === 'object' &&
            'errors' in error &&
            Array.isArray(error.errors)
          ) {
            throttled = error.errors.some(
              (entry: unknown) =>
                entry &&
                typeof entry === 'object' &&
                'reason' in entry &&
                [
                  'rateLimitExceeded',
                  'userRateLimitExceeded',
                  'dailyLimitExceeded',
                ].includes(String(entry.reason)),
            );
          }
        }
      }
      const retry = throttled ? retrySeconds(response) : undefined;
      if (retry !== undefined && attempt === 0 && retry <= 10) {
        await delay(retry, signal);
        continue;
      }
      throw new ProviderError(
        response.status === 401
          ? 'Mailbox authorisation expired. Reauthorise and try again.'
          : retry !== undefined
            ? 'Mailbox rate limit reached. Try again later.'
            : 'Mailbox request failed (HTTP ' + response.status + ').',
        response.status,
        retry,
      );
    } catch (error) {
      checkCancelled(signal);
      if (error instanceof ProviderError) throw error;
      throw new ProviderError(
        'Mailbox request failed or timed out. Try again.',
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
  throw new ProviderError('Mailbox request failed.');
}
