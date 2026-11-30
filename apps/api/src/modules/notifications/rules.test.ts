import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import {
  createAgent,
  formatEvent,
  templateContext,
  type MediaInfo,
  type NotificationAgentKind,
  type NotificationEvent,
  type ResolvedTemplate,
} from '@arclight/notifications';
import { createTestDb } from '../../db/test-utils.js';
import { albums, albumTypeProfiles, artists, settings } from '../../db/schema.js';
import type { Db } from '../../db/index.js';
import { musicContextFromDb } from './library-context.js';
import { notificationsRoutes } from './routes.js';
import { eventsFromFlags, resolveTemplate, RULES_MIGRATED_KEY } from './rules.js';
import * as tables from './schema.js';
import { NotificationsError, NotificationsService } from './service.js';
import { insertMovie } from './test-support.js';

const log = pino({ level: 'silent' });
const NOW = new Date('2026-03-01T12:00:00Z');

interface Sent {
  url: string;
  event: NotificationEvent;
  template: ResolvedTemplate | undefined;
}

function serviceFor(db: Db, sent: Sent[]) {
  return new NotificationsService({
    db,
    log,
    now: () => NOW,
    sleep: async () => {},
    quietHours: () => ({ enabled: false, start: '22:00', end: '07:00', days: [] }),
    agentFactory: (kind: NotificationAgentKind, s, _templates, _context, template) => {
      const real = createAgent(kind, s);
      const url = String((s as Record<string, unknown>)['url'] ?? kind);
      return {
        kind,
        supportedEvents: real.supportedEvents,
        async send(event) {
          sent.push({ url, event, template });
        },
        async test() {},
      };
    },
  });
}

async function setup() {
  const db = await createTestDb({ ...tables });
  const sent: Sent[] = [];
  const service = serviceFor(db, sent);
  const hook = (name: string, extra: Record<string, unknown> = {}) =>
    service.create({ name, implementation: 'webhook', settings: { url: `https://hooks.example/${name}` }, ...extra });
  return { db, sent, service, hook };
}

const base = { instanceName: 'Arclight', timestamp: '2026-03-01T12:00:00Z' };
const media = (overrides: Partial<MediaInfo> = {}): MediaInfo => ({
  id: 1,
  mediaType: 'series',
  title: 'Show',
  year: 2024,
  tmdbId: 1,
  path: '/tv/Show',
  genres: [],
  tags: [],
  images: [],
  ...overrides,
});
const grab = (m: MediaInfo = media()): NotificationEvent => ({
  ...base,
  type: 'grab',
  media: m,
  release: { title: 'Show.S01E01', quality: 'WEBDL-1080p', qualityVersion: 1, size: 1, customFormats: [], customFormatScore: 0 },
});

describe('template resolution', () => {
  const event = grab(media({ mediaType: 'movie', title: 'Film' }));
  const lib = (entries: Record<string, { message?: { title: string }; email?: { headline: string } }>) =>
    new Map(Object.entries(entries).map(([k, v]) => [k, { message: v.message ?? null, email: v.email ?? null }]));

  it('walks rule key, rule type, library key, library type, rule default, library default', () => {
    const library = lib({ 'grab.movie': { message: { title: 'lib key' } }, grab: { message: { title: 'lib type' } }, default: { message: { title: 'lib default' } } });
    const rule = { 'grab.movie': { message: { title: 'rule key' } }, grab: { message: { title: 'rule type' } }, default: { message: { title: 'rule default' } } };
    expect(resolveTemplate(rule, library, event, 'discord').message?.title).toBe('rule key');
    const { 'grab.movie': _k, ...noKey } = rule;
    expect(resolveTemplate(noKey, library, event, 'discord').message?.title).toBe('rule type');
    const { grab: _t, ...onlyDefault } = noKey;
    expect(resolveTemplate(onlyDefault, library, event, 'discord').message?.title).toBe('lib key');
    library.delete('grab.movie');
    expect(resolveTemplate(onlyDefault, library, event, 'discord').message?.title).toBe('lib type');
    library.delete('grab');
    expect(resolveTemplate(onlyDefault, library, event, 'discord').message?.title).toBe('rule default');
    expect(resolveTemplate({}, library, event, 'discord').message?.title).toBe('lib default');
    expect(resolveTemplate({}, new Map(), event, 'discord')).toEqual({});
  });

  it('resolves per channel: email kinds take the first email template, skipping message-only entries', () => {
    const library = lib({ 'grab.movie': { message: { title: 'chat' } }, default: { email: { headline: 'mail' } } });
    expect(resolveTemplate({}, library, event, 'email')).toEqual({ email: { headline: 'mail' } });
    expect(resolveTemplate({}, library, event, 'resend')).toEqual({ email: { headline: 'mail' } });
    expect(resolveTemplate({}, library, event, 'telegram')).toEqual({ message: { title: 'chat' } });
  });

  it('test events only use templates made for test', () => {
    const test: NotificationEvent = { ...base, type: 'test' };
    const library = lib({ default: { message: { title: 'everything' } }, test: { message: { title: 'testing' } } });
    expect(resolveTemplate({}, library, test, 'discord').message?.title).toBe('testing');
    library.delete('test');
    expect(resolveTemplate({}, library, test, 'discord')).toEqual({});
  });
});

