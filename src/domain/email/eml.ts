import { emailMessageSchema, type EmailMessage } from './models';
import { sourceText } from '../jobs/source';

// RFC 5322/MIME subset for ordinary exported email. Only inline text/plain or
// text/html parts are decoded. Attachments, nested messages and all other media
// are skipped before decoding; no external links or resources are loaded.
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TEXT_LENGTH = 100_000;

function bytesToBinary(bytes: Uint8Array) {
  let value = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    value += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return value;
}
function binaryBytes(value: string) {
  return Uint8Array.from(value, (char) => char.charCodeAt(0) & 255);
}
function decodeBytes(bytes: Uint8Array, charset = 'utf-8') {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}
function quotedPrintable(value: string, header = false) {
  const text = (header ? value.replace(/_/g, ' ') : value).replace(
    /=\r?\n/g,
    '',
  );
  return binaryBytes(
    text.replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    ),
  );
}
function decodeHeader(value: string) {
  const adjacent = value.replace(/(\?=)\s+(=\?)/g, '$1$2');
  // Unencoded UTF-8 headers are also common in contemporary .eml exports.
  return decodeBytes(binaryBytes(adjacent))
    .replace(
      /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
      (word, charset: string, encoding: string, encoded: string) => {
        try {
          const bytes =
            encoding.toLowerCase() === 'b'
              ? binaryBytes(atob(encoded))
              : quotedPrintable(encoded, true);
          return decodeBytes(bytes, charset);
        } catch {
          return word;
        }
      },
    )
    .trim();
}
function entity(raw: string) {
  const split = /\r?\n\r?\n/.exec(raw);
  if (!split || split.index > 64_000) return undefined;
  const headers = new Map<string, string>();
  for (const line of raw
    .slice(0, split.index)
    .replace(/\r?\n[\t ]+/g, ' ')
    .split(/\r?\n/)) {
    const match = /^([!-9;-~]+):\s*(.*)$/.exec(line);
    if (match && !headers.has(match[1]!.toLowerCase()))
      headers.set(match[1]!.toLowerCase(), match[2]!);
  }
  return { headers, body: raw.slice(split.index + split[0].length) };
}
function parameter(header: string, name: string) {
  return new RegExp(
    '(?:^|;)\\s*' + name + '\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))',
    'i',
  )
    .exec(header)
    ?.slice(1)
    .find((value) => value !== undefined);
}
export function emailHtmlText(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content
    .querySelectorAll(
      'blockquote, .gmail_quote, .yahoo_quoted, .moz-cite-prefix, #divRplyFwdMsg',
    )
    .forEach((element) => element.remove());
  return sourceText(template.innerHTML);
}
function inlineText(
  raw: string,
  depth = 0,
): { plain: string[]; html: string[] } {
  const result = { plain: [] as string[], html: [] as string[] };
  if (depth > 12) return result;
  const part = entity(raw);
  if (!part) return result;
  const type = part.headers.get('content-type') ?? 'text/plain; charset=utf-8';
  const disposition = part.headers.get('content-disposition') ?? '';
  if (
    /^attachment\b/i.test(disposition) ||
    /(?:^|;)\s*filename\*?\s*=/i.test(disposition) ||
    /(?:^|;)\s*name\*?\s*=/i.test(type)
  )
    return result;
  if (/^multipart\//i.test(type)) {
    const boundary = parameter(type, 'boundary');
    if (!boundary || boundary.length > 200) return result;
    let lines: string[] | undefined;
    let count = 0;
    function consume() {
      if (!lines?.length || count++ >= 100) return;
      const nested = inlineText(lines.join('\r\n'), depth + 1);
      result.plain.push(...nested.plain);
      result.html.push(...nested.html);
    }
    for (const line of part.body.split(/\r?\n/)) {
      if (
        line.trimEnd() === '--' + boundary ||
        line.trimEnd() === '--' + boundary + '--'
      ) {
        consume();
        if (line.trimEnd() === '--' + boundary + '--') {
          lines = undefined;
          break;
        }
        lines = [];
      } else if (lines) lines.push(line);
    }
    if (lines) consume();
    // Each multipart/alternative contributes at most one representation.
    if (/^multipart\/alternative/i.test(type))
      return result.plain.length
        ? { plain: [result.plain.join('\n')], html: [] }
        : { plain: [], html: result.html.slice(0, 1) };
    return result;
  }
  if (!/^text\/(?:plain|html)(?:\s*;|\s*$)/i.test(type)) return result;
  const encoding = (part.headers.get('content-transfer-encoding') ?? '')
    .toLowerCase()
    .trim();
  let bytes: Uint8Array;
  try {
    if (encoding === 'base64')
      bytes = binaryBytes(atob(part.body.replace(/\s/g, '')));
    else if (encoding === 'quoted-printable')
      bytes = quotedPrintable(part.body);
    else if (!encoding || ['7bit', '8bit', 'binary'].includes(encoding))
      bytes = binaryBytes(part.body);
    else return result;
  } catch {
    return result;
  }
  const decoded = decodeBytes(
    bytes,
    parameter(type, 'charset') ?? 'utf-8',
  ).slice(0, MAX_TEXT_LENGTH);
  if (/^text\/html/i.test(type)) {
    result.html.push(emailHtmlText(decoded));
  } else result.plain.push(decoded);
  return result;
}
function headerId(value?: string) {
  const cleaned = value?.trim();
  return cleaned && cleaned.length <= 1000 ? cleaned : undefined;
}
function receivedDate(value?: string) {
  const date = value ? new Date(value) : undefined;
  return date && Number.isFinite(date.getTime())
    ? date.toISOString()
    : undefined;
}
export function parseEml(
  input: ArrayBuffer | Uint8Array | string,
): EmailMessage {
  const bytes =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input);
  if (bytes.byteLength > MAX_FILE_BYTES)
    throw new Error(
      'Email files must be at most 8 MB. Paste the relevant text for larger emails.',
    );
  const raw = bytesToBinary(bytes);
  const root = entity(raw);
  if (
    !root ||
    ![
      'subject',
      'from',
      'date',
      'message-id',
      'mime-version',
      'content-type',
    ].some((name) => root.headers.has(name))
  )
    throw new Error('The file does not contain a recognizable email header.');
  const parts = inlineText(raw);
  const content = [...parts.plain, ...parts.html]
    .join('\n\n')
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
  const messageId = headerId(root.headers.get('message-id'));
  const reference = root.headers.get('references')?.match(/<[^<>\s]+>/)?.[0];
  const threadId = headerId(
    root.headers.get('x-gm-thrid') ??
      root.headers.get('thread-id') ??
      reference ??
      root.headers.get('in-reply-to') ??
      messageId,
  );
  return emailMessageSchema.parse({
    providerMessageId: messageId,
    threadId,
    sender: root.headers.has('from')
      ? decodeHeader(root.headers.get('from')!)
      : undefined,
    subject: decodeHeader(root.headers.get('subject') ?? ''),
    receivedAt: receivedDate(root.headers.get('date')),
    content,
    source: 'eml',
  });
}
