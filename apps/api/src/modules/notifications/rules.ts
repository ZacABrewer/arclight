import { asc, count, eq } from 'drizzle-orm';
import {
  eventKeyOf,
  isEmailTemplateSet,
  isMessageTemplateSet,
  NOTIFICATION_EVENT_TYPES,
  validateTemplate,
  type NotificationEvent,
  type ResolvedTemplate,
} from '@arclight/notifications';
import {
  channelOf,
  NOTIFICATION_EVENT_CATALOG,
  NOTIFICATION_TRIGGERS,
  type NotificationEmailTemplate,
  type NotificationMessageTemplate,
  type NotificationTemplateEntries,
  type NotificationTemplateEntry,
  type NotificationTemplates,
  type NotificationTrigger,
} from '@arclight/shared';
import type { Db } from '../../db/index.js';
import { settings } from '../../db/schema.js';
import { notificationRules, notifications, type NotificationRow, type NotificationRuleRow, type NotificationTemplateRow } from './schema.js';

// Notifications (rules) on top of services: which events a rule wants, how the old
// per-connection trigger flags translate into rules, and which template a delivery uses.

/** Settings key marking that the per-connection triggers were turned into rules. */
export const RULES_MIGRATED_KEY = 'notifications.rulesMigrated';

/** Every key a rule or the template library may use: catalog keys, event types, `default`. */
export const TEMPLATE_ENTRY_KEYS: ReadonlySet<string> = new Set<string>([
  'default',
  ...NOTIFICATION_EVENT_TYPES,
  ...NOTIFICATION_EVENT_CATALOG.map((e) => e.key),
]);

/** Keys a rule's `events` may contain: catalog keys and event types (not `test` / `heldAlerts`). */
export const RULE_EVENT_KEYS: ReadonlySet<string> = new Set<string>([
  ...NOTIFICATION_EVENT_TYPES.filter((t) => t !== 'test' && t !== 'heldAlerts'),
  ...NOTIFICATION_EVENT_CATALOG.map((e) => e.key),
]);

/**
 * The rule events equivalent to one connection's trigger flags (what `wantsEvent` sent it).
 * Flags that cover every media kind become the bare event type; the add / delete flags name
 * their kind (`onMovieAdd` → `mediaAdded.movie`).
 */
export function eventsFromFlags(row: Pick<NotificationRow, NotificationTrigger>): string[] {
  const out = new Set<string>();
  const add = (...keys: string[]) => keys.forEach((k) => out.add(k));
  if (row.onGrab) add('grab');
  if (row.onDownload) add('import');
  if (row.onUpgrade) add('upgrade');
  // Transcodes rename files in place: they followed the rename flag.
  if (row.onRename) add('rename', 'fileTranscoded');
  // The movie flags also covered artists and authors (everything that is not a series).
  if (row.onSeriesAdd) add('mediaAdded.series');
  if (row.onMovieAdd) add('mediaAdded.movie', 'mediaAdded.artist', 'mediaAdded.author');
  if (row.onSeriesDelete) add('mediaDeleted.series');
  if (row.onMovieDelete) add('mediaDeleted.movie', 'mediaDeleted.artist', 'mediaDeleted.author');
  // Retention sweeps remove movies and series: they followed the delete flags.
  if (row.onSeriesDelete || row.onMovieDelete) add('retention');
  if (row.onFileDelete) add('fileDeleted');
  // Library health scans followed the health issue flag.
  if (row.onHealthIssue) add('healthIssue', 'healthScan');
  if (row.onHealthRestored) add('healthRestored');
  if (row.onApplicationUpdate) add('applicationUpdate');
  if (row.onManualInteractionRequired) add('manualInteractionRequired');
  if (row.onRequestCreated) add('requestCreated');
  if (row.onRequestApproved) add('requestApproved');
  if (row.onRequestDeclined) add('requestDeclined');
  if (row.onRequestAvailable) add('requestAvailable');
  if (row.onIssueCreated) add('issueCreated');
  if (row.onIssueUpdated) add('issueUpdated');
  // The admin digest went wherever new requests or issues went.
  if (row.onRequestCreated || row.onIssueCreated) add('requestsDigest');
  if (row.onDownloadStalled) add('downloadStalled');
  if (row.onDownloadRejected) add('downloadRejected');
  if (row.onKillSwitch) add('killSwitch');
  if (row.onKillSwitchResumed) add('killSwitchResumed');
  if (row.onImportProblem) add('importProblem');
  if (row.onDiskSpaceLow) add('diskSpaceLow');
  if (row.onDownloadRecovered) add('downloadUpdate');
  if (row.onDailySummary) add('dailySummary');
  if (row.onPodcastEpisodes) add('podcastEpisodes');
  if (row.onPodcastDownload) add('podcastDownload');
  return [...out];
}

