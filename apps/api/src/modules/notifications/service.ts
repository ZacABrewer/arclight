import { and, asc, count, eq, inArray, lt } from 'drizzle-orm';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  createAgent,
  NotificationError,
  uniqueAddresses,
  parseAgentSettings,
  redactSecrets,
  TEMPLATE_KEYS,
  TEMPLATE_VARIABLES,
  testEvent,
  validateTemplate,
  type MessageTemplates,
  type NotificationAgent,
  type NotificationAgentKind,
  type NotificationEvent,
  type ResolvedTemplate,
} from '@arclight/notifications';
import {
  channelOf,
  hasRecipients,
  NOTIFICATION_TRIGGERS,
  NotificationInput,
  NotificationRuleInput,
  NotificationSampleKind,
  NotificationTemplateEntry,
  NotificationTestRequest,
  type NotificationCatalog,
  type NotificationConnection,
  type NotificationRecipientOption,
  type NotificationRecipients,
  type NotificationRule,
  type NotificationRuleInputRaw,
  type NotificationRuleTestResult,
  type NotificationSampleItem,
  type NotificationTemplateLibrary,
  type NotificationDelivery,
  type NotificationPreview,
  type NotificationPreviewRequest,
  type NotificationTemplateMeta,
  type NotificationTemplates,
  type NotificationInputRaw,
  type NotificationSchema,
  type NotificationTestAllResult,
  type NotificationTestResult,
  type NotificationTrigger,
  type QuietHoursSettings,
} from '@arclight/shared';
import type { Db } from '../../db/index.js';
import { tags as tagsTable } from '../../db/schema.js';
import { getSection } from '../settings/service.js';
import { allSchemas, capabilitiesFrom, maskSettings, supportedEventsFor, TRIGGER_EVENT, unmaskSettings } from './fields.js';
import { bypassesQuietHours, isQuietAt } from './quiet-hours.js';
import {
  notificationHeld,
  notificationRules,
  notifications,
  type HeldReason,
  type NotificationHeldRow,
  type NotificationRow,
  type NotificationRuleRow,
} from './schema.js';
import { DeliveryLog, passesFilters, RateLimiter, realSleep, sendWithRetry, targetKey, type Sleep } from './delivery.js';
import {
  cleanTemplateEntries,
  eventsFromFlags,
  hasAnyFlag,
  migrateConnectionsToRules,
  resolveTemplate,
  ruleFromConnection,
  ruleWantsEvent,
  RULE_EVENT_KEYS,
  TemplateValidationError,
  uniqueRuleName,
  type TemplateLibrary,
} from './rules.js';
import { recipientOptions, recipientsKey, resolveRecipients, settingsForRecipients, unknownUserIds } from './recipients.js';
import { buildCatalog, deleteLibraryEntry, libraryEntries, putLibraryEntry, readLibrary, renderPreview, sampleItems, TemplateKeyError } from './templates.js';

export type NotificationsErrorCode = 'NOT_FOUND' | 'VALIDATION' | 'CONFLICT';

export class NotificationsError extends Error {
  constructor(
    readonly code: NotificationsErrorCode,
    message: string,
    options: { cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'NotificationsError';
  }
}

/** How a factory-built agent may reach the network (personal destinations: by owner role). */
export interface AgentContext {
  /** Loopback / LAN targets allowed: true only for admin-owned destinations. */
  allowPrivate: boolean;
}

/**
 * Builds an agent from validated settings. Personal destinations pass their own `templates`;
 * the system dispatcher passes the `template` it resolved for the delivery (rule overrides,
 * then the template library), which replaces `templates`. Injected in tests.
 */
export type AgentFactory = (
  kind: NotificationAgentKind,
  settings: unknown,
  templates?: MessageTemplates,
  context?: AgentContext,
  template?: ResolvedTemplate,
) => NotificationAgent;

/** Personal destinations hear about library events (watchlist titles) from the dispatcher. */
export interface LibraryEventListener {
  libraryEvent(event: NotificationEvent): Promise<unknown>;
}

export interface NotificationsServiceOptions {
  db: Db;
  log?: Logger;
  agentFactory?: AgentFactory;
  now?: () => Date;
  instanceName?: string;
  /** Quiet hours in effect; defaults to the `alerts` settings section. */
  quietHours?: () => QuietHoursSettings;
  /** Waits between retries. Injected in tests. */
  sleep?: Sleep;
  /** Shared with the personal destinations so both write one log. */
  deliveries?: DeliveryLog;
  limiter?: RateLimiter;
}

export interface DispatchOutcome {
  /** The service (connection) id. */
  id: number;
  name: string;
  /** The notification (rule) that sent it; absent for personal destinations and old held alerts. */
  ruleId?: number;
  ok: boolean;
  error?: string;
  /** Held for quiet hours (or the rate limit) rather than sent. */
  held?: boolean;
  /** Held because the connection's rate limit was reached. */
  rateLimited?: boolean;
  /** Attempts made (retries included). */
  attempts?: number;
}

/** Held alerts older than this are dropped instead of delivered (the connection kept failing). */
export const HELD_ALERT_MAX_AGE_MS = 7 * 86_400_000;

/** Per-connection delivery health, in memory (feeds the notification health check). */
export interface ConnectionStatus {
  consecutiveFailures: number;
  lastError?: string;
  lastFailureAt?: string;
  lastSuccessAt?: string;
}

export class NotificationsService {
  private readonly db: Db;
  private readonly log: Logger | undefined;
  private readonly factory: AgentFactory;
  private readonly now: () => Date;
  private readonly instanceName: string;
  private readonly status = new Map<number, ConnectionStatus>();
  private readonly quietHours: () => QuietHoursSettings;
  private readonly sleep: Sleep;
  readonly deliveryLog: DeliveryLog;
  readonly limiter: RateLimiter;
  private listener: LibraryEventListener | undefined;

