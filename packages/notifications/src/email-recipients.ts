import { NotificationError, type NotificationAgentKind } from './types.js';

/**
 * Most addresses one email carries. Resend accepts at most 50 per recipient field; SMTP
 * servers commonly cap a message at 50-100 RCPTs, so both agents send in batches of this.
 */
export const EMAIL_RECIPIENT_BATCH = 50;

/** The error an email delivery fails with when nobody would get it. */
export const NO_RECIPIENTS_MESSAGE = 'No recipients: pick users or add email addresses on the notification';

export function noRecipientsError(kind: NotificationAgentKind): NotificationError {
  return new NotificationError(kind, 'invalidSettings', NO_RECIPIENTS_MESSAGE);
}

/** Splits `items` into chunks of at most `size` (at least one chunk, possibly empty). */
export function chunk<T>(items: readonly T[], size: number = EMAIL_RECIPIENT_BATCH): T[][] {
  if (items.length === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Addresses without duplicates (case-insensitive), first spelling kept, blanks dropped. */
export function uniqueAddresses(addresses: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of addresses) {
    const a = raw.trim();
    const key = a.toLowerCase();
    if (!a || seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}
