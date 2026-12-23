// Keep job URLs useful without retaining HTTP Basic Auth credentials.
export function withoutUrlCredentials(value: string): string {
  try {
    const url = new URL(value);
    if (url.username || url.password) {
      url.username = "";
      url.password = "";
      return url.href;
    }
  } catch {
    // URL validation is handled by the caller's schema.
  }
  return value;
}