describe('upgrade from connection triggers', () => {
  it('turns each connection into a service plus a notification, once', async () => {
    const db = await createTestDb({ ...tables });
    const now = NOW.toISOString();
    const insert = (name: string, values: Partial<typeof tables.notifications.$inferInsert>) =>
      db
        .insert(tables.notifications)
        .values({ name, implementation: 'webhook', settings: { url: `https://hooks.example/${name}` }, tags: [], addedAt: now, updatedAt: now, ...values })
        .returning()
        .get();
    const movies = insert('Movies', {
      onMovieAdd: true,
      onGrab: true,
      onRename: true,
      templates: { grab: { title: 'Grabbed {{mediaTitle}}' } },
      filters: { mediaTypes: ['movie'], qualities: [], users: [] },
      respectQuietHours: false,
    });
    const mail = insert('Mail', { implementation: 'email', settings: {}, onHealthIssue: true, includeHealthWarnings: true, templates: { default: { body: 'B' } } });
    insert('Idle', {});

    const service = serviceFor(db, []);
    const rules = service.listRules();
    expect(rules.map((r) => r.name)).toEqual(['Movies', 'Mail', 'Idle']);
    const [m, e, idle] = rules;
    expect(m!.events).toEqual(expect.arrayContaining(['mediaAdded.movie', 'grab', 'rename', 'fileTranscoded']));
    expect(m!.events).not.toContain('mediaAdded.series');
    expect(m).toMatchObject({ serviceIds: [movies.id], respectQuietHours: false, filters: { mediaTypes: ['movie'] } });
    expect(m!.templates).toEqual({ grab: { message: { title: 'Grabbed {{mediaTitle}}' } } });
    expect(e!.events).toEqual(['healthIssue', 'healthScan']);
    expect(e).toMatchObject({ serviceIds: [mail.id], includeHealthWarnings: true, templates: { default: { message: { body: 'B' }, email: { body: 'B' } } } });
    expect(idle!.events).toEqual([]);
    expect(db.select().from(settings).all().map((s) => s.key)).toContain(RULES_MIGRATED_KEY);

    // A second start (another service instance) changes nothing.
    serviceFor(db, []);
    expect(serviceFor(db, []).listRules()).toHaveLength(3);
  });

  it('maps every old flag the way dispatch used to read it', () => {
    const none = Object.fromEntries(Object.keys(tables.notifications).map((k) => [k, false]));
    const flags = (f: Record<string, boolean>) => eventsFromFlags({ ...none, ...f } as never);
    expect(flags({ onMovieAdd: true })).toContain('mediaAdded.movie');
    expect(flags({ onSeriesDelete: true })).toEqual(['mediaDeleted.series', 'retention']);
    expect(flags({ onRequestCreated: true })).toEqual(['requestCreated', 'requestsDigest']);
    expect(flags({ onDownloadRecovered: true })).toEqual(['downloadUpdate']);
    expect(flags({ onDownload: true, onUpgrade: true })).toEqual(['import', 'upgrade']);
  });

  it('keeps old clients working: trigger flags on a connection make and update its notification', async () => {
    const { service, hook, sent } = await setup();
    const c = hook('Old', { onGrab: true });
    expect(service.listRules()).toEqual([expect.objectContaining({ name: 'Old', events: ['grab'], serviceIds: [c.id] })]);
    await service.dispatch(grab());
    expect(sent).toHaveLength(1);
    service.update(c.id, { name: 'Old', implementation: 'webhook', settings: { url: 'https://hooks.example/Old' }, onDownload: true });
    expect(service.listRules()[0]!.events).toEqual(['import']);
    // A save without flag changes leaves the notification alone.
    service.updateRule(service.listRules()[0]!.id, { name: 'Old', events: ['grab'], serviceIds: [c.id] });
    service.update(c.id, { name: 'Renamed', implementation: 'webhook', settings: { url: 'https://hooks.example/Old' }, onDownload: true });
    expect(service.listRules()[0]!.events).toEqual(['grab']);
    // A service saved without flags (the new UI) makes no notification.
    hook('New');
    expect(service.listRules()).toHaveLength(1);
  });
});