  constructor(options: NotificationsServiceOptions) {
    this.db = options.db;
    this.log = options.log;
    this.factory =
      options.agentFactory ??
      ((kind, settings, templates, _context, template) => createAgent(kind, settings, template ? { template } : templates ? { templates } : {}));
    this.now = options.now ?? (() => new Date());
    this.instanceName = options.instanceName ?? 'Arclight';
    this.quietHours = options.quietHours ?? (() => readQuietHours(this.db));
    this.sleep = options.sleep ?? realSleep;
    this.deliveryLog = options.deliveries ?? new DeliveryLog(this.db, this.now);
    this.limiter = options.limiter ?? new RateLimiter();
    try {
      const created = migrateConnectionsToRules(this.db, this.now());
      if (created > 0) this.log?.info({ created }, 'turned notification connections into services and notifications');
    } catch (err) {
      this.log?.warn({ err }, 'could not turn notification connections into notifications');
    }
  }

  /** Personal destinations subscribe here for watchlist (import) events. */
  setLibraryListener(listener: LibraryEventListener | undefined): void {
    this.listener = listener;
  }

  // ---- CRUD ------------------------------------------------------------------------------

  list(): NotificationConnection[] {
    return this.rows().map((r) => this.resource(r));
  }

  get(id: number): NotificationConnection {
    return this.resource(this.requireRow(id));
  }

  private resource(row: NotificationRow): NotificationConnection {
    return { ...toResource(row), status: this.deliveryLog.status({ notificationId: row.id }) };
  }

  /** The delivery log of one connection, newest first. */
  deliveries(id: number): NotificationDelivery[] {
    this.requireRow(id);
    return this.deliveryLog.list({ notificationId: id });
  }

  // ---- templates -----------------------------------------------------------------------------

  templateMeta(): NotificationTemplateMeta {
    return { keys: [...TEMPLATE_KEYS], variables: TEMPLATE_VARIABLES.map((v) => ({ ...v })) };
  }

  /**
   * Render `template` against a sample of the event key (`default`: a sample import), built
   * from a real library item when there is one. The email channel also returns the HTML.
   */
  preview(req: NotificationPreviewRequest): NotificationPreview {
    try {
      return renderPreview(this.db, req, this.instanceName, this.now());
    } catch (err) {
      if (err instanceof TemplateKeyError) throw new NotificationsError('VALIDATION', err.message);
      throw err;
    }
  }

  private catalogCache: NotificationCatalog | undefined;

  /** Event catalog, variables, image slots and the built-in text of every event. */
  catalog(): NotificationCatalog {
    this.catalogCache ??= buildCatalog(this.instanceName, this.now());
    return this.catalogCache;
  }

  /** Library items a preview can use. */
  sampleItems(kind: string): NotificationSampleItem[] {
    const parsed = NotificationSampleKind.safeParse(kind);
    if (!parsed.success) throw new NotificationsError('VALIDATION', 'kind must be movie, series, album or book');
    try {
      return sampleItems(this.db, parsed.data);
    } catch {
      return [];
    }
  }

  // ---- template library ----------------------------------------------------------------------

  templateLibrary(): NotificationTemplateLibrary {
    return libraryEntries(this.db);
  }

  /** Store the library template of `key` (all parts blank: remove it). Returns what was stored. */
  putLibraryTemplate(key: string, raw: unknown): NotificationTemplateEntry {
    const parsed = NotificationTemplateEntry.safeParse(raw);
    if (!parsed.success) throw new NotificationsError('VALIDATION', z.prettifyError(parsed.error));
    try {
      return putLibraryEntry(this.db, key, parsed.data, this.now());
    } catch (err) {
      if (err instanceof TemplateKeyError || err instanceof TemplateValidationError) throw new NotificationsError('VALIDATION', err.message);
      throw err;
    }
  }

  deleteLibraryTemplate(key: string): void {
    deleteLibraryEntry(this.db, key);
  }

  schemas(): NotificationSchema[] {
    return allSchemas();
  }

  create(raw: NotificationInputRaw): NotificationConnection {
    const values = this.normalize(raw, null);
    this.assertUniqueName(values.name, null);
    const now = this.now().toISOString();
    const row = this.db
      .insert(notifications)
      .values({ ...values, addedAt: now, updatedAt: now })
      .returning()
      .get();
    // An older client choosing events on the connection: those become a notification.
    if (hasAnyFlag(row)) this.db.insert(notificationRules).values(ruleFromConnection(row, uniqueRuleName(this.db, row.name), now)).run();
    return this.resource(row);
  }

  update(id: number, raw: NotificationInputRaw): NotificationConnection {
    const existing = this.requireRow(id);
    const values = this.normalize(raw, existing);
    this.assertUniqueName(values.name, id);
    const row = this.db
      .update(notifications)
      .set({ ...values, updatedAt: this.now().toISOString() })
      .where(eq(notifications.id, id))
      .returning()
      .get();
    if (!row) throw notFound(id);
    this.status.delete(id);
    this.limiter.forget(targetKey({ notificationId: id }));
    this.syncLegacyRule(existing, row);
    return this.resource(row);
  }

