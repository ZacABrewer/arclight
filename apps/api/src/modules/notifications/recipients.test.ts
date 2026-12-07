import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import { createAgent, NO_RECIPIENTS_MESSAGE, type FetchLike, type NotificationEvent, type ResendEmail } from '@arclight/notifications';
import { createTestDb } from '../../db/test-utils.js';
import { migrationsFolder, type Db } from '../../db/index.js';
import { users } from '../../db/schema.js';
import { recipientOptions, resolveRecipients, settingsForRecipients } from './recipients.js';
import { notificationsRoutes } from './routes.js';
import * as tables from './schema.js';
import { NotificationsService, planDeliveries } from './service.js';

const log = pino({ level: 'silent' });
const NOW = new Date('2026-03-01T12:00:00Z');
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function addUser(db: Db, username: string, email: string | null): number {
  const now = NOW.toISOString();
  return db
    .insert(users)
    .values({ username, usernameKey: username.toLowerCase(), passwordHash: 'disabled$test', email, role: 'user', settings: {}, createdAt: now, updatedAt: now })
    .returning()
    .get().id;
}

interface Sent {
  kind: string;
  settings: Record<string, unknown>;
  emails: ResendEmail[];
}

/** A service whose agents are real, with Resend's HTTP faked and every send recorded. */
async function setup() {
  const db = await createTestDb({ ...tables });
  const sent: Sent[] = [];
  const service = new NotificationsService({
    db,
    log,
    now: () => NOW,
    sleep: async () => {},
    quietHours: () => ({ enabled: false, start: '22:00', end: '07:00', days: [] }),
    agentFactory: (kind, settings, _templates, _context, template) => {
      const record: Sent = { kind, settings: settings as Record<string, unknown>, emails: [] };
      const fetch: FetchLike = async (_url, init) => {
        record.emails.push(JSON.parse(String(init?.body)) as ResendEmail);
        return new Response('{"id":"x"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      const real = createAgent(kind, settings, { fetch, ...(template ? { template } : {}) });
      return {
        kind,
        supportedEvents: real.supportedEvents,
        async send(event: NotificationEvent) {
          sent.push(record);
          await real.send(event);
        },
        async test() {},
      };
    },
  });
  const resend = (name: string, extra: Record<string, unknown> = {}) =>
    service.create({ name, implementation: 'resend', settings: { apiKey: 're_test', from: 'alerts@example.com', ...extra } });
  const hook = (name: string) => service.create({ name, implementation: 'webhook', settings: { url: `https://hooks.example/${name}` } });
  return { db, sent, service, resend, hook };
}

const health: NotificationEvent = {
  type: 'healthIssue',
  instanceName: 'Arclight',
  timestamp: NOW.toISOString(),
  health: { source: 'downloadClients', status: 'error', message: 'Client unreachable' },
};

describe('recipient resolution', () => {
  it('takes users with an email plus custom addresses, deduplicated without regard to case', async () => {
    const { db } = await setup();
    const ann = addUser(db, 'ann', 'Ann@example.com');
    const bob = addUser(db, 'bob', null);
    const cat = addUser(db, 'cat', '  ');
    expect(resolveRecipients(db, { userIds: [ann, bob, cat, 9999, ann], emails: ['ann@EXAMPLE.com', 'ops@example.com', 'OPS@example.com'] })).toEqual([
      'Ann@example.com',
      'ops@example.com',
    ]);
    expect(resolveRecipients(db, { userIds: [], emails: [] })).toEqual([]);
    expect(recipientOptions(db)).toEqual([{ id: ann, username: 'ann', email: 'Ann@example.com' }]);
  });

  it('puts the recipients in Bcc only for email services', () => {
    const email = { implementation: 'resend' as const, settings: { from: 'a@example.com', to: ['fallback@example.com'], cc: ['c@example.com'] } };
    expect(settingsForRecipients(email, ['x@example.com'])).toEqual({ from: 'a@example.com', to: [], cc: [], bcc: ['x@example.com'] });
    expect(settingsForRecipients(email, [])).toBe(email.settings);
    const hook = { implementation: 'webhook' as const, settings: { url: 'https://hooks.example/h' } };
    expect(settingsForRecipients(hook, ['x@example.com'])).toBe(hook.settings);
  });
});

describe('dispatch with per-notification recipients', () => {
  it('sends to the notification recipients in Bcc, addressed to the sender', async () => {
    const { db, service, resend, sent } = await setup();
    const ann = addUser(db, 'ann', 'ann@example.com');
    const svc = resend('Mail', { to: ['fallback@example.com'], cc: ['boss@example.com'] });
    service.createRule({ name: 'Health', events: ['healthIssue'], serviceIds: [svc.id], recipients: { userIds: [ann], emails: ['ops@example.com'] } });
    const [outcome] = await service.dispatch(health);
    expect(outcome).toMatchObject({ ok: true });
    expect(sent).toHaveLength(1);
    const [email] = sent[0]!.emails;
    expect(email!.to).toEqual(['alerts@example.com']);
    expect(email!.cc).toBeUndefined();
    expect(email!.bcc).toEqual(['ann@example.com', 'ops@example.com']);
  });

  it("falls back to the service's own To list when the notification has no recipients", async () => {
    const { service, resend, sent } = await setup();
    const svc = resend('Mail', { to: ['fallback@example.com'] });
    service.createRule({ name: 'Health', events: ['healthIssue'], serviceIds: [svc.id] });
    await service.dispatch(health);
    expect(sent[0]!.emails[0]).toMatchObject({ to: ['fallback@example.com'] });
    expect(sent[0]!.emails[0]!.bcc).toBeUndefined();
  });

  it('logs a clear failure when neither the notification nor the service has recipients', async () => {
    const { service, resend } = await setup();
    const svc = resend('Mail');
    const rule = service.createRule({ name: 'Health', events: ['healthIssue'], serviceIds: [svc.id] });
    const [outcome] = await service.dispatch(health);
    expect(outcome).toMatchObject({ ok: false, error: NO_RECIPIENTS_MESSAGE });
    expect(service.ruleDeliveries(rule.id)).toEqual([expect.objectContaining({ state: 'failed', error: NO_RECIPIENTS_MESSAGE, code: 'invalidSettings' })]);
  });

  it('batches large recipient lists at 50 per Resend email', async () => {
    const { service, resend, sent } = await setup();
    const svc = resend('Mail');
    const emails = Array.from({ length: 75 }, (_, i) => `member${i}@example.com`);
    service.createRule({ name: 'Everyone', events: ['healthIssue'], serviceIds: [svc.id], recipients: { userIds: [], emails } });
    await service.dispatch(health);
    expect(sent[0]!.emails.map((e) => e.bcc?.length)).toEqual([50, 25]);
    expect(sent[0]!.emails.every((e) => e.to.length === 1 && e.to[0] === 'alerts@example.com')).toBe(true);
  });

  it('delivers two notifications on one email service to their own recipients, each address once', async () => {
    const { service, resend, hook, sent } = await setup();
    const svc = resend('Mail', { to: ['fallback@example.com'] });
    const chat = hook('Chat');
    const a = service.createRule({ name: 'A', events: ['healthIssue'], serviceIds: [svc.id, chat.id], recipients: { userIds: [], emails: ['a@example.com', 'shared@example.com'] } });
    const b = service.createRule({ name: 'B', events: ['healthIssue'], serviceIds: [svc.id, chat.id], recipients: { userIds: [], emails: ['SHARED@example.com', 'b@example.com'] } });
    const c = service.createRule({ name: 'C', events: ['healthIssue'], serviceIds: [svc.id], recipients: { userIds: [], emails: ['a@example.com'] } });
    const outcomes = await service.dispatch(health);
    expect(outcomes.map((o) => [o.name, o.ruleId])).toEqual([
      ['Mail', a.id],
      ['Chat', a.id],
      ['Mail', b.id],
    ]);
    const mail = sent.filter((s) => s.kind === 'resend').map((s) => s.emails[0]!.bcc);
    expect(mail).toEqual([['a@example.com', 'shared@example.com'], ['b@example.com']]);
    expect(service.ruleDeliveries(c.id)).toEqual([]);
  });

  it('plans fallback deliveries once per email service', () => {
    const svc = { id: 1, enabled: true, implementation: 'email' } as unknown as tables.NotificationRow;
    const rule = (id: number, emails: string[]) => ({ id, serviceIds: [1], recipients: { userIds: [], emails } }) as unknown as tables.NotificationRuleRow;
    const plan = planDeliveries([rule(1, []), rule(2, []), rule(3, ['x@example.com'])], new Map([[1, svc]]), (r) => r.recipients.emails);
    expect(plan.map((p) => [p.rule.id, p.recipients])).toEqual([
      [1, undefined],
      [3, ['x@example.com']],
    ]);
  });

  it('tests a notification with its recipients', async () => {
    const { db, service, resend, sent } = await setup();
    const ann = addUser(db, 'ann', 'ann@example.com');
    const svc = resend('Mail');
    const rule = service.createRule({ name: 'R', serviceIds: [svc.id], recipients: { userIds: [ann], emails: [] } });
    expect(await service.testRule(rule.id)).toEqual([{ serviceId: svc.id, name: 'Mail', ok: true }]);
    expect(sent[0]!.emails[0]).toMatchObject({ to: ['alerts@example.com'], bcc: ['ann@example.com'] });

    const empty = service.createRule({ name: 'Empty', serviceIds: [svc.id] });
    expect(await service.testRule(empty.id)).toEqual([{ serviceId: svc.id, name: 'Mail', ok: false, message: NO_RECIPIENTS_MESSAGE, code: 'invalidSettings' }]);
  });

  it('holds alerts per recipient set and sends each set its own batch', async () => {
    const db = await createTestDb({ ...tables });
    const sent: Array<Record<string, unknown>> = [];
    let now = new Date('2026-03-01T23:00:00');
    const service = new NotificationsService({
      db,
      log,
      now: () => now,
      sleep: async () => {},
      quietHours: () => ({ enabled: true, start: '22:00', end: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }),
      agentFactory: (kind, settings) => ({
        kind,
        supportedEvents: createAgent(kind, settings).supportedEvents,
        async send() {
          sent.push(settings as Record<string, unknown>);
        },
        async test() {},
      }),
    });
    const svc = service.create({ name: 'Mail', implementation: 'resend', settings: { apiKey: 're_test', from: 'alerts@example.com' } });
    const update: NotificationEvent = { type: 'applicationUpdate', instanceName: 'Arclight', timestamp: NOW.toISOString(), previousVersion: '1', newVersion: '2' };
    service.createRule({ name: 'A', events: ['applicationUpdate'], serviceIds: [svc.id], recipients: { userIds: [], emails: ['a@example.com'] } });
    service.createRule({ name: 'B', events: ['applicationUpdate'], serviceIds: [svc.id], recipients: { userIds: [], emails: ['b@example.com'] } });
    await service.dispatch(update);
    expect(service.heldCount()).toBe(2);
    now = new Date('2026-03-02T08:00:00');
    expect(await service.flushHeld()).toBe(2);
    expect(sent.map((s) => s['bcc'])).toEqual([['a@example.com'], ['b@example.com']]);
  });
});

describe('rule recipients: validation and API', () => {
  async function build() {
    const ctx = await setup();
    const app = Fastify().withTypeProvider<ZodTypeProvider>();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    await app.register(notificationsRoutes(ctx.service), { prefix: '/api/v1' });
    return { ...ctx, app };
  }

  it('stores user ids and addresses, rejects unknown users and bad addresses', async () => {
    const { app, db, resend } = await build();
    const ann = addUser(db, 'ann', 'ann@example.com');
    addUser(db, 'bob', null);
    const svc = resend('Mail');
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/notification/rule',
      payload: { name: 'R', serviceIds: [svc.id], recipients: { userIds: [ann, ann], emails: ['x@example.com', 'X@example.com'] } },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().recipients).toEqual({ userIds: [ann], emails: ['x@example.com'] });
    const plain = await app.inject({ method: 'POST', url: '/api/v1/notification/rule', payload: { name: 'Plain' } });
    expect(plain.json().recipients).toEqual({ userIds: [], emails: [] });

    const badUser = await app.inject({ method: 'POST', url: '/api/v1/notification/rule', payload: { name: 'U', recipients: { userIds: [999], emails: [] } } });
    expect(badUser.statusCode).toBe(400);
    expect(badUser.json().error).toMatch(/User 999 does not exist/);
    const badEmail = await app.inject({ method: 'POST', url: '/api/v1/notification/rule', payload: { name: 'E', recipients: { userIds: [], emails: ['not-an-email'] } } });
    expect(badEmail.statusCode).toBe(400);

    const options = await app.inject({ method: 'GET', url: '/api/v1/notification/recipient-options' });
    expect(options.json()).toEqual([{ id: ann, username: 'ann', email: 'ann@example.com' }]);
  });

  it('accepts email services without a To list and keeps old ones valid', async () => {
    const { service } = await setup();
    expect(service.create({ name: 'New', implementation: 'email', settings: { host: 'smtp.example', from: 'a@example.com' } }).settings['to']).toEqual([]);
    expect(service.create({ name: 'Old', implementation: 'email', settings: { host: 'smtp.example', from: 'a@example.com', to: ['o@example.com'] } }).settings['to']).toEqual([
      'o@example.com',
    ]);
  });
});

describe('0037 migration', () => {
  it('gives existing notifications empty recipients', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arclight-recipients-'));
    dirs.push(dir);
    cpSync(migrationsFolder(), dir, { recursive: true });
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] };
    const later = journal.entries.filter((e) => e.idx >= 37).map((e) => e.tag);
    journal.entries = journal.entries.filter((e) => e.idx < 37);
    writeFileSync(journalPath, JSON.stringify(journal));
    for (const f of readdirSync(dir)) if (later.some((tag) => f === `${tag}.sql`)) rmSync(join(dir, f));

    const sqlite = new Database(':memory:');
    migrate(drizzle(sqlite), { migrationsFolder: dir });
    const columns = () => (sqlite.prepare('PRAGMA table_info(notification_rules)').all() as { name: string }[]).map((c) => c.name);
    expect(columns()).not.toContain('recipients');
    sqlite
      .prepare(`INSERT INTO notification_rules (name, added_at, updated_at) VALUES ('Old', '2026-01-01', '2026-01-01')`)
      .run();
    // Now the shipped set, 0037 included.
    const db = drizzle(sqlite, { schema: tables });
    migrate(db, { migrationsFolder: migrationsFolder() });
    const row = db.select().from(tables.notificationRules).where(eq(tables.notificationRules.name, 'Old')).get();
    expect(row?.recipients).toEqual({ userIds: [], emails: [] });
    sqlite.close();
  });
});
