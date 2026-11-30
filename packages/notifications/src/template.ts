/**
 * Message templates: per-event overrides of the title and body every agent sends.
 *
 * The syntax is a small, logic-less subset of the usual "mustache" style, implemented here
 * from scratch (no code is ever evaluated):
 *
 *   {{mediaTitle}}                 a variable (dotted paths reach into the raw event: {{event.media.year}})
 *   {{#episode}}…{{/episode}}      the inside only when the variable is set (non-empty)
 *   {{^episode}}…{{/episode}}      the inside only when it is not
 *   {{json event.release}}         the value as JSON (for webhook body templates)
 *
 * Unknown variables render as nothing. In `json` escape mode (webhook body templates) every
 * plain `{{var}}` is escaped for use inside a JSON string literal.
 */

import type { NotificationEmailTemplate, NotificationImageSlot, NotificationTemplateEntry, NotificationTemplateVariable } from '@arclight/shared';
import { eventArtwork, pickImage } from './artwork.js';
import { episodeLabel, episodeTitles, formatBytes, formatEvent, qualityLabel, type FormattedEvent } from './format.js';
import { NOTIFICATION_EVENT_TYPES, type NotificationEvent, type NotificationEventType } from './types.js';

export interface MessageTemplate {
  /** Replaces the headline ("Title (Year) - S01E02"). Blank keeps the default. */
  title?: string | undefined;
  /** Replaces the message text. Blank keeps the default. */
  body?: string | undefined;
  /** Which image the message shows. Unset or `auto` keeps the default artwork; `none` shows none. */
  image?: NotificationImageSlot | undefined;
}

export type EmailTemplate = NotificationEmailTemplate;

/** The templates one delivery uses, resolved by the dispatcher (one per channel). */
export type ResolvedTemplate = NotificationTemplateEntry;

/** Templates keyed by event type; `default` applies to every event without its own. */
export type MessageTemplates = Partial<Record<NotificationEventType | 'default', MessageTemplate>>;

export const TEMPLATE_KEYS = ['default', ...NOTIFICATION_EVENT_TYPES] as const;

export type TemplateEscape = 'none' | 'json';

/** A variable the template editor lists, with what it holds and the group it is listed under. */
export type TemplateVariable = NotificationTemplateVariable;

export const TEMPLATE_VARIABLES: readonly TemplateVariable[] = [
  { name: 'instanceName', description: 'Name of this Arclight instance', group: 'System' },
  { name: 'applicationUrl', description: 'Public URL of this Arclight', group: 'System' },
  { name: 'eventType', description: 'Event type, e.g. grab or requestApproved', group: 'System' },
  { name: 'timestamp', description: 'When it happened (ISO-8601)', group: 'System' },
  { name: 'subject', description: 'What happened, e.g. "Episode Grabbed"', group: 'System' },
  { name: 'title', description: 'Default headline (title, year, episode)', group: 'System' },
  { name: 'body', description: 'Default message text', group: 'System' },
  { name: 'severity', description: 'info, success, upgrade, warning or error', group: 'System' },
  { name: 'link', description: 'Link to the item', group: 'System' },
  { name: 'mediaTitle', description: 'Series, movie, artist or author name', group: 'Media' },
  { name: 'mediaYear', description: 'Release year', group: 'Media' },
  { name: 'mediaType', description: 'series, movie, music or audiobook', group: 'Media' },
  { name: 'overview', description: 'Plot overview', group: 'Media' },
  { name: 'episode', description: 'Episode label, e.g. S01E02-E03', group: 'Media' },
  { name: 'episodeTitle', description: 'Episode title(s)', group: 'Media' },
  { name: 'album', description: 'Album title (music)', group: 'Media' },
  { name: 'book', description: 'Book title (audiobooks)', group: 'Media' },
  { name: 'imageUrl', description: 'The natural image: album cover, book cover, poster or podcast art', group: 'Artwork' },
  { name: 'posterUrl', description: 'Poster image URL (album / book cover for music and audiobooks)', group: 'Artwork' },
  { name: 'backdropUrl', description: 'Backdrop (fanart) image URL', group: 'Artwork' },
  { name: 'fanartUrl', description: 'Fanart image URL (same as backdropUrl)', group: 'Artwork' },
  { name: 'logoUrl', description: 'Clear logo image URL', group: 'Artwork' },
  { name: 'bannerUrl', description: 'Banner image URL', group: 'Artwork' },
  { name: 'albumCoverUrl', description: 'Album cover URL (music)', group: 'Artwork' },
  { name: 'artistImageUrl', description: 'Artist image URL (music)', group: 'Artwork' },
  { name: 'bookCoverUrl', description: 'Book cover URL (audiobooks)', group: 'Artwork' },
  { name: 'authorImageUrl', description: 'Author image URL (audiobooks)', group: 'Artwork' },
  { name: 'podcastImageUrl', description: 'Podcast artwork URL', group: 'Artwork' },
  { name: 'quality', description: 'Quality, e.g. WEBDL-1080p', group: 'Download' },
  { name: 'size', description: 'Size, e.g. 1.4 GB', group: 'Download' },
  { name: 'releaseTitle', description: 'Release name', group: 'Download' },
  { name: 'releaseGroup', description: 'Release group', group: 'Download' },
  { name: 'indexer', description: 'Indexer the release came from', group: 'Download' },
  { name: 'downloadClient', description: 'Download client', group: 'Download' },
  { name: 'requestedBy', description: 'Who requested it (request events)', group: 'Request' },
  { name: 'reason', description: 'Decline reason (request declined)', group: 'Request' },
  { name: 'issueType', description: 'video, audio, subtitles or other', group: 'Request' },
  { name: 'issueMessage', description: 'The issue report or new comment', group: 'Request' },
  { name: 'healthMessage', description: 'Health check message', group: 'System' },
  { name: 'newVersion', description: 'New version (application update)', group: 'System' },
  { name: 'message', description: 'Free-form message the event carries', group: 'System' },
  { name: 'fieldsText', description: 'Every detail line as "Name: value"', group: 'System' },
  { name: 'event', description: 'The raw event; reach in with dots, e.g. event.media.tmdbId', group: 'System' },
];

