import { asc, inArray, isNotNull } from 'drizzle-orm';
import { uniqueAddresses } from '@arclight/notifications';
import { channelOf, type NotificationRecipientOption, type NotificationRecipients } from '@arclight/shared';
import type { Db } from '../../db/index.js';
import { users } from '../../db/schema.js';
import type { NotificationRow } from './schema.js';

// Per-notification email recipients: a rule names users (by id) and extra addresses; email
// services send to those, in Bcc, instead of their own To / Cc / Bcc lists.

/** Users who have an email address, for the recipient picker. */
export function recipientOptions(db: Db): NotificationRecipientOption[] {
  return db
    .select({ id: users.id, username: users.username, email: users.email })
    .from(users)
    .where(isNotNull(users.email))
    .orderBy(asc(users.username))
    .all()
    .filter((u): u is NotificationRecipientOption => !!u.email?.trim())
    .map((u) => ({ ...u, email: u.email.trim() }));
}

/** The ids among `ids` that are no user. */
export function unknownUserIds(db: Db, ids: readonly number[]): number[] {
  if (ids.length === 0) return [];
  const known = new Set(db.select({ id: users.id }).from(users).where(inArray(users.id, [...ids])).all().map((u) => u.id));
  return ids.filter((id) => !known.has(id));
}

/**
 * The addresses a rule's recipients stand for: the email of each user that still exists and
 * has one, then the extra addresses; duplicates (any case) dropped, first spelling kept.
 */
export function resolveRecipients(db: Db, recipients: NotificationRecipients | null | undefined): string[] {
  if (!recipients) return [];
  const ids = [...new Set(recipients.userIds ?? [])];
  const byId = new Map<number, string>();
  if (ids.length > 0) {
    for (const u of db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, ids)).all()) {
      if (u.email?.trim()) byId.set(u.id, u.email.trim());
    }
  }
  return uniqueAddresses([...ids.flatMap((id) => byId.get(id) ?? []), ...(recipients.emails ?? [])]);
}

/** Lower-cased key of an address list (order-free), for grouping held alerts. */
export function recipientsKey(addresses: readonly string[]): string {
  return [...new Set(addresses.map((a) => a.toLowerCase()))].sort().join(',');
}

/**
 * The settings an email service sends one delivery with: the notification's own recipients
 * (all in Bcc, so nobody sees the others; the agent addresses the email to the sender) or,
 * when it has none, the service's own To / Cc / Bcc. Other kinds are returned as they are.
 */
export function settingsForRecipients(row: Pick<NotificationRow, 'implementation' | 'settings'>, addresses: readonly string[] | undefined): Record<string, unknown> {
  if (channelOf(row.implementation) !== 'email' || !addresses || addresses.length === 0) return row.settings;
  return { ...row.settings, to: [], cc: [], bcc: [...addresses] };
}