describe('dispatch through notifications', () => {
  it('sends once per service even when several notifications name it; the first notification wins', async () => {
    const { service, hook, sent } = await setup();
    const [a, b, c] = [hook('A'), hook('B'), hook('C')];
    const first = service.createRule({
      name: 'First',
      events: ['grab'],
      serviceIds: [a.id, b.id],
      templates: { grab: { message: { title: 'First {{mediaTitle}}' } } },
    });
    const second = service.createRule({ name: 'Second', events: ['grab.episode'], serviceIds: [b.id, c.id] });
    service.createRule({ name: 'Off', enabled: false, events: ['grab'], serviceIds: [c.id] });
    service.createRule({ name: 'Imports', events: ['import'], serviceIds: [a.id] });
    service.putLibraryTemplate('grab.episode', { message: { title: 'Library {{mediaTitle}}' } });

    const outcomes = await service.dispatch(grab());
    expect(outcomes.map((o) => [o.name, o.ruleId])).toEqual([
      ['A', first.id],
      ['B', first.id],
      ['C', second.id],
    ]);
    const byUrl = new Map(sent.map((s) => [s.url.split('/').pop(), s.template]));
    expect(sent).toHaveLength(3);
    expect(byUrl.get('A')).toEqual({ message: { title: 'First {{mediaTitle}}' } });
    expect(byUrl.get('B')).toEqual({ message: { title: 'First {{mediaTitle}}' } });
    expect(byUrl.get('C')).toEqual({ message: { title: 'Library {{mediaTitle}}' } });
    expect(service.ruleDeliveries(first.id).map((d) => d.serviceId).sort()).toEqual([a.id, b.id]);
    expect(service.ruleDeliveries(second.id)).toEqual([expect.objectContaining({ serviceId: c.id, ruleId: second.id, state: 'sent', title: expect.stringContaining(': Library Show') })]);
  });

  it('matches specific event keys only for their media kind and skips disabled services', async () => {
    const { service, hook, sent } = await setup();
    const a = hook('A');
    const off = hook('Off', { enabled: false });
    service.createRule({ name: 'Movies', events: ['grab.movie'], serviceIds: [a.id, off.id] });
    expect(await service.dispatch(grab())).toEqual([]);
    await service.dispatch(grab(media({ mediaType: 'movie' })));
    expect(sent.map((s) => s.url)).toEqual(['https://hooks.example/A']);
  });

  it('holds alerts for the notification quiet hours and delivers them with its templates', async () => {
    const db = await createTestDb({ ...tables });
    const sent: Sent[] = [];
    let now = new Date('2026-03-01T23:00:00');
    const service = new NotificationsService({
      db,
      log,
      now: () => now,
      sleep: async () => {},
      quietHours: () => ({ enabled: false, start: '22:00', end: '07:00', days: [] }),
      agentFactory: (kind, s, _t, _c, template) => ({
        kind,
        supportedEvents: createAgent(kind, s).supportedEvents,
        async send(event) {
          sent.push({ url: kind, event, template });
        },
        async test() {},
      }),
    });
    const svc = service.create({ name: 'Hook', implementation: 'webhook', settings: { url: 'https://hooks.example/h' } });
    const rule = service.createRule({
      name: 'Night',
      events: ['grab'],
      serviceIds: [svc.id],
      quietHours: { enabled: true, start: '22:00', end: '07:00', days: [0, 1, 2, 3, 4, 5, 6] },
      templates: { heldAlerts: { message: { title: 'While you slept' } } },
    });
    await service.dispatch(grab());
    await service.dispatch(grab());
    expect(sent).toEqual([]);
    expect(service.heldCount()).toBe(2);
    now = new Date('2026-03-02T08:00:00');
    expect(await service.flushHeld()).toBe(2);
    expect(sent).toEqual([expect.objectContaining({ template: { message: { title: 'While you slept' } } })]);
    expect(sent[0]!.event.type).toBe('heldAlerts');
    expect(service.ruleDeliveries(rule.id).map((d) => d.state)).toEqual(['sent', 'held', 'held']);
  });
});