/** The values a template can use for one event. */
export function templateContext(event: NotificationEvent, formatted: FormattedEvent = formatEvent(event)): Record<string, unknown> {
  const media = 'media' in event ? event.media : undefined;
  const episodes = 'episodes' in event ? event.episodes : undefined;
  const release = 'release' in event ? event.release : undefined;
  const file = 'file' in event ? event.file : undefined;
  const request = 'request' in event ? event.request : undefined;
  const issue = 'issue' in event ? event.issue : undefined;
  const health = 'health' in event ? event.health : undefined;
  const art = eventArtwork(event);
  const ctx: Record<string, unknown> = {
    event,
    instanceName: event.instanceName,
    applicationUrl: event.applicationUrl,
    eventType: event.type,
    timestamp: event.timestamp,
    subject: formatted.subject,
    title: formatted.title,
    body: formatted.body,
    severity: formatted.severity,
    link: formatted.link,
    posterUrl: formatted.posterUrl,
    fanartUrl: formatted.fanartUrl,
    backdropUrl: art.backdrop ?? formatted.fanartUrl,
    logoUrl: art.logo,
    bannerUrl: art.banner,
    albumCoverUrl: art.albumCover,
    artistImageUrl: art.artistImage,
    bookCoverUrl: art.bookCover,
    authorImageUrl: art.authorImage,
    podcastImageUrl: art.podcastArt,
    imageUrl: pickImage(event, 'auto', art) ?? formatted.posterUrl,
    mediaTitle: media?.title,
    mediaYear: media && media.year > 0 ? media.year : undefined,
    mediaType: media?.mediaType,
    overview: media?.overview,
    episode: episodeLabel(episodes) || undefined,
    episodeTitle: episodeTitles(episodes) || undefined,
    album: 'album' in event ? event.album?.title : undefined,
    book: 'book' in event ? event.book?.title : undefined,
    quality: file ? qualityLabel(file.quality, file.qualityVersion) : release ? qualityLabel(release.quality, release.qualityVersion) : undefined,
    size: file ? formatBytes(file.size) : release ? formatBytes(release.size) : undefined,
    releaseTitle: release?.title ?? file?.sceneName,
    releaseGroup: release?.releaseGroup ?? file?.releaseGroup,
    indexer: release?.indexer,
    downloadClient: 'downloadClient' in event ? event.downloadClient : undefined,
    requestedBy: request?.requestedBy.username,
    reason: event.type === 'requestDeclined' ? event.reason : 'reason' in event ? event.reason : undefined,
    issueType: issue?.issueType,
    issueMessage: issue ? (issue.comment?.message ?? issue.message) : undefined,
    healthMessage: health?.message,
    newVersion: event.type === 'applicationUpdate' ? event.newVersion : undefined,
    message: 'message' in event ? event.message : undefined,
    fieldsText: formatted.fields.map((f) => `${f.name}: ${f.value}`).join('\n'),
  };
  return ctx;
}

