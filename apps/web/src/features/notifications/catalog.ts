import {
  NOTIFICATION_EVENT_CATALOG,
  NOTIFICATION_EVENT_GROUPS,
  NOTIFICATION_IMAGE_SLOT_LABELS,
  NOTIFICATION_IMAGE_SLOTS,
  type NotificationCatalogEvent,
  type NotificationEmailTemplate,
  type NotificationEventGroup,
  type NotificationImageSlot,
  type NotificationMessageTemplate,
  type NotificationSampleKind,
  type NotificationTemplateEntries,
  type NotificationTemplateEntry,
} from '@arclight/shared';
import { eventTypeLabel } from './labels.js';

// Event picking and template bookkeeping shared by the notification (rule) editor and the
// template library. The catalog is the shared constant, so the picker needs no request.

export const EVENT_CATALOG: readonly NotificationCatalogEvent[] = NOTIFICATION_EVENT_CATALOG;

const BY_KEY = new Map(EVENT_CATALOG.map((e) => [e.key, e] as const));
const ORDER = new Map(EVENT_CATALOG.map((e, i) => [e.key, i] as const));

/** Catalog events per group, in catalog group order (empty groups left out). */
export function eventsByGroup(events: readonly NotificationCatalogEvent[] = EVENT_CATALOG): Array<{ group: NotificationEventGroup; events: NotificationCatalogEvent[] }> {
  return NOTIFICATION_EVENT_GROUPS.map((group) => ({ group, events: events.filter((e) => e.group === group) })).filter((g) => g.events.length > 0);
}

/** Label of an event key (`import.movie`), a bare event type (`import`) or `default`. */
export function eventKeyLabel(key: string): string {
  return BY_KEY.get(key)?.label ?? eventTypeLabel(key);
}

/** Whether `events` covers `key`: listed itself, or its bare event type is listed (every kind). */
export function isEventOn(events: readonly string[], key: string): boolean {
  if (events.includes(key)) return true;
  const entry = BY_KEY.get(key);
  return entry !== undefined && entry.key !== entry.eventType && events.includes(entry.eventType);
}

/**
 * `events` with `keys` switched on or off. Switching off one kind of a bare event type (`import`)
 * first spells the type out as its kinds, so the other kinds stay on. Catalog order, unknown
 * keys kept at the end.
 */
export function setEvents(events: readonly string[], keys: readonly string[], on: boolean): string[] {
  let next = [...events];
  if (on) {
    for (const k of keys) if (!isEventOn(next, k)) next.push(k);
  } else {
    const types = new Set(keys.map((k) => BY_KEY.get(k)).filter((e): e is NotificationCatalogEvent => !!e && e.key !== e.eventType).map((e) => e.eventType));
    for (const type of types) {
      if (!next.includes(type)) continue;
      next = next.filter((k) => k !== type);
      for (const e of EVENT_CATALOG) if (e.eventType === type && !next.includes(e.key)) next.push(e.key);
    }
    const off = new Set(keys);
    next = next.filter((k) => !off.has(k));
  }
  return next.sort((a, b) => (ORDER.get(a) ?? Number.MAX_SAFE_INTEGER) - (ORDER.get(b) ?? Number.MAX_SAFE_INTEGER));
}

/** How many catalog events `events` covers. */
export function countEvents(events: readonly string[]): number {
  return EVENT_CATALOG.filter((e) => isEventOn(events, e.key)).length;
}

/** Library item kind a preview of `key` can use (none for non-media events). */
export function sampleKindOf(key: string): NotificationSampleKind | null {
  switch (BY_KEY.get(key)?.mediaKind) {
    case 'movie':
      return 'movie';
    case 'episode':
    case 'series':
      return 'series';
    case 'album':
    case 'artist':
      return 'album';
    case 'book':
    case 'author':
      return 'book';
    default:
      return null;
  }
}

export const IMAGE_SLOTS: readonly NotificationImageSlot[] = NOTIFICATION_IMAGE_SLOTS;

export function imageSlotLabel(slot: NotificationImageSlot): string {
  return NOTIFICATION_IMAGE_SLOT_LABELS[slot];
}

/** A template without blank fields; undefined when nothing is left. */
export function cleanTemplate<T extends NotificationMessageTemplate | NotificationEmailTemplate>(template: T | undefined): T | undefined {
  if (!template) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(template)) {
    if (v === undefined || v === null || v === '') continue;
    out[k] = v;
  }
  return Object.keys(out).length ? (out as T) : undefined;
}

/** An entry without blank channels; null when neither channel has anything. */
export function cleanEntry(entry: NotificationTemplateEntry | undefined): NotificationTemplateEntry | null {
  const message = cleanTemplate(entry?.message);
  const email = cleanTemplate(entry?.email);
  if (!message && !email) return null;
  return { ...(message ? { message } : {}), ...(email ? { email } : {}) };
}

/** `entries` with `key` set to `entry` (removed when empty). */
export function setEntry(entries: NotificationTemplateEntries, key: string, entry: NotificationTemplateEntry | null): NotificationTemplateEntries {
  const next = { ...entries };
  const clean = cleanEntry(entry ?? undefined);
  if (clean) next[key] = clean;
  else delete next[key];
  return next;
}

/** Keys of `entries` that hold a template. */
export function customizedKeys(entries: NotificationTemplateEntries | undefined): Set<string> {
  return new Set(Object.entries(entries ?? {}).filter(([, e]) => cleanEntry(e) !== null).map(([k]) => k));
}

/** `text` with `insert` placed over the selection `start`..`end`. */
export function insertAt(text: string, insert: string, start: number | null, end: number | null): { text: string; caret: number } {
  const from = start ?? text.length;
  const to = end ?? from;
  return { text: text.slice(0, from) + insert + text.slice(to), caret: from + insert.length };
}