describe('notification (rule) management', () => {
  it('validates events, services and templates', async () => {
    const { service, hook } = await setup();
    const a = hook('A');
    expect(() => service.createRule({ name: 'X', events: ['nope'] })).toThrow(/Unknown event "nope"/);
    expect(() => service.createRule({ name: 'X', serviceIds: [999] })).toThrow(/Service 999/);
    expect(() => service.createRule({ name: 'X', templates: { grab: { message: { title: '{{#mediaTitle}}' } } } })).toThrow(NotificationsError);
    expect(() => service.createRule({ name: 'X', templates: { bogus: { message: { title: 'x' } } } })).toThrow(/Unknown template event/);
    const ok = service.createRule({ name: 'X', events: ['import.album', 'healthIssue'], serviceIds: [a.id], templates: { grab: { message: { title: ' ' } } } });
    expect(ok).toMatchObject({ events: ['import.album', 'healthIssue'], templates: {}, quietHours: null, status: { consecutiveFailures: 0 } });
    expect(() => service.createRule({ name: 'x' })).toThrow(/already exists/);
  });

  it('deleting a service takes it out of every notification', async () => {
    const { service, hook } = await setup();
    const [a, b] = [hook('A'), hook('B')];
    const rule = service.createRule({ name: 'R', events: ['grab'], serviceIds: [a.id, b.id] });
    service.delete(a.id);
    expect(service.getRule(rule.id).serviceIds).toEqual([b.id]);
  });

  it('tests a notification through each of its services with the test template', async () => {
    const { service, hook, sent } = await setup();
    const [a, b] = [hook('A'), hook('B')];
    service.putLibraryTemplate('test', { message: { title: 'Ping' } });
    const rule = service.createRule({ name: 'R', serviceIds: [a.id, b.id] });
    const results = await service.testRule(rule.id);
    expect(results).toEqual([
      { serviceId: a.id, name: 'A', ok: true },
      { serviceId: b.id, name: 'B', ok: true },
    ]);
    expect(sent.map((s) => [s.event.type, s.template])).toEqual([
      ['test', { message: { title: 'Ping' } }],
      ['test', { message: { title: 'Ping' } }],
    ]);
    expect(service.ruleDeliveries(rule.id)).toHaveLength(2);
    expect(service.ruleDeliveries(rule.id)[0]).toMatchObject({ test: true, ruleId: rule.id, title: expect.stringContaining('Ping') });
  });
});