export function hasAnyFlag(row: Pick<NotificationRow, NotificationTrigger>): boolean {
  return NOTIFICATION_TRIGGERS.some((t) => row[t]);
}

/**
 * A connection's message templates as rule templates: `{title, body}` per key becomes a
 * message template, and for email kinds also an email template (title as the headline).
 */
export function templatesFromLegacy(templates: NotificationTemplates, implementation: string): NotificationTemplateEntries {
  const email = channelOf(implementation) === 'email';
  const out: NotificationTemplateEntries = {};
  for (const [key, t] of Object.entries(templates)) {
    if (!TEMPLATE_ENTRY_KEYS.has(key)) continue;
    const message: NotificationMessageTemplate = { ...(t.title ? { title: t.title } : {}), ...(t.body ? { body: t.body } : {}) };
    if (!message.title && !message.body) continue;
    out[key] = {
      message,
      ...(email ? { email: { ...(t.title ? { headline: t.title } : {}), ...(t.body ? { body: t.body } : {}) } } : {}),
    };
  }
  return out;
}

/** A rule made from one connection's flags and delivery options. */
export function ruleFromConnection(row: NotificationRow, name: string, now: string): typeof notificationRules.$inferInsert {
  return {
    name,
    enabled: row.enabled,
    events: eventsFromFlags(row),
    serviceIds: [row.id],
    filters: row.filters,
    tags: row.tags,
    includeHealthWarnings: row.includeHealthWarnings,
    respectQuietHours: row.respectQuietHours,
    quietHours: row.quietHours ?? null,
    templates: templatesFromLegacy(row.templates, row.implementation),
    sourceNotificationId: row.id,
    addedAt: now,
    updatedAt: now,
  };
}

