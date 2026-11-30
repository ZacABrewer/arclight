import { randomBytes } from 'node:crypto';

/** RFC 2047 "B" encoding for header values that are not plain ASCII. */
export function encodeHeaderValue(value: string): string {
  // eslint-disable-next-line no-control-regex
  if (!/[^\x20-\x7e]/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

export function wrap76(base64: string): string {
  return base64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

const crlf = (text: string) => text.replace(/\r?\n/g, '\r\n');
const base64Body = (text: string) => wrap76(Buffer.from(text, 'utf8').toString('base64'));

export interface MimeInput {
  /** Display name in the From header. */
  fromName: string;
  from: string;
  /** Empty: "undisclosed-recipients:;" (everyone is Bcc). */
  to: readonly string[];
  cc?: readonly string[];
  subject: string;
  text: string;
  /** With HTML the message is multipart/alternative (text first, HTML preferred). */
  html?: string | undefined;
  date: Date;
}

/** A complete RFC 5322 message with CRLF line endings. */
export function buildMimeMessage(input: MimeInput): string {
  const domain = input.from.split('@')[1] ?? 'arclight';
  const headers = [
    `From: ${encodeHeaderValue(input.fromName)} <${input.from}>`,
    `To: ${input.to.length ? input.to.join(', ') : 'undisclosed-recipients:;'}`,
    ...(input.cc && input.cc.length > 0 ? [`Cc: ${input.cc.join(', ')}`] : []),
    `Subject: ${encodeHeaderValue(input.subject)}`,
    `Date: ${input.date.toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
  ];
  if (input.html === undefined) {
    return `${[...headers, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', 'X-Mailer: Arclight'].join('\r\n')}\r\n\r\n${base64Body(crlf(input.text))}`;
  }
  const boundary = `arclight-${randomBytes(12).toString('hex')}`;
  const part = (type: string, body: string) => [`--${boundary}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', base64Body(body)].join('\r\n');
  return `${[...headers, `Content-Type: multipart/alternative; boundary="${boundary}"`, 'X-Mailer: Arclight'].join('\r\n')}\r\n\r\n${part('text/plain', crlf(input.text))}\r\n${part('text/html', input.html)}\r\n--${boundary}--\r\n`;
}