  /**
   * An older client changed a connection's trigger flags: keep the notification made from that
   * connection in step (or make one). Saves that leave the flags alone touch no notification.
   */
  private syncLegacyRule(before: NotificationRow, after: NotificationRow): void {
    const changed = NOTIFICATION_TRIGGERS.some((t) => before[t] !== after[t]) || before.includeHealthWarnings !== after.includeHealthWarnings;
    if (!changed) return;
    const now = this.now().toISOString();
    const linked = this.db.select().from(notificationRules).where(eq(notificationRules.sourceNotificationId, after.id)).get();
    if (linked) {
      this.db
        .update(notificationRules)
        .set({ events: eventsFromFlags(after), includeHealthWarnings: after.includeHealthWarnings, updatedAt: now })
        .where(eq(notificationRules.id, linked.id))
        .run();
    } else if (hasAnyFlag(after)) {
      this.db.insert(notificationRules).values(ruleFromConnection(after, uniqueRuleName(this.db, after.name), now)).run();
    }
  }

  /** Deletes the service and takes it out of every notification that sends through it. */
  delete(id: number): void {
    this.requireRow(id);
    this.db.transaction((tx) => {
      for (const rule of tx.select().from(notificationRules).all()) {
        const uses = rule.serviceIds.includes(id);
        if (!uses && rule.sourceNotificationId !== id) continue;
        tx.update(notificationRules)
          .set({
            serviceIds: rule.serviceIds.filter((s) => s !== id),
            ...(rule.sourceNotificationId === id ? { sourceNotificationId: null } : {}),
            ...(uses ? { updatedAt: this.now().toISOString() } : {}),
          })
          .where(eq(notificationRules.id, rule.id))
          .run();
      }
      tx.delete(notifications).where(eq(notifications.id, id)).run();
    });
    this.status.delete(id);
  }

  // ---- notifications (rules) -----------------------------------------------------------------

  listRules(): NotificationRule[] {
    return this.ruleRows().map((r) => this.ruleResource(r));
  }

  getRule(id: number): NotificationRule {
    return this.ruleResource(this.requireRule(id));
  }

  createRule(raw: NotificationRuleInputRaw): NotificationRule {
    const values = this.normalizeRule(raw);
    this.assertUniqueRuleName(values.name, null);
    const now = this.now().toISOString();
    const row = this.db
      .insert(notificationRules)
      .values({ ...values, addedAt: now, updatedAt: now })
      .returning()
      .get();
    return this.ruleResource(row);
  }

  updateRule(id: number, raw: NotificationRuleInputRaw): NotificationRule {
    this.requireRule(id);
    const values = this.normalizeRule(raw);
    this.assertUniqueRuleName(values.name, id);
    const row = this.db
      .update(notificationRules)
      .set({ ...values, updatedAt: this.now().toISOString() })
      .where(eq(notificationRules.id, id))
      .returning()
      .get();
    if (!row) throw ruleNotFound(id);
    return this.ruleResource(row);
  }

  /** Deletes the notification; alerts it held are dropped. */
  deleteRule(id: number): void {
    this.requireRule(id);
    this.db.delete(notificationHeld).where(eq(notificationHeld.ruleId, id)).run();
    this.db.delete(notificationRules).where(eq(notificationRules.id, id)).run();
  }

  /** The delivery log of one notification across its services, newest first. */
  ruleDeliveries(id: number): NotificationDelivery[] {
    this.requireRule(id);
    return this.deliveryLog.list({ ruleId: id });
  }

  /** Sends a `test` event through every service of the notification, with its test template. */
  async testRule(id: number): Promise<NotificationRuleTestResult> {
    const rule = this.requireRule(id);
    const services = new Map(this.rows().map((r) => [r.id, r]));
    const library = readLibrary(this.db);
    const addresses = resolveRecipients(this.db, rule.recipients);
    const results: NotificationRuleTestResult = [];
    for (const serviceId of rule.serviceIds) {
      const row = services.get(serviceId);
      if (!row) continue;
      const event = testEvent(this.instanceName, this.now);
      const template = resolveTemplate(rule.templates, library, event, row.implementation);
      let result: NotificationTestResult;
      try {
        const agent = this.factory(row.implementation, settingsForRecipients(row, addresses), undefined, undefined, template);
        await agent.send(event);
        result = { ok: true };
      } catch (err) {
        result = {
          ok: false,
          message: redactSecrets(errorMessage(err), row.settings),
          ...(err instanceof NotificationError ? { code: err.code } : {}),
        };
      }
      this.record(row.id, result.ok ? undefined : (result.message ?? 'test failed'));
      this.deliveryLog.add(
        { notificationId: row.id },
        { event, template, ruleId: rule.id, state: result.ok ? 'sent' : 'failed', error: result.message, code: result.code, test: true },
      );
      results.push({ serviceId: row.id, name: row.name, ...result });
    }
    return results;
  }

  /** Raw rule rows, by id. */
  ruleRows(): NotificationRuleRow[] {
    return this.db.select().from(notificationRules).orderBy(asc(notificationRules.id)).all();
  }

