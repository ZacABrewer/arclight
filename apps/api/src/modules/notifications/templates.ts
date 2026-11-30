import { asc, desc, eq, inArray } from 'drizzle-orm';
import {
  applyMessageTemplate,
  emailDesign,
  formatEvent,
  isEmailTemplateSet,
  isMessageTemplateSet,
  NOTIFICATION_EVENT_TYPES,
  proseOf,
  renderEventEmail,
  sampleEventForKey,
  TEMPLATE_VARIABLES,
  templateContext,
  validateTemplate,
  type NotificationEvent,
  type SampleMedia,
} from '@arclight/notifications';
import {
  NOTIFICATION_EVENT_CATALOG,
  NOTIFICATION_EVENT_GROUPS,
  NOTIFICATION_IMAGE_SLOT_LABELS,
  NOTIFICATION_IMAGE_SLOTS,
  NotificationPreviewRequest as PreviewRequestSchema,
  type NotificationCatalog,
  type NotificationEmailTemplate,
  type NotificationMessageTemplate,
  type NotificationPreview,
  type NotificationPreviewRequest,
  type NotificationSampleItem,
  type NotificationSampleKind,
  type NotificationTemplateDefault,
  type NotificationTemplateEntry,
  type NotificationTemplateLibrary,
} from '@arclight/shared';
import type { Db } from '../../db/index.js';
import { albums, artists, authors, books, episodes, movies, series, tags as tagsTable } from '../../db/schema.js';
import { audiobookContextFromDb, musicContextFromDb } from './library-context.js';
import { cleanTemplateEntry, TEMPLATE_ENTRY_KEYS, type TemplateLibrary } from './rules.js';
import { notificationTemplates } from './schema.js';
import { toEpisodeInfo, toMediaInfo } from './translate.js';

// The template library (global templates per event key), the event catalog with built-in
// defaults, and the live preview against a real library item.

export class TemplateKeyError extends Error {}

// ---- library -------------------------------------------------------------------------------

export function readLibrary(db: Db): TemplateLibrary {
  return new Map(db.select().from(notificationTemplates).all().map((r) => [r.eventKey, r]));
}

export function libraryEntries(db: Db): NotificationTemplateLibrary {
  const out: NotificationTemplateLibrary = {};
  for (const row of db.select().from(notificationTemplates).orderBy(asc(notificationTemplates.eventKey)).all()) {
    out[row.eventKey] = { ...(row.message ? { message: row.message } : {}), ...(row.email ? { email: row.email } : {}) };
  }
  return out;
}

/** Store (or, when every part is blank, remove) the library template of `key`. Throws TemplateKeyError / Error(syntax). */
export function putLibraryEntry(db: Db, key: string, entry: NotificationTemplateEntry, now: Date): NotificationTemplateEntry {
  if (!TEMPLATE_ENTRY_KEYS.has(key)) throw new TemplateKeyError(`Unknown template event "${key}"`);
  const clean = cleanTemplateEntry(entry, key);
  if (!clean.message && !clean.email) {
    db.delete(notificationTemplates).where(eq(notificationTemplates.eventKey, key)).run();
    return {};
  }
  const values = { message: clean.message ?? null, email: clean.email ?? null, updatedAt: now.toISOString() };
  db.insert(notificationTemplates)
    .values({ eventKey: key, ...values })
    .onConflictDoUpdate({ target: notificationTemplates.eventKey, set: values })
    .run();
  return clean;
}

export function deleteLibraryEntry(db: Db, key: string): boolean {
  return db.delete(notificationTemplates).where(eq(notificationTemplates.eventKey, key)).run().changes > 0;
}

// ---- catalog -------------------------------------------------------------------------------

const SAMPLE_URL = 'https://arclight.example.com';

function defaultsFor(key: string, instanceName: string, now: Date): NotificationTemplateDefault {
  const event = sampleEventForKey(key, instanceName, SAMPLE_URL, now);
  const f = formatEvent(event);
  return {
    message: { title: f.title, body: f.body },
    email: { subject: `${f.subject}: ${f.title}`, headline: f.title, body: proseOf(f) },
  };
}