/** Whether a message template changes anything. */
export function isMessageTemplateSet(t: MessageTemplate | undefined): t is MessageTemplate {
  return !!t && (nonBlank(t.title) || nonBlank(t.body) || (t.image !== undefined && t.image !== 'auto'));
}

/** Whether an email template changes anything. */
export function isEmailTemplateSet(t: EmailTemplate | undefined): t is EmailTemplate {
  return (
    !!t &&
    (nonBlank(t.subject) ||
      nonBlank(t.headline) ||
      nonBlank(t.body) ||
      nonBlank(t.buttonLabel) ||
      nonBlank(t.resendTemplate) ||
      (t.image !== undefined && t.image !== 'auto') ||
      (t.banner !== undefined && t.banner !== 'auto') ||
      t.showDetails === false)
  );
}

/** The template that applies to `type` (its own, else `default`), or undefined. */
export function templateFor(templates: MessageTemplates | undefined, type: NotificationEventType): MessageTemplate | undefined {
  if (!templates) return undefined;
  const own = templates[type];
  if (isMessageTemplateSet(own)) return own;
  const fallback = templates.default;
  return isMessageTemplateSet(fallback) ? fallback : undefined;
}

/**
 * `formatted` with the template's title/body rendered in. Test events keep their text unless
 * the test has a template of its own, so "Send test" proves delivery even with odd templates.
 */
export function applyTemplate(event: NotificationEvent, formatted: FormattedEvent, templates: MessageTemplates | undefined): FormattedEvent {
  const template = event.type === 'test' ? templates?.test : templateFor(templates, event.type);
  return applyMessageTemplate(event, formatted, template);
}

/** `formatted` with one message template (title, body, image pick) applied. */
export function applyMessageTemplate(event: NotificationEvent, formatted: FormattedEvent, template: MessageTemplate | undefined): FormattedEvent {
  if (!template) return formatted;
  const ctx = templateContext(event, formatted);
  const out: FormattedEvent = { ...formatted };
  if (nonBlank(template.title)) {
    const title = renderTemplate(template.title, ctx).replace(/\s+/g, ' ').trim();
    if (title) {
      out.title = title;
      out.templated = { ...out.templated, title: true };
    }
  }
  if (nonBlank(template.body)) {
    const body = renderTemplate(template.body, ctx).replace(/\n{3,}/g, '\n\n').trim();
    if (body) {
      out.body = body;
      out.templated = { ...out.templated, body: true };
    }
  }
  if (template.image !== undefined && template.image !== 'auto') {
    const url = pickImage(event, template.image);
    delete out.posterUrl;
    delete out.fanartUrl;
    if (url) out.posterUrl = url;
  }
  return out;
}

/** An email template resolved for one event: rendered text and the image URLs to show. */
export interface EmailDesign {
  /** Rendered subject (without the service's subject prefix). */
  subject?: string;
  headline?: string;
  /** Rendered body (plain text, paragraphs split on blank lines). */
  body?: string;
  /** Side image. */
  imageUrl?: string;
  /** Wide image above the text. */
  bannerUrl?: string;
  showDetails: boolean;
  buttonLabel?: string;
}

/**
 * How `template` dresses `event`. Without a template (or with blank fields) this is the
 * built-in design: the poster beside the text, the backdrop as a banner only without a poster.
 */