  private ruleResource(row: NotificationRuleRow): NotificationRule {
    return {
      id: row.id,
      name: row.name,
      enabled: row.enabled,
      events: row.events,
      serviceIds: row.serviceIds,
      filters: row.filters,
      tags: row.tags,
      includeHealthWarnings: row.includeHealthWarnings,
      respectQuietHours: row.respectQuietHours,
      quietHours: row.quietHours ?? null,
      templates: row.templates,
      recipients: { userIds: row.recipients?.userIds ?? [], emails: row.recipients?.emails ?? [] },
      status: this.deliveryLog.status({ ruleId: row.id }),
      addedAt: row.addedAt,
      updatedAt: row.updatedAt,
    };
  }

  private normalizeRule(raw: NotificationRuleInputRaw) {
    const parsed = NotificationRuleInput.safeParse(raw);
    if (!parsed.success) throw new NotificationsError('VALIDATION', z.prettifyError(parsed.error));
    const input = parsed.data;
    const unknownEvent = input.events.find((e) => !RULE_EVENT_KEYS.has(e));
    if (unknownEvent) throw new NotificationsError('VALIDATION', `Unknown event "${unknownEvent}"`);
    const known = new Set(this.rows().map((r) => r.id));
    const missing = input.serviceIds.find((id) => !known.has(id));
    if (missing !== undefined) throw new NotificationsError('VALIDATION', `Service ${missing} does not exist`);
    const templates = cleanTemplateEntries(input.templates);
    if (!templates.ok) throw new NotificationsError('VALIDATION', templates.error);
    const recipients: NotificationRecipients = {
      userIds: [...new Set(input.recipients.userIds)],
      emails: uniqueAddresses(input.recipients.emails),
    };
    const unknownUser = unknownUserIds(this.db, recipients.userIds)[0];
    if (unknownUser !== undefined) throw new NotificationsError('VALIDATION', `User ${unknownUser} does not exist`);
    return {
      name: input.name,
      enabled: input.enabled,
      events: [...new Set(input.events)],
      serviceIds: [...new Set(input.serviceIds)],
      filters: {
        mediaTypes: [...new Set(input.filters.mediaTypes)],
        qualities: [...new Set(input.filters.qualities.map((q) => q.trim()).filter(Boolean))],
        users: [...new Set(input.filters.users)],
      },
      tags: [...new Set(input.tags)],
      includeHealthWarnings: input.includeHealthWarnings,
      respectQuietHours: input.respectQuietHours,
      quietHours: input.quietHours,
      templates: templates.value,
      recipients,
    };
  }

  /** Users with an email address, for the recipient picker of email notifications. */
  recipientOptions(): NotificationRecipientOption[] {
    return recipientOptions(this.db);
  }

  private assertUniqueRuleName(name: string, selfId: number | null): void {
    const clash = this.ruleRows().find((r) => r.id !== selfId && r.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new NotificationsError('CONFLICT', `A notification named "${name}" already exists`);
  }

  private requireRule(id: number): NotificationRuleRow {
    const row = this.db.select().from(notificationRules).where(eq(notificationRules.id, id)).get();
    if (!row) throw ruleNotFound(id);
    return row;
  }

  // ---- tests -------------------------------------------------------------------------------

  /** Sends a `test` event through the candidate configuration (masked secrets are restored). */
  async test(raw: z.input<typeof NotificationTestRequest>): Promise<NotificationTestResult> {
    const parsed = NotificationTestRequest.safeParse(raw);
    if (!parsed.success) throw new NotificationsError('VALIDATION', z.prettifyError(parsed.error));
    const { id, ...candidate } = parsed.data;
    const existing = id === undefined ? null : this.requireRow(id);
    const values = this.normalize(candidate, existing);
    const result = await this.sendTest(values.implementation, values.settings, values.templates);
    // A saved connection keeps the test in its delivery log (the editor shows the last error).
    if (existing) this.logTest(existing.id, values.templates, result);
    return result;
  }

  async testAll(): Promise<NotificationTestAllResult> {
    const results: NotificationTestAllResult = [];
    for (const row of this.rows().filter((r) => r.enabled)) {
      const result = await this.sendTest(row.implementation, row.settings, row.templates);
      this.record(row.id, result.ok ? undefined : (result.message ?? 'test failed'));
      this.logTest(row.id, row.templates, result);
      results.push({ id: row.id, name: row.name, ...result });
    }
    return results;
  }

  private logTest(id: number, templates: NotificationTemplates, result: NotificationTestResult): void {
    this.deliveryLog.add(
      { notificationId: id },
      {
        event: testEvent(this.instanceName, this.now),
        templates,
        state: result.ok ? 'sent' : 'failed',
        error: result.message,
        code: result.code,
        test: true,
      },
    );
  }

  private async sendTest(kind: NotificationAgentKind, settings: Record<string, unknown>, templates: NotificationTemplates): Promise<NotificationTestResult> {
    try {
      const agent = this.factory(kind, settings, templates);
      await agent.send(testEvent(this.instanceName, this.now));
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        message: redactSecrets(err instanceof Error ? err.message : String(err), settings),
        ...(err instanceof NotificationError ? { code: err.code } : {}),
      };
    }
  }

  // ---- dispatch ------------------------------------------------------------------------------

  /**
   * Deliver `event` through the notifications (rules) that want it: each enabled rule whose
   * events, health option, filters and tags accept the event sends it through its services.
   * A service hears an event once even when several rules name it (the first rule by id wins
   * and decides quiet hours and templates). Templates resolve per service: rule overrides,
   * then the template library, then the built-in text. Each service keeps its own rate limit
   * and retries. Resolves once every send settled.
   */
  async dispatch(event: NotificationEvent): Promise<DispatchOutcome[]> {
    const library = this.notifyListener(event);
    const outcomes = await this.dispatchToRules(event);
    await library;
    return outcomes;
  }

