import { z } from "zod";
export const outlookRedirectUri = () =>
  new URL(import.meta.env.BASE_URL + "email-redirect.html", location.origin)
    .href;

export class ExpiredTokenError extends Error {
  constructor() {
    super("Mailbox authorisation expired. Reconnect to continue.");
    this.name = "ExpiredTokenError";
  }
}
export class RateLimitError extends Error {
  constructor(public retryAt: number) {
    super(
      "Mailbox rate limit reached. Retry after " +
        new Date(retryAt).toLocaleTimeString() +
        ".",
    );
    this.name = "RateLimitError";
  }
}
export function textBody(content: string, html: boolean) {
  if (!html) return content.slice(0, 60_000);
  const template = document.createElement("template");
  template.innerHTML = content.slice(0, 500_000);
  template.content
    .querySelectorAll(
      "script,style,iframe,object,embed,img,svg,form,template,noscript,blockquote,[hidden]",
    )
    .forEach((el) => el.remove());
  template.content
    .querySelectorAll("p,div,br,li,tr")
    .forEach((el) => el.append("\n"));
  return (template.content.textContent ?? "").slice(0, 60_000);
}
export function requestSignal(signal?: AbortSignal, ms = 30_000) {
  return AbortSignal.any([
    AbortSignal.timeout(ms),
    ...(signal ? [signal] : []),
  ]);
}
export async function waitFor<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
  ms = 120_000,
): Promise<T> {
  const combined = requestSignal(signal, ms);
  combined.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      reject(combined.reason);
    };
    combined.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        combined.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        combined.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}
export async function getJson(
  fetcher: typeof fetch,
  url: URL,
  token: string,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
): Promise<unknown> {
  const response = await fetcher(url.href, {
    method: "GET",
    headers: { Authorization: "Bearer " + token, ...headers },
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: requestSignal(signal),
  });
  if (response.status === 401) throw new ExpiredTokenError();
  const googleRateLimited =
    response.status === 403 &&
    (await response
      .clone()
      .json()
      .then((value) =>
        z
          .object({
            error: z.object({
              errors: z.array(z.object({ reason: z.string() })),
            }),
          })
          .safeParse(value),
      )
      .then(
        (parsed) =>
          parsed.success &&
          parsed.data.error.errors.some((e) =>
            [
              "rateLimitExceeded",
              "userRateLimitExceeded",
              "quotaExceeded",
              "dailyLimitExceeded",
            ].includes(e.reason),
          ),
      )
      .catch(() => false));
  if (
    response.status === 429 ||
    response.status === 503 ||
    (response.status === 403 && response.headers.has("Retry-After")) ||
    googleRateLimited
  ) {
    const raw = response.headers.get("Retry-After");
    const delay = raw
      ? Number.isFinite(Number(raw))
        ? Number(raw) * 1000
        : Date.parse(raw) - Date.now()
      : 60_000;
    throw new RateLimitError(
      Date.now() + Math.max(1000, Number.isFinite(delay) ? delay : 60_000),
    );
  }
  if (!response.ok)
    throw new Error(
      "Mailbox API request failed (HTTP " +
        response.status +
        "). Check access and filters.",
    );
  try {
    return await response.json();
  } catch {
    throw new Error("Mailbox API returned invalid JSON. Retry the sync.");
  }
}
export function parseResponse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new Error(
      "Mailbox response was incomplete or invalid. Retry the sync.",
    );
  return parsed.data;
}
export const safeLink = (value?: string) => {
  if (!value) return;
  try {
    const u = new URL(value);
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      [
        "outlook.office.com",
        "outlook.office365.com",
        "outlook.live.com",
        "outlook.cloud.microsoft",
      ].includes(u.hostname)
    )
      return u.href;
  } catch {
    return;
  }
};