async function insertAlbum(db: Db) {
  const profile = db
    .insert(albumTypeProfiles)
    .values({ name: 'Standard', primaryTypes: ['Album'], secondaryTypes: [], releaseStatuses: ['Official'] })
    .returning()
    .get();
  const artist = db
    .insert(artists)
    .values({
      mbArtistId: 'mb-artist',
      name: 'Example Band',
      sortName: 'Example Band',
      cleanName: 'exampleband',
      genres: [],
      images: [{ coverType: 'poster', url: 'https://images.example.com/artist.jpg' }],
      links: [],
      aliases: [],
      path: '/music/Example Band',
      rootFolderPath: '/music',
      qualityProfileId: 1,
      albumTypeProfileId: profile.id,
      tags: [],
      added: NOW.toISOString(),
    })
    .returning()
    .get();
  const album = db
    .insert(albums)
    .values({
      artistId: artist.id,
      mbReleaseGroupId: 'mb-rg',
      title: 'Example Album',
      cleanTitle: 'examplealbum',
      primaryType: 'Album',
      secondaryTypes: [],
      year: 2025,
      genres: [],
      images: [{ coverType: 'cover', url: '/local/cover.jpg', remoteUrl: 'https://images.example.com/cover.jpg' }],
      ratings: {},
      added: NOW.toISOString(),
    })
    .returning()
    .get();
  return { artist, album };
}

describe('album covers', () => {
  it('reach posterUrl and albumCoverUrl of music events', async () => {
    const db = await createTestDb({ ...tables });
    const { artist, album } = await insertAlbum(db);
    const ctx = musicContextFromDb(db, artist.id, album.id)!;
    expect(ctx.album?.coverUrl).toBe('https://images.example.com/cover.jpg');
    expect(ctx.artist.imageUrl).toBe('https://images.example.com/artist.jpg');
    const event: NotificationEvent = {
      ...base,
      type: 'grab',
      media: ctx.media,
      artist: ctx.artist,
      ...(ctx.album ? { album: ctx.album } : {}),
      release: { title: 'Example Band - Example Album FLAC', quality: 'FLAC', qualityVersion: 1, size: 1, customFormats: [], customFormatScore: 0 },
    } as NotificationEvent;
    const formatted = formatEvent(event);
    expect(formatted.posterUrl).toBe('https://images.example.com/cover.jpg');
    const vars = templateContext(event, formatted);
    expect(vars['albumCoverUrl']).toBe('https://images.example.com/cover.jpg');
    expect(vars['artistImageUrl']).toBe('https://images.example.com/artist.jpg');
  });
});