  private notifyListener(event: NotificationEvent): Promise<unknown> {
    if (!this.listener || (event.type !== 'import' && event.type !== 'upgrade')) return Promise.resolve();
    return this.listener.libraryEvent(event).catch((err: unknown) => this.log?.warn({ err, event: event.type }, 'personal notifications failed'));
  }

  private async dispatchToRules(event: NotificationEvent): Promise<DispatchOutcome[]> {
    const rules = this.ruleRows().filter((r) => r.enabled && ruleWantsEvent(r, event) && passesFilters(r.filters, event));
    if (rules.length === 0) return [];
    const mediaTags = 'media' in event && event.media ? new Set(event.media.tags) : null;
    const labels = this.tagLabelMap(rules.flatMap((r) => r.tags));
    const tagsMatch = (rule: NotificationRuleRow): boolean =>
      rule.tags.length === 0 ||
      mediaTags === null ||
      rule.tags.some((id) => {
        const label = labels.get(id);
        return label !== undefined && mediaTags.has(label);
      });

    const services = new Map(this.rows().map((r) => [r.id, r]));
    const jobs = planDeliveries(
      rules.filter(tagsMatch),
      services,
      (rule) => resolveRecipients(this.db, rule.recipients),
    );
    if (jobs.length === 0) return [];

    const library = readLibrary(this.db);
    const globalQuiet = this.quietHours();
    const now = this.now();
    // A kill-switch reminder only goes to services that held the original alert.
    const reminder = event.type === 'killSwitch' && event.pausedMinutes !== undefined;

    const outcomes = await Promise.all(
      jobs.map(async ({ rule, row, recipients }): Promise<DispatchOutcome | null> => {
        const target = { notificationId: row.id };
        const base = { id: row.id, name: row.name, ruleId: rule.id };
        const template = resolveTemplate(rule.templates, library, event, row.implementation);
        const log = { event, template, ruleId: rule.id };
        let agent: NotificationAgent;
        try {
          agent = this.factory(row.implementation, settingsForRecipients(row, recipients), undefined, undefined, template);
        } catch (err) {
          const message = redactSecrets(errorMessage(err), row.settings);
          this.log?.warn({ error: message, notification: row.name }, 'notification service is misconfigured');
          this.record(row.id, message);
          this.deliveryLog.add(target, { ...log, state: 'failed', error: message, code: codeOf(err) });
          return { ...base, ok: false, error: message };
        }
        if (!agent.supportedEvents.has(event.type)) return null;
        const holding = rule.respectQuietHours && isQuietAt(rule.quietHours ?? globalQuiet, now);
        if (reminder && !holding) return null;
        const urgent = bypassesQuietHours(event);
        if (holding && !urgent) {
          this.hold(row.id, rule.id, event, 'quiet');
          this.deliveryLog.add(target, { ...log, state: 'held' });
          return { ...base, ok: true, held: true };
        }
        const key = targetKey(target);
        if (urgent) this.limiter.note(key, now.getTime());
        else if (!this.limiter.take(key, row.rateLimitPerMinute, now.getTime())) {
          this.hold(row.id, rule.id, event, 'rate');
          this.deliveryLog.add(target, { ...log, state: 'rateLimited' });
          return { ...base, ok: true, held: true, rateLimited: true };
        }
        const result = await sendWithRetry(() => agent.send(event), {
          maxAttempts: row.maxAttempts,
          sleep: this.sleep,
          redact: (text) => redactSecrets(text, row.settings),
        });
        this.deliveryLog.add(target, {
          ...log,
          state: result.ok ? 'sent' : 'failed',
          attempts: result.attempts,
          error: result.error,
          code: result.code,
        });
        if (result.ok) {
          this.record(row.id, undefined);
          return { ...base, ok: true, attempts: result.attempts };
        }
        this.log?.warn(
          { error: result.error, code: result.code, attempts: result.attempts, notification: row.name, rule: rule.name, event: event.type },
          'notification failed',
        );
        this.record(row.id, result.error ?? 'failed');
        return { ...base, ok: false, error: result.error ?? 'failed', attempts: result.attempts };
      }),
    );
    return outcomes.filter((o): o is DispatchOutcome => o !== null);
  }

  // ---- quiet hours ---------------------------------------------------------------------------

  isQuietNow(): boolean {
    return isQuietAt(this.quietHours(), this.now());
  }

  heldCount(): number {
    return this.db.select({ n: count() }).from(notificationHeld).get()?.n ?? 0;
  }

  private hold(notificationId: number, ruleId: number | null, event: NotificationEvent, reason: HeldReason): void {
    this.db.insert(notificationHeld).values({ notificationId, ruleId, event, heldAt: this.now().toISOString(), reason }).run();
  }