export function buildCatalog(instanceName: string, now: Date): NotificationCatalog {
  const defaults: Record<string, NotificationTemplateDefault> = { default: defaultsFor('default', instanceName, now) };
  for (const e of NOTIFICATION_EVENT_CATALOG) defaults[e.key] = defaultsFor(e.key, instanceName, now);
  return {
    events: NOTIFICATION_EVENT_CATALOG.map((e) => ({ ...e })),
    groups: [...NOTIFICATION_EVENT_GROUPS],
    variables: TEMPLATE_VARIABLES.map((v) => ({ ...v })),
    imageSlots: NOTIFICATION_IMAGE_SLOTS.map((slot) => ({ slot, label: NOTIFICATION_IMAGE_SLOT_LABELS[slot] })),
    defaults,
  };
}

// ---- sample items --------------------------------------------------------------------------

export function sampleItems(db: Db, kind: NotificationSampleKind, limit = 50): NotificationSampleItem[] {
  switch (kind) {
    case 'movie':
      return db
        .select({ id: movies.id, title: movies.title, year: movies.year })
        .from(movies)
        .orderBy(desc(movies.hasFile), asc(movies.sortTitle))
        .limit(limit)
        .all()
        .map((r) => ({ id: r.id, title: r.title, ...(r.year ? { year: r.year } : {}) }));
    case 'series':
      return db
        .select({ id: series.id, title: series.title, year: series.year })
        .from(series)
        .orderBy(asc(series.sortTitle))
        .limit(limit)
        .all()
        .map((r) => ({ id: r.id, title: r.title, ...(r.year ? { year: r.year } : {}) }));
    case 'album':
      return db
        .select({ id: albums.id, title: albums.title, year: albums.year, artist: artists.name })
        .from(albums)
        .innerJoin(artists, eq(albums.artistId, artists.id))
        .orderBy(asc(artists.name), asc(albums.title))
        .limit(limit)
        .all()
        .map((r) => ({ id: r.id, title: r.title, subtitle: r.artist, ...(r.year ? { year: r.year } : {}) }));
    case 'book':
      return db
        .select({ id: books.id, title: books.title, year: books.year, author: authors.name })
        .from(books)
        .innerJoin(authors, eq(books.authorId, authors.id))
        .orderBy(asc(authors.name), asc(books.sortTitle))
        .limit(limit)
        .all()
        .map((r) => ({ id: r.id, title: r.title, subtitle: r.author, ...(r.year ? { year: r.year } : {}) }));
  }
}

const tagLabels = (db: Db, ids: number[]): string[] =>
  ids.length ? db.select().from(tagsTable).where(inArray(tagsTable.id, ids)).all().map((t) => t.label) : [];

/** A real library item as sample media, or undefined when there is none (or `id` is unknown). */
export function sampleMediaFromLibrary(db: Db, kind: NotificationSampleKind, id?: number): SampleMedia | undefined {
  try {
    const pick = id ?? sampleItems(db, kind, 1)[0]?.id;
    if (pick === undefined) return undefined;
    switch (kind) {
      case 'movie': {
        const row = db.select().from(movies).where(eq(movies.id, pick)).get();
        return row ? { media: toMediaInfo('movie', row, tagLabels(db, row.tags)) } : undefined;
      }
      case 'series': {
        const row = db.select().from(series).where(eq(series.id, pick)).get();
        if (!row) return undefined;
        const eps = db
          .select()
          .from(episodes)
          .where(eq(episodes.seriesId, row.id))
          .orderBy(desc(episodes.hasFile), asc(episodes.seasonNumber), asc(episodes.episodeNumber))
          .limit(1)
          .all();
        return { media: toMediaInfo('series', row, tagLabels(db, row.tags)), ...(eps.length ? { episodes: eps.map(toEpisodeInfo) } : {}) };
      }
      case 'album': {
        const album = db.select({ artistId: albums.artistId }).from(albums).where(eq(albums.id, pick)).get();
        const ctx = album ? musicContextFromDb(db, album.artistId, pick) : null;
        return ctx ? { media: ctx.media, artist: ctx.artist, ...(ctx.album ? { album: ctx.album } : {}) } : undefined;
      }
      case 'book': {
        const book = db.select({ authorId: books.authorId }).from(books).where(eq(books.id, pick)).get();
        const ctx = book ? audiobookContextFromDb(db, book.authorId, pick) : null;
        return ctx ? { media: ctx.media, author: ctx.author, ...(ctx.book ? { book: ctx.book } : {}) } : undefined;
      }
    }
  } catch {
    // A database without a library module's tables: use the built-in sample.
    return undefined;
  }
}