describe('catalog, library and preview routes', () => {
  async function build() {
    const ctx = await setup();
    const app = Fastify().withTypeProvider<ZodTypeProvider>();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    await app.register(notificationsRoutes(ctx.service), { prefix: '/api/v1' });
    return { ...ctx, app };
  }

  it('serves the catalog with built-in defaults per key', async () => {
    const { app } = await build();
    const res = await app.inject({ method: 'GET', url: '/api/v1/notification/catalog' });
    expect(res.statusCode).toBe(200);
    const catalog = res.json();
    expect(catalog.events).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'import.movie' }), expect.objectContaining({ key: 'requestCreated' })]));
    expect(catalog.defaults['import.album'].message.title).toBeTruthy();
    expect(catalog.defaults['default'].email.subject).toBeTruthy();
    expect(catalog.variables).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'albumCoverUrl', group: 'Artwork' })]));
    expect(catalog.imageSlots[0]).toEqual({ slot: 'auto', label: 'Automatic' });
  });

  it('stores, lists and removes library templates', async () => {
    const { app } = await build();
    const put = await app.inject({
      method: 'PUT',
      url: '/api/v1/notification/template-library/import.movie',
      payload: { message: { title: 'New: {{mediaTitle}}', image: 'backdrop' }, email: { headline: '', subject: 'S' } },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ message: { title: 'New: {{mediaTitle}}', image: 'backdrop' }, email: { subject: 'S' } });
    expect((await app.inject({ method: 'GET', url: '/api/v1/notification/template-library' })).json()).toEqual({ 'import.movie': put.json() });
    expect((await app.inject({ method: 'PUT', url: '/api/v1/notification/template-library/bogus', payload: {} })).statusCode).toBe(400);
    expect(
      (await app.inject({ method: 'PUT', url: '/api/v1/notification/template-library/grab', payload: { message: { title: '{{#x}}' } } })).statusCode,
    ).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/notification/template-library/import.movie' })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/v1/notification/template-library' })).json()).toEqual({});
  });

  it('previews with a real library item and renders email HTML', async () => {
    const { app, db } = await build();
    const movie = insertMovie(db, { title: 'Real Example Film', images: [{ coverType: 'poster', url: 'https://images.example.com/real.jpg' }] });
    const items = await app.inject({ method: 'GET', url: '/api/v1/notification/sample-items?kind=movie' });
    expect(items.json()).toEqual([expect.objectContaining({ id: movie.id, title: 'Real Example Film' })]);

    const message = await app.inject({
      method: 'POST',
      url: '/api/v1/notification/preview',
      payload: { eventKey: 'import.movie', template: { title: 'Got {{mediaTitle}}' } },
    });
    expect(message.statusCode).toBe(200);
    expect(message.json()).toMatchObject({ title: 'Got Real Example Film', imageUrl: 'https://images.example.com/real.jpg' });

    const email = await app.inject({
      method: 'POST',
      url: '/api/v1/notification/preview',
      payload: {
        eventKey: 'import.movie',
        channel: 'email',
        sampleId: movie.id,
        template: { headline: 'Fresh: {{mediaTitle}}', body: 'Enjoy the show tonight.', buttonLabel: 'Watch now', subject: 'New film' },
      },
    });
    const body = email.json();
    expect(body).toMatchObject({ subject: 'New film', title: 'Fresh: Real Example Film' });
    expect(body.html).toContain('Fresh: Real Example Film');
    expect(body.html).toContain('Enjoy the show tonight.');
    expect(body.html).toContain('Watch now');

    // Older body shape: eventType + message template, synthetic sample for unknown kinds.
    const old = await app.inject({ method: 'POST', url: '/api/v1/notification/preview', payload: { eventType: 'healthIssue', template: { title: 'H' } } });
    expect(old.json()).toMatchObject({ title: 'H' });
    expect((await app.inject({ method: 'POST', url: '/api/v1/notification/preview', payload: { eventKey: 'nope' } })).statusCode).toBe(400);
  });

  it('previews album events with the album cover', async () => {
    const { app, db } = await build();
    await insertAlbum(db);
    const res = await app.inject({ method: 'POST', url: '/api/v1/notification/preview', payload: { eventKey: 'import.album', template: { image: 'albumCover' } } });
    expect(res.json()).toMatchObject({ imageUrl: 'https://images.example.com/cover.jpg' });
    expect(res.json().values['albumCoverUrl']).toBe('https://images.example.com/cover.jpg');
  });

  it('serves notification CRUD, test and deliveries', async () => {
    const { app, hook } = await build();
    const a = hook('A');
    const created = await app.inject({ method: 'POST', url: '/api/v1/notification/rule', payload: { name: 'R', events: ['grab'], serviceIds: [a.id] } });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as number;
    expect((await app.inject({ method: 'GET', url: '/api/v1/notification/rule' })).json()).toHaveLength(1);
    const updated = await app.inject({ method: 'PUT', url: `/api/v1/notification/rule/${id}`, payload: { name: 'R2', events: ['import.movie'], serviceIds: [a.id] } });
    expect(updated.json()).toMatchObject({ name: 'R2', events: ['import.movie'] });
    const tested = await app.inject({ method: 'POST', url: `/api/v1/notification/rule/${id}/test` });
    expect(tested.json()).toEqual([{ serviceId: a.id, name: 'A', ok: true }]);
    expect((await app.inject({ method: 'GET', url: `/api/v1/notification/rule/${id}/deliveries` })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/api/v1/notification/rule/999' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/notification/rule/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/v1/notification/rule/${id}` })).statusCode).toBe(404);
  });
});