  /**
   * Send each service what was held for it once it may: when the quiet hours of the
   * notification that held it (its own, or the global ones) are over, and when the service's
   * rate limit has room again. One alert goes as itself, more as a single `heldAlerts` batch
   * (dressed by the first alert's notification). Delivered (and expired) rows are deleted; a
   * failed send keeps them for the next try. Alerts held before notifications existed (no
   * rule) follow the service's own old settings. Returns the number of alerts delivered.
   */
  async flushHeld(): Promise<number> {
    const cutoff = new Date(this.now().getTime() - HELD_ALERT_MAX_AGE_MS).toISOString();
    this.db.delete(notificationHeld).where(lt(notificationHeld.heldAt, cutoff)).run();
    const held = this.db.select().from(notificationHeld).orderBy(asc(notificationHeld.id)).all();
    if (held.length === 0) return 0;
    const rows = new Map(this.rows().map((r) => [r.id, r]));
    const rules = new Map(this.ruleRows().map((r) => [r.id, r]));
    // Email services send held alerts once per recipient set: alerts held by notifications
    // with different recipients never share an email.
    const addressesOf = new Map<number, string[]>();
    const heldAddresses = (h: NotificationHeldRow): string[] => {
      const rule = h.ruleId != null ? rules.get(h.ruleId) : undefined;
      if (!rule || channelOf(rows.get(h.notificationId)?.implementation ?? '') !== 'email') return [];
      let addresses = addressesOf.get(rule.id);
      if (!addresses) addressesOf.set(rule.id, (addresses = resolveRecipients(this.db, rule.recipients)));
      return addresses;
    };
    const groups = new Map<string, { id: number; addresses: string[]; items: NotificationHeldRow[] }>();
    for (const h of held) {
      const addresses = heldAddresses(h);
      const key = `${h.notificationId}|${recipientsKey(addresses)}`;
      const group = groups.get(key) ?? { id: h.notificationId, addresses, items: [] };
      group.items.push(h);
      groups.set(key, group);
    }
    const library: TemplateLibrary = readLibrary(this.db);
    const globalQuiet = this.quietHours();
    const now = this.now();
    let delivered = 0;
    for (const { id, addresses, items } of groups.values()) {
      const row = rows.get(id);
      if (!row || !row.enabled) {
        this.db.delete(notificationHeld).where(inArray(notificationHeld.id, items.map((h) => h.id))).run();
        continue;
      }
      const first = items[0]!;
      const rule = first.ruleId != null ? rules.get(first.ruleId) : undefined;
      const quiet = rule ? { respect: rule.respectQuietHours, hours: rule.quietHours } : { respect: row.respectQuietHours, hours: row.quietHours };
      // Nothing leaves while the quiet hours last, rate-limited alerts included.
      if (quiet.respect && isQuietAt(quiet.hours ?? globalQuiet, now)) continue;
      const key = targetKey({ notificationId: id });
      if (!this.limiter.hasRoom(key, row.rateLimitPerMinute, now.getTime())) continue;
      const ids = items.map((h) => h.id);
      const event: NotificationEvent =
        items.length === 1
          ? first.event
          : {
              type: 'heldAlerts',
              instanceName: first.event.instanceName,
              timestamp: now.toISOString(),
              ...(first.event.applicationUrl ? { applicationUrl: first.event.applicationUrl } : {}),
              events: items.map((h) => h.event),
              heldSince: first.heldAt,
            };
      this.limiter.note(key, now.getTime());
      // Old held rows (no notification) keep the connection's own templates.
      const template = first.ruleId != null ? resolveTemplate(rule?.templates, library, event, row.implementation) : undefined;
      let agent: NotificationAgent;
      try {
        const settings = settingsForRecipients(row, addresses);
        agent = template ? this.factory(row.implementation, settings, undefined, undefined, template) : this.factory(row.implementation, settings, row.templates);
      } catch (err) {
        this.record(id, redactSecrets(errorMessage(err), row.settings));
        continue;
      }
      const result = await sendWithRetry(() => agent.send(event), {
        maxAttempts: row.maxAttempts,
        sleep: this.sleep,
        redact: (text) => redactSecrets(text, row.settings),
      });
      this.deliveryLog.add(
        { notificationId: id },
        {
          event,
          ...(template ? { template } : { templates: row.templates }),
          ruleId: rule?.id,
          state: result.ok ? 'sent' : 'failed',
          attempts: result.attempts,
          error: result.error,
          code: result.code,
        },
      );
      if (result.ok) {
        this.record(id, undefined);
        this.db.delete(notificationHeld).where(and(eq(notificationHeld.notificationId, id), inArray(notificationHeld.id, ids))).run();
        delivered += items.length;
      } else {
        this.log?.warn({ error: result.error, notification: row.name, held: items.length }, 'could not deliver held alerts');
        this.record(id, result.error ?? 'failed');
      }
    }
    return delivered;
  }

  /** Delivery health per connection id since process start. */
  connectionStatuses(): Map<number, ConnectionStatus> {
    return new Map(this.status);
  }

  /** Enabled connections whose stored settings no longer validate, with the reason. */
  misconfigured(): Array<{ id: number; name: string; error: string }> {
    return this.rows()
      .filter((r) => r.enabled)
      .flatMap((r) => {
        try {
          parseAgentSettings(r.implementation, r.settings);
          return [];
        } catch (err) {
          return [{ id: r.id, name: r.name, error: errorMessage(err) }];
        }
      });
  }

  /** Raw rows (unmasked). For other api modules (health checks); never serve these. */
  rows(): NotificationRow[] {
    return this.db.select().from(notifications).orderBy(asc(notifications.id)).all();
  }

  // ---- helpers ------------------------------------------------------------------------------