/**
 * The library kind a preview of `key` uses: the key's own kind (episode → series, artist →
 * album, author → book), else `sampleKind`, else movie for request / issue events and series
 * for the rest.
 */
export function sampleKindFor(key: string, sampleKind?: NotificationSampleKind): NotificationSampleKind | undefined {
  const [type, kind] = key.split('.', 2) as [string, string | undefined];
  switch (kind) {
    case 'movie':
      return 'movie';
    case 'series':
    case 'episode':
      return 'series';
    case 'album':
    case 'artist':
      return 'album';
    case 'book':
    case 'author':
      return 'book';
  }
  if (sampleKind) return sampleKind;
  if (type.startsWith('request') || type.startsWith('issue')) return 'movie';
  return 'series';
}

// ---- preview -------------------------------------------------------------------------------

function templateError(template: Record<string, unknown>): string | undefined {
  for (const part of ['title', 'body', 'subject', 'headline', 'buttonLabel']) {
    const value = template[part];
    if (typeof value === 'string' && value.trim()) {
      const problem = validateTemplate(value);
      if (problem) return problem;
    }
  }
  return undefined;
}

/** Whether `key` names something a preview can render. */
function knownKey(key: string): boolean {
  return TEMPLATE_ENTRY_KEYS.has(key) || (NOTIFICATION_EVENT_TYPES as readonly string[]).includes(key);
}

/**
 * What the template editor shows: `req.template` rendered against a sample of the event key,
 * built from a real library item when there is one (`sampleId`, else the first of its kind).
 * The email channel also returns the whole email as HTML.
 */
export function renderPreview(
  db: Db | null,
  raw: NotificationPreviewRequest,
  instanceName: string,
  now: Date,
  applicationUrl = SAMPLE_URL,
): NotificationPreview {
  const parsed = PreviewRequestSchema.safeParse(raw);
  if (!parsed.success) throw new TemplateKeyError(parsed.error.issues[0]?.message ?? 'Invalid preview request');
  const req = parsed.data;
  const key = req.eventKey ?? req.eventType ?? 'default';
  if (!knownKey(key)) throw new TemplateKeyError(`Unknown event type "${key}"`);
  const kind = sampleKindFor(key, req.sampleKind);
  const media = db && kind ? sampleMediaFromLibrary(db, kind, req.sampleId) : undefined;
  const event: NotificationEvent = sampleEventForKey(key, instanceName, applicationUrl, now, media);
  const base = formatEvent(event);
  const template = req.template;
  const error = templateError(template);
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(templateContext(event, base))) {
    if (name === 'event' || value === undefined || value === null) continue;
    values[name] = typeof value === 'string' ? value : String(value);
  }
  if (req.channel === 'email') {
    const email: NotificationEmailTemplate | undefined = error ? undefined : template;
    const design = emailDesign(event, base, isEmailTemplateSet(email) ? email : undefined);
    const headline = design.headline ?? base.title;
    const subject = design.subject ?? `${base.subject}: ${headline}`;
    const rendered = renderEventEmail(base, { instanceName, subject, timestamp: event.timestamp, design });
    return {
      subject,
      title: headline,
      body: design.body ?? proseOf(base),
      ...(base.link ? { link: base.link } : {}),
      ...(base.posterUrl ? { posterUrl: base.posterUrl } : {}),
      ...(design.imageUrl ? { imageUrl: design.imageUrl } : {}),
      html: rendered.html,
      ...(error ? { error } : {}),
      values,
    };
  }
  const message: NotificationMessageTemplate | undefined = error
    ? undefined
    : { ...(template.title ? { title: template.title } : {}), ...(template.body ? { body: template.body } : {}), ...(template.image ? { image: template.image } : {}) };
  const formatted = isMessageTemplateSet(message) ? applyMessageTemplate(event, base, message) : base;
  return {
    subject: formatted.subject,
    title: formatted.title,
    body: formatted.body,
    ...(formatted.link ? { link: formatted.link } : {}),
    ...(formatted.posterUrl ? { posterUrl: formatted.posterUrl, imageUrl: formatted.posterUrl } : {}),
    ...(error ? { error } : {}),
    values,
  };
}