export function emailDesign(event: NotificationEvent, formatted: FormattedEvent, template: EmailTemplate | undefined): EmailDesign {
  const t = template ?? {};
  const ctx = templateContext(event, formatted);
  const render = (source: string | undefined, multiline = false): string | undefined => {
    if (!nonBlank(source)) return undefined;
    const text = multiline ? renderTemplate(source, ctx).replace(/\n{3,}/g, '\n\n').trim() : renderTemplate(source, ctx).replace(/\s+/g, ' ').trim();
    return text || undefined;
  };
  const art = eventArtwork(event);
  const imageUrl = t.image === undefined || t.image === 'auto' ? formatted.posterUrl : pickImage(event, t.image, art);
  const bannerUrl = t.banner === undefined || t.banner === 'auto' ? (imageUrl ? undefined : formatted.fanartUrl) : pickImage(event, t.banner, art);
  const subject = render(t.subject);
  const headline = render(t.headline);
  const body = render(t.body, true);
  const buttonLabel = nonBlank(t.buttonLabel) ? render(t.buttonLabel) : undefined;
  return {
    ...(subject ? { subject } : {}),
    ...(headline ? { headline } : {}),
    ...(body ? { body } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(bannerUrl ? { bannerUrl } : {}),
    showDetails: t.showDetails !== false,
    ...(buttonLabel ? { buttonLabel } : {}),
  };
}

function nonBlank(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

// ---- engine --------------------------------------------------------------------------------

type Node =
  | { kind: 'text'; text: string }
  | { kind: 'var'; path: string; json: boolean }
  | { kind: 'section'; path: string; inverted: boolean; children: Node[] };

const TAG = /\{\{\s*([#^/]?)\s*(json\s+)?([A-Za-z_][\w.]*)\s*\}\}/g;

/** Thrown for unbalanced sections; `validateTemplate` turns it into a message. */
export class TemplateSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TemplateSyntaxError';
  }
}

function parse(source: string): Node[] {
  const root: Node[] = [];
  const stack: Array<{ path: string; children: Node[] }> = [];
  let current = root;
  let last = 0;
  for (const match of source.matchAll(TAG)) {
    const index = match.index;
    if (index > last) current.push({ kind: 'text', text: source.slice(last, index) });
    last = index + match[0].length;
    const sigil = match[1];
    const path = match[3]!;
    if (sigil === '#' || sigil === '^') {
      const node: Node = { kind: 'section', path, inverted: sigil === '^', children: [] };
      current.push(node);
      stack.push({ path, children: current });
      current = node.children;
    } else if (sigil === '/') {
      const open = stack.pop();
      if (!open || open.path !== path) throw new TemplateSyntaxError(`Unexpected {{/${path}}}`);
      current = open.children;
    } else {
      current.push({ kind: 'var', path, json: Boolean(match[2]) });
    }
  }
  if (stack.length > 0) throw new TemplateSyntaxError(`{{#${stack[stack.length - 1]!.path}}} is never closed`);
  if (last < source.length) current.push({ kind: 'text', text: source.slice(last) });
  return root;
}

function lookup(ctx: Record<string, unknown>, path: string): unknown {
  let value: unknown = ctx;
  for (const part of path.split('.')) {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'object') return undefined;
    // Own properties only: no prototype walking (`constructor`, `__proto__`).
    if (!Object.prototype.hasOwnProperty.call(value, part)) return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

function truthy(value: unknown): boolean {
  if (value === undefined || value === null || value === false || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function stringify(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((v) => (typeof v === 'object' && v !== null ? '' : stringify(v))).filter(Boolean).join(', ');
  return '';
}

function jsonEscape(text: string): string {
  return JSON.stringify(text).slice(1, -1);
}

function renderNodes(nodes: Node[], ctx: Record<string, unknown>, escape: TemplateEscape): string {
  let out = '';
  for (const node of nodes) {
    if (node.kind === 'text') out += node.text;
    else if (node.kind === 'var') {
      const value = lookup(ctx, node.path);
      if (node.json) out += value === undefined ? 'null' : JSON.stringify(value);
      else out += escape === 'json' ? jsonEscape(stringify(value)) : stringify(value);
    } else {
      const on = truthy(lookup(ctx, node.path));
      if (on !== node.inverted) out += renderNodes(node.children, ctx, escape);
    }
  }
  return out;
}

/** Render `source` against `ctx`. Throws `TemplateSyntaxError` for unbalanced sections. */
export function renderTemplate(source: string, ctx: Record<string, unknown>, escape: TemplateEscape = 'none'): string {
  return renderNodes(parse(source), ctx, escape);
}

/** Undefined when `source` parses, else the problem (for form validation). */
export function validateTemplate(source: string): string | undefined {
  try {
    parse(source);
    return undefined;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