  private record(id: number, error: string | undefined): void {
    const nowIso = this.now().toISOString();
    const prev = this.status.get(id) ?? { consecutiveFailures: 0 };
    if (error === undefined) {
      this.status.set(id, { ...prev, consecutiveFailures: 0, lastSuccessAt: nowIso });
    } else {
      this.status.set(id, { ...prev, consecutiveFailures: prev.consecutiveFailures + 1, lastError: error, lastFailureAt: nowIso });
    }
  }

  private tagLabelMap(ids: number[]): Map<number, string> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    return new Map(
      this.db
        .select()
        .from(tagsTable)
        .where(inArray(tagsTable.id, unique))
        .all()
        .map((t) => [t.id, t.label]),
    );
  }

  private normalize(raw: NotificationInputRaw, existing: NotificationRow | null) {
    const parsed = NotificationInput.safeParse(raw);
    if (!parsed.success) throw new NotificationsError('VALIDATION', z.prettifyError(parsed.error));
    const input = parsed.data;
    const stored = existing && existing.implementation === input.implementation ? existing.settings : null;
    const merged = unmaskSettings(input.settings, stored);
    let settings: Record<string, unknown>;
    try {
      settings = parseAgentSettings(input.implementation, merged) as Record<string, unknown>;
    } catch (err) {
      throw new NotificationsError('VALIDATION', errorMessage(err), { cause: err });
    }
    // Triggers the agent cannot serve are stored off so the UI and dispatch agree.
    const supported = supportedEventsFor(input.implementation, settings);
    const triggers = Object.fromEntries(
      NOTIFICATION_TRIGGERS.map((t) => [t, input[t] && supported.has(TRIGGER_EVENT[t])]),
    ) as Record<NotificationTrigger, boolean>;
    return {
      name: input.name,
      implementation: input.implementation,
      enabled: input.enabled,
      ...triggers,
      includeHealthWarnings: input.includeHealthWarnings,
      respectQuietHours: input.respectQuietHours,
      tags: [...new Set(input.tags)],
      settings,
      filters: {
        mediaTypes: [...new Set(input.filters.mediaTypes)],
        qualities: [...new Set(input.filters.qualities.map((q) => q.trim()).filter(Boolean))],
        users: [...new Set(input.filters.users)],
      },
      templates: normalizeTemplates(input.templates),
      quietHours: input.quietHours,
      rateLimitPerMinute: input.rateLimitPerMinute,
      maxAttempts: input.maxAttempts,
    };
  }