/** `name`, or `name (2)`, `name (3)`... whichever no rule uses yet. */
export function uniqueRuleName(db: Db, name: string): string {
  const taken = new Set(db.select({ name: notificationRules.name }).from(notificationRules).all().map((r) => r.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name.slice(0, 94)} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * One-time upgrade: every existing connection becomes a service plus a notification (rule)
 * with the same events, filters, tags, quiet hours and templates. Runs once (marked in the
 * settings table); returns the number of rules created.
 */
export function migrateConnectionsToRules(db: Db, now: Date): number {
  const done = db.select({ key: settings.key }).from(settings).where(eq(settings.key, RULES_MIGRATED_KEY)).get();
  if (done) return 0;
  return db.transaction((tx) => {
    const existing = tx.select({ n: count() }).from(notificationRules).get()?.n ?? 0;
    let created = 0;
    // A database that already has rules (made before the marker existed) is left alone.
    if (existing === 0) {
      const iso = now.toISOString();
      for (const row of tx.select().from(notifications).orderBy(asc(notifications.id)).all()) {
        tx.insert(notificationRules).values(ruleFromConnection(row, uniqueRuleName(tx as unknown as Db, row.name), iso)).run();
        created++;
      }
    }
    tx.insert(settings).values({ key: RULES_MIGRATED_KEY, value: true, updatedAt: now.toISOString() }).onConflictDoNothing().run();
    return created;
  });
}

// ---- matching ---------------------------------------------------------------------------------

/** Whether a rule's event list and health option accept `event`. */
export function ruleWantsEvent(rule: Pick<NotificationRuleRow, 'events' | 'includeHealthWarnings'>, event: NotificationEvent): boolean {
  if (event.type === 'test') return true;
  if (event.type === 'heldAlerts') return false;
  const events = new Set(rule.events);
  if (!events.has(event.type) && !events.has(eventKeyOf(event))) return false;
  if (event.type === 'healthIssue' || event.type === 'healthRestored') {
    if (event.health.status === 'error') return true;
    return event.health.status === 'warning' && rule.includeHealthWarnings;
  }
  return true;
}

// ---- templates --------------------------------------------------------------------------------

export type TemplateLibrary = ReadonlyMap<string, Pick<NotificationTemplateRow, 'message' | 'email'>>;

/**
 * The templates one delivery uses, per channel: the first set template of rule.templates[key],
 * rule.templates[type], library[key], library[type], rule.templates.default, library.default.
 * Test events only use templates made for `test`, so a test proves delivery with odd templates.
 * Email services get `email`, every other kind `message`.
 */
export function resolveTemplate(
  ruleTemplates: NotificationTemplateEntries | null | undefined,
  library: TemplateLibrary,
  event: NotificationEvent,
  implementation: string,
): ResolvedTemplate {
  const key = eventKeyOf(event);
  const type = event.type;
  const rule = ruleTemplates ?? {};
  const lib = (k: string): NotificationTemplateEntry | undefined => {
    const row = library.get(k);
    return row ? { ...(row.message ? { message: row.message } : {}), ...(row.email ? { email: row.email } : {}) } : undefined;
  };
  const chain: Array<NotificationTemplateEntry | undefined> =
    type === 'test'
      ? [rule['test'], lib('test')]
      : [rule[key], key !== type ? rule[type] : undefined, lib(key), key !== type ? lib(type) : undefined, rule['default'], lib('default')];
  if (channelOf(implementation) === 'email') {
    const email = chain.map((e) => e?.email).find((t): t is NotificationEmailTemplate => isEmailTemplateSet(t));
    return email ? { email } : {};
  }
  const message = chain.map((e) => e?.message).find((t): t is NotificationMessageTemplate => isMessageTemplateSet(t));
  return message ? { message } : {};
}

/** A template that does not parse; the message names the event and field. */
export class TemplateValidationError extends Error {}

/** One message template, blank fields dropped and syntax checked (throws naming the field). */
function cleanMessage(t: NotificationMessageTemplate | undefined, where: string): NotificationMessageTemplate | undefined {
  if (!t) return undefined;
  const out: NotificationMessageTemplate = {};
  for (const part of ['title', 'body'] as const) {
    const value = t[part];
    if (!value?.trim()) continue;
    const problem = validateTemplate(value);
    if (problem) throw new TemplateValidationError(`Template for ${where} (message ${part}): ${problem}`);
    out[part] = value;
  }
  if (t.image && t.image !== 'auto') out.image = t.image;
  return Object.keys(out).length ? out : undefined;
}

function cleanEmail(t: NotificationEmailTemplate | undefined, where: string): NotificationEmailTemplate | undefined {
  if (!t) return undefined;
  const out: NotificationEmailTemplate = {};
  for (const part of ['subject', 'headline', 'body', 'buttonLabel'] as const) {
    const value = t[part];
    if (!value?.trim()) continue;
    const problem = validateTemplate(value);
    if (problem) throw new TemplateValidationError(`Template for ${where} (email ${part}): ${problem}`);
    out[part] = value;
  }
  if (t.resendTemplate?.trim()) out.resendTemplate = t.resendTemplate.trim();
  if (t.image && t.image !== 'auto') out.image = t.image;
  if (t.banner && t.banner !== 'auto') out.banner = t.banner;
  if (t.showDetails === false) out.showDetails = false;
  return Object.keys(out).length ? out : undefined;
}

/** A template entry with blank parts dropped; throws (message) on syntax errors. */
export function cleanTemplateEntry(entry: NotificationTemplateEntry, key: string): NotificationTemplateEntry {
  const message = cleanMessage(entry.message, key);
  const email = cleanEmail(entry.email, key);
  return { ...(message ? { message } : {}), ...(email ? { email } : {}) };
}

/**
 * Rule template overrides keyed by a known key, blank ones dropped, syntax checked. Returns
 * an error message instead of throwing so the caller can map it to its own error type.
 */
export function cleanTemplateEntries(entries: NotificationTemplateEntries): { ok: true; value: NotificationTemplateEntries } | { ok: false; error: string } {
  const out: NotificationTemplateEntries = {};
  try {
    for (const [key, entry] of Object.entries(entries)) {
      if (!TEMPLATE_ENTRY_KEYS.has(key)) return { ok: false, error: `Unknown template event "${key}"` };
      const clean = cleanTemplateEntry(entry, key);
      if (clean.message || clean.email) out[key] = clean;
    }
  } catch (err) {
    if (err instanceof TemplateValidationError) return { ok: false, error: err.message };
    throw err;
  }
  return { ok: true, value: out };
}