  private assertUniqueName(name: string, selfId: number | null): void {
    const clash = this.rows().find((r) => r.id !== selfId && r.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new NotificationsError('CONFLICT', `A notification named "${name}" already exists`);
  }

  private requireRow(id: number): NotificationRow {
    const row = this.db.select().from(notifications).where(eq(notifications.id, id)).get();
    if (!row) throw notFound(id);
    return row;
  }
}

export interface PlannedDelivery {
  rule: NotificationRuleRow;
  row: NotificationRow;
  /** Email services: the addresses this delivery goes to (Bcc). Undefined: the service's own To. */
  recipients?: string[];
}

/**
 * Which rule sends `event` through which service, rules in id order. A service hears an event
 * once (the first rule decides quiet hours and templates), except email services, which
 * dedupe per address: a later rule still sends to the addresses earlier rules did not cover,
 * so two notifications with different recipients on one email service both arrive and nobody
 * gets the same alert twice. A rule without (resolvable) recipients uses the service's own
 * To list, once per service.
 */
export function planDeliveries(
  rules: readonly NotificationRuleRow[],
  services: ReadonlyMap<number, NotificationRow>,
  resolve: (rule: NotificationRuleRow) => string[],
): PlannedDelivery[] {
  const seen = new Set<number>();
  const covered = new Map<number, Set<string>>();
  const fallbackSent = new Set<number>();
  const resolved = new Map<number, string[]>();
  const jobs: PlannedDelivery[] = [];
  for (const rule of rules) {
    for (const serviceId of rule.serviceIds) {
      const row = services.get(serviceId);
      if (!row || !row.enabled) continue;
      if (channelOf(row.implementation) !== 'email') {
        if (seen.has(serviceId)) continue;
        seen.add(serviceId);
        jobs.push({ rule, row });
        continue;
      }
      let addresses = resolved.get(rule.id);
      if (!addresses) resolved.set(rule.id, (addresses = hasRecipients(rule.recipients) ? resolve(rule) : []));
      if (addresses.length === 0) {
        if (fallbackSent.has(serviceId)) continue;
        fallbackSent.add(serviceId);
        jobs.push({ rule, row });
        continue;
      }
      const done = covered.get(serviceId) ?? new Set<string>();
      covered.set(serviceId, done);
      const fresh = addresses.filter((a) => !done.has(a.toLowerCase()));
      if (fresh.length === 0) continue;
      for (const a of fresh) done.add(a.toLowerCase());
      jobs.push({ rule, row, recipients: fresh });
    }
  }
  return jobs;
}

/** Trigger flag (and health severity rule) check for one connection. */
export function wantsEvent(row: Pick<NotificationRow, NotificationTrigger | 'includeHealthWarnings'>, event: NotificationEvent): boolean {
  switch (event.type) {
    case 'test':
      return true;
    case 'grab':
      return row.onGrab;
    case 'import':
      return row.onDownload;
    case 'upgrade':
      return row.onUpgrade;
    case 'rename':
      return row.onRename;
    case 'mediaAdded':
      return event.media.mediaType === 'series' ? row.onSeriesAdd : row.onMovieAdd;
    case 'mediaDeleted':
      return event.media.mediaType === 'series' ? row.onSeriesDelete : row.onMovieDelete;
    case 'fileDeleted':
      return row.onFileDelete;
    case 'healthIssue':
    case 'healthRestored': {
      const enabled = event.type === 'healthIssue' ? row.onHealthIssue : row.onHealthRestored;
      if (!enabled) return false;
      if (event.health.status === 'error') return true;
      return event.health.status === 'warning' && row.includeHealthWarnings;
    }
    case 'applicationUpdate':
      return row.onApplicationUpdate;
    case 'manualInteractionRequired':
      return row.onManualInteractionRequired;
    case 'requestCreated':
      return row.onRequestCreated;
    case 'requestApproved':
      return row.onRequestApproved;
    case 'requestDeclined':
      return row.onRequestDeclined;
    case 'requestAvailable':
      return row.onRequestAvailable;
    case 'issueCreated':
      return row.onIssueCreated;
    case 'issueUpdated':
      return row.onIssueUpdated;
    case 'retention':
      // Retention removes movies and series, so it follows the delete flags.
      return row.onMovieDelete || row.onSeriesDelete;
    case 'healthScan':
      // Broken library files are a health matter: they follow the health issue flag.
      return row.onHealthIssue;
    case 'fileTranscoded':
      // The file on disk changed name/format in place, like a rename.
      return row.onRename;
    case 'requestsDigest':
      // The daily digest goes wherever admins hear about new requests or issues.
      return row.onRequestCreated || row.onIssueCreated;
    case 'downloadStalled':
      return row.onDownloadStalled;
    case 'downloadRejected':
      return row.onDownloadRejected;
    case 'podcastEpisodes':
      return row.onPodcastEpisodes;
    case 'podcastDownload':
      return row.onPodcastDownload;
    case 'killSwitch':
      return row.onKillSwitch;
    case 'killSwitchResumed':
      return row.onKillSwitchResumed;
    case 'importProblem':
      return row.onImportProblem;
    case 'diskSpaceLow':
      return row.onDiskSpaceLow;
    case 'downloadUpdate':
      return row.onDownloadRecovered;
    case 'dailySummary':
      return row.onDailySummary;
    case 'heldAlerts':
      // Built from alerts this connection already accepted.
      return true;
    default:
      // Subtitle events have no connection flags yet.
      return false;
  }
}

function toResource(row: NotificationRow): NotificationConnection {
  const caps = capabilitiesFrom(supportedEventsFor(row.implementation, row.settings));
  const triggers = Object.fromEntries(NOTIFICATION_TRIGGERS.map((t) => [t, row[t]])) as Record<NotificationTrigger, boolean>;
  return {
    id: row.id,
    name: row.name,
    implementation: row.implementation,
    enabled: row.enabled,
    ...triggers,
    includeHealthWarnings: row.includeHealthWarnings,
    respectQuietHours: row.respectQuietHours,
    tags: row.tags,
    settings: maskSettings(row.settings),
    filters: row.filters,
    templates: row.templates,
    quietHours: row.quietHours ?? null,
    rateLimitPerMinute: row.rateLimitPerMinute,
    maxAttempts: row.maxAttempts,
    status: { consecutiveFailures: 0 },
    ...caps,
  };
}

/**
 * Templates keyed by a known event (or `default`), blank ones dropped, syntax checked.
 * Throws VALIDATION naming the template that does not parse.
 */
export function normalizeTemplates(templates: NotificationTemplates): NotificationTemplates {
  const keys = new Set<string>(TEMPLATE_KEYS);
  const out: NotificationTemplates = {};
  for (const [key, template] of Object.entries(templates)) {
    if (!keys.has(key)) throw new NotificationsError('VALIDATION', `Unknown template event "${key}"`);
    const title = template.title?.trim() ? template.title : undefined;
    const body = template.body?.trim() ? template.body : undefined;
    for (const [part, source] of [
      ['title', title],
      ['body', body],
    ] as const) {
      const problem = source === undefined ? undefined : validateTemplate(source);
      if (problem) throw new NotificationsError('VALIDATION', `Template for ${key} (${part}): ${problem}`);
    }
    if (title !== undefined || body !== undefined) {
      out[key] = { ...(title !== undefined ? { title } : {}), ...(body !== undefined ? { body } : {}) };
    }
  }
  return out;
}

/** What the template editor shows: `req.template` rendered against a built-in sample event. */
export function previewTemplate(
  req: NotificationPreviewRequest,
  instanceName: string,
  now: Date,
  applicationUrl = 'https://arclight.example.com',
): NotificationPreview {
  try {
    return renderPreview(null, req, instanceName, now, applicationUrl);
  } catch (err) {
    if (err instanceof TemplateKeyError) throw new NotificationsError('VALIDATION', err.message);
    throw err;
  }
}

function codeOf(err: unknown): string | undefined {
  return err instanceof NotificationError ? err.code : undefined;
}


/** The stored quiet hours; off when they cannot be read (a database without the settings table). */
function readQuietHours(db: Db): QuietHoursSettings {
  try {
    return getSection(db, 'alerts').quietHours;
  } catch {
    return { enabled: false, start: '22:00', end: '07:00', days: [] };
  }
}

function ruleNotFound(id: number): NotificationsError {
  return new NotificationsError('NOT_FOUND', `Notification rule ${id} not found`);
}

function notFound(id: number): NotificationsError {
  return new NotificationsError('NOT_FOUND', `Notification ${id} not found`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

