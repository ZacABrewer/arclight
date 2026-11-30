import { z } from 'zod';
import { QuietHoursSettings } from './alerts.js';

// Notification connections contract. A connection is one configured agent (Discord, ntfy,
// Plex...) plus the events it wants. Per-kind settings are validated by the agent package's
// Zod schemas; on the wire they are an opaque JSON object whose secrets are masked.

/** Placeholder returned in place of a stored secret. Sending it back keeps the stored value. */
export const NOTIFICATION_SECRET_MASK = '********';

/**
 * Agent kinds. Mirrors `NOTIFICATION_AGENT_KINDS` in `@arclight/notifications` (which
 * depends on this package, so it cannot be imported here); the api asserts both stay equal.
 */
export const NotificationImplementation = z.enum([
  'discord',
  'telegram',
  'webhook',
  'email',
  'custom-script',
  'ntfy',
  'gotify',
  'pushover',
  'jellyfin',
  'emby',
  'plex',
  'slack',
  'teams',
  'matrix',
  'mattermost',
  'rocketchat',
  'googlechat',
  'signal',
  'pushbullet',
  'prowl',
  'bark',
  'join',
  'simplepush',
  'homeassistant',
  'mqtt',
  'twilio',
  'apprise',
  'notifiarr',
  'lunasea',
  'resend',
]);
export type NotificationImplementation = z.infer<typeof NotificationImplementation>;

/** The "On ..." trigger flags a user can switch per connection. */
export const NOTIFICATION_TRIGGERS = [
  'onGrab',
  'onDownload',
  'onUpgrade',
  'onRename',
  'onSeriesAdd',
  'onMovieAdd',
  'onSeriesDelete',
  'onMovieDelete',
  'onFileDelete',
  'onHealthIssue',
  'onHealthRestored',
  'onApplicationUpdate',
  'onManualInteractionRequired',
  // Requests and issues (sitewide: admins hear about every user's activity here).
  'onRequestCreated',
  'onRequestApproved',
  'onRequestDeclined',
  'onRequestAvailable',
  'onIssueCreated',
  'onIssueUpdated',
  // Download problems (download timeline, VPN kill switch, disk space health checks).
  'onDownloadStalled',
  'onDownloadRejected',
  'onKillSwitch',
  'onKillSwitchResumed',
  'onImportProblem',
  'onDiskSpaceLow',
  // Any other timeline entry worth hearing about (recovered, replaced release, ...).
  'onDownloadRecovered',
  'onDailySummary',
  // Podcasts: new episodes in a feed, and an episode downloaded.
  'onPodcastEpisodes',
  'onPodcastDownload',
] as const;
export type NotificationTrigger = (typeof NOTIFICATION_TRIGGERS)[number];

/** `supportsOnGrab` etc.: whether the agent can do anything with that trigger's event. */
export type NotificationSupportFlag = `supports${Capitalize<NotificationTrigger>}`;

export function supportFlagFor(trigger: NotificationTrigger): NotificationSupportFlag {
  return `supports${trigger.charAt(0).toUpperCase()}${trigger.slice(1)}` as NotificationSupportFlag;
}

const triggerShape = Object.fromEntries(NOTIFICATION_TRIGGERS.map((t) => [t, z.boolean()])) as {
  [K in NotificationTrigger]: z.ZodBoolean;
};
const triggerInputShape = Object.fromEntries(NOTIFICATION_TRIGGERS.map((t) => [t, z.boolean().default(false)])) as {
  [K in NotificationTrigger]: z.ZodDefault<z.ZodBoolean>;
};
const supportShape = Object.fromEntries(NOTIFICATION_TRIGGERS.map((t) => [supportFlagFor(t), z.boolean()])) as {
  [K in NotificationSupportFlag]: z.ZodBoolean;
};

export const NotificationCapabilities = z.object(supportShape);
export type NotificationCapabilities = z.infer<typeof NotificationCapabilities>;

/** Per-kind settings as JSON. Secret values are NOTIFICATION_SECRET_MASK on read. */
export const NotificationSettingsJson = z.record(z.string(), z.unknown());
export type NotificationSettingsJson = z.infer<typeof NotificationSettingsJson>;

// ---- per-destination delivery options --------------------------------------------------

/** Media kinds a destination can be limited to. */
export const NotificationMediaType = z.enum(['series', 'movie', 'music', 'audiobook']);
export type NotificationMediaType = z.infer<typeof NotificationMediaType>;

/**
 * Extra filters on top of the event flags. Every list empty means no filter. Events that are
 * not about media (health, kill switch...) always pass the media and quality filters, and
 * events without a user always pass the user filter.
 */
export const NotificationFilters = z.object({
  /** Only these media kinds. */
  mediaTypes: z.array(NotificationMediaType).default([]),
  /** Only events whose release or file is in one of these qualities (e.g. "WEBDL-1080p"). */
  qualities: z.array(z.string().min(1).max(64)).max(100).default([]),
  /** Only request and issue events by one of these user ids (requester / reporter). */
  users: z.array(z.number().int().positive()).max(500).default([]),
});
export type NotificationFilters = z.infer<typeof NotificationFilters>;

/**
 * Which artwork a template shows. `auto` picks the natural image for the event: the album
 * cover (else the artist image) for music, the book cover for audiobooks, the poster for
 * movies and shows, the podcast art for podcasts. `none` shows no image.
 */
export const NOTIFICATION_IMAGE_SLOTS = [
  'auto',
  'poster',
  'backdrop',
  'logo',
  'banner',
  'albumCover',
  'artistImage',
  'bookCover',
  'authorImage',
  'podcastArt',
  'none',
] as const;
export const NotificationImageSlot = z.enum(NOTIFICATION_IMAGE_SLOTS);
export type NotificationImageSlot = z.infer<typeof NotificationImageSlot>;

/** Labels for the image pickers (in NOTIFICATION_IMAGE_SLOTS order). */
export const NOTIFICATION_IMAGE_SLOT_LABELS: Record<NotificationImageSlot, string> = {
  auto: 'Automatic',
  poster: 'Poster',
  backdrop: 'Backdrop',
  logo: 'Logo',
  banner: 'Banner',
  albumCover: 'Album cover',
  artistImage: 'Artist image',
  bookCover: 'Book cover',
  authorImage: 'Author image',
  podcastArt: 'Podcast art',
  none: 'No image',
};

/** Title, body and image of a chat / push message. Blank fields keep the built-in text. */
export const NotificationMessageTemplate = z.object({
  title: z.string().max(500).optional(),
  body: z.string().max(4000).optional(),
  image: NotificationImageSlot.optional(),
});
export type NotificationMessageTemplate = z.infer<typeof NotificationMessageTemplate>;

/** How an email (SMTP or Resend) looks. Blank fields keep the built-in design and text. */
export const NotificationEmailTemplate = z.object({
  subject: z.string().max(500).optional(),
  headline: z.string().max(500).optional(),
  body: z.string().max(8000).optional(),
  /** Image beside the text (default `auto`). */
  image: NotificationImageSlot.optional(),
  /** Wide image above the text (default `auto`: the backdrop, only when there is no side image). */
  banner: NotificationImageSlot.optional(),
  /** Show the detail table (quality, size, ...). Default true. */
  showDetails: z.boolean().optional(),
  /** Text of the link button (default "Open in Arclight"). */
  buttonLabel: z.string().max(100).optional(),
  /** Resend only: a Resend template id or alias; overrides the service's own templates map. */
  resendTemplate: z.string().max(200).optional(),
});
export type NotificationEmailTemplate = z.infer<typeof NotificationEmailTemplate>;

/** One event's templates: one per channel. */
export const NotificationTemplateEntry = z.object({
  message: NotificationMessageTemplate.optional(),
  email: NotificationEmailTemplate.optional(),
});
export type NotificationTemplateEntry = z.infer<typeof NotificationTemplateEntry>;

/** Keyed by event key (`import.movie`), event type (`import`) or `default`. */
export const NotificationTemplateEntries = z.record(z.string().min(1).max(64), NotificationTemplateEntry);
export type NotificationTemplateEntries = z.infer<typeof NotificationTemplateEntries>;

/** GET /notification/template-library: the global templates, one entry per event key. */
export type NotificationTemplateLibrary = NotificationTemplateEntries;

/** Which template a service kind uses: email kinds an email template, raw kinds none. */
export type NotificationChannel = 'email' | 'message' | 'raw';

const EMAIL_KINDS: ReadonlySet<string> = new Set(['email', 'resend']);
const RAW_KINDS: ReadonlySet<string> = new Set(['webhook', 'custom-script', 'mqtt', 'homeassistant', 'plex', 'jellyfin', 'emby']);

/**
 * The template channel of a service kind. Home Assistant counts as raw here; in its notify
 * mode the agent still renders message templates it is given.
 */
export function channelOf(kind: string): NotificationChannel {
  if (EMAIL_KINDS.has(kind)) return 'email';
  if (RAW_KINDS.has(kind)) return 'raw';
  return 'message';
}

// ---- event catalog ------------------------------------------------------------------------

export const NOTIFICATION_EVENT_GROUPS = ['Movies', 'TV', 'Music', 'Audiobooks', 'Requests & issues', 'Downloads', 'System', 'Podcasts'] as const;
export type NotificationEventGroup = (typeof NOTIFICATION_EVENT_GROUPS)[number];

/** Media kind of a specific event key (`import.movie`). */
export type NotificationEventMediaKind = 'movie' | 'episode' | 'series' | 'album' | 'artist' | 'book' | 'author';

export interface NotificationCatalogEvent {
  /** `import.movie`, or the bare event type (`requestCreated`). */
  key: string;
  label: string;
  group: NotificationEventGroup;
  /** The event type this key belongs to. */
  eventType: string;
  mediaKind?: NotificationEventMediaKind;
}

/** Media events split per kind: label per kind. */
const MEDIA_EVENT_LABELS: Record<string, Partial<Record<NotificationEventMediaKind, string>>> = {
  grab: { movie: 'Movie grabbed', episode: 'Episode grabbed', album: 'Album grabbed', book: 'Audiobook grabbed' },
  import: { movie: 'Movie downloaded', episode: 'Episode downloaded', album: 'Album downloaded', book: 'Audiobook downloaded' },
  upgrade: { movie: 'Movie upgraded', episode: 'Episode upgraded', album: 'Album upgraded', book: 'Audiobook upgraded' },
  mediaAdded: { movie: 'Movie added to library', series: 'Show added to library', artist: 'Artist added to library', author: 'Author added to library' },
  mediaDeleted: { movie: 'Movie removed', series: 'Show removed', artist: 'Artist removed', author: 'Author removed' },
  fileDeleted: { movie: 'Movie file deleted', episode: 'Episode file deleted', album: 'Album file deleted', book: 'Audiobook file deleted' },
};

const KIND_GROUP: Record<NotificationEventMediaKind, NotificationEventGroup> = {
  movie: 'Movies',
  episode: 'TV',
  series: 'TV',
  album: 'Music',
  artist: 'Music',
  book: 'Audiobooks',
  author: 'Audiobooks',
};

/** Event types that are one key each, with label and group. */
const SINGLE_EVENTS: Array<[string, string, NotificationEventGroup]> = [
  ['requestCreated', 'New request', 'Requests & issues'],
  ['requestApproved', 'Request approved', 'Requests & issues'],
  ['requestDeclined', 'Request declined', 'Requests & issues'],
  ['requestAvailable', 'Request available', 'Requests & issues'],
  ['issueCreated', 'New issue', 'Requests & issues'],
  ['issueUpdated', 'Issue updated', 'Requests & issues'],
  ['requestsDigest', 'Daily requests digest', 'Requests & issues'],
  ['manualInteractionRequired', 'Download needs attention', 'Downloads'],
  ['downloadStalled', 'Download stalled', 'Downloads'],
  ['downloadRejected', 'Download rejected', 'Downloads'],
  ['importProblem', 'Import problem', 'Downloads'],
  ['downloadUpdate', 'Other download updates', 'Downloads'],
  ['killSwitch', 'VPN kill switch paused downloads', 'Downloads'],
  ['killSwitchResumed', 'VPN kill switch resumed', 'Downloads'],
  ['rename', 'Files renamed', 'Downloads'],
  ['fileTranscoded', 'File transcoded', 'Downloads'],
  ['subtitleDownloaded', 'Subtitle downloaded', 'Downloads'],
  ['healthIssue', 'Health issue', 'System'],
  ['healthRestored', 'Health restored', 'System'],
  ['healthScan', 'Library health scan', 'System'],
  ['diskSpaceLow', 'Disk space low', 'System'],
  ['applicationUpdate', 'Arclight updated', 'System'],
  ['retention', 'Retention sweep', 'System'],
  ['dailySummary', 'Daily summary', 'System'],
  ['podcastEpisodes', 'New podcast episodes', 'Podcasts'],
  ['podcastDownload', 'Podcast episode downloaded', 'Podcasts'],
];

/** Every event a notification can pick, grouped for the editor. */
export const NOTIFICATION_EVENT_CATALOG: readonly NotificationCatalogEvent[] = [
  ...Object.entries(MEDIA_EVENT_LABELS).flatMap(([eventType, kinds]) =>
    (Object.entries(kinds) as Array<[NotificationEventMediaKind, string]>).map(([mediaKind, label]) => ({
      key: `${eventType}.${mediaKind}`,
      label,
      group: KIND_GROUP[mediaKind],
      eventType,
      mediaKind,
    })),
  ),
  ...SINGLE_EVENTS.map(([eventType, label, group]) => ({ key: eventType, label, group, eventType })),
].sort((a, b) => NOTIFICATION_EVENT_GROUPS.indexOf(a.group) - NOTIFICATION_EVENT_GROUPS.indexOf(b.group));

/** Event types split into per-kind keys (`grab` → `grab.movie`, ...). */
export const NOTIFICATION_MEDIA_EVENT_TYPES: readonly string[] = Object.keys(MEDIA_EVENT_LABELS);

/** Every key in the catalog, plus the bare media event types (which match every kind). */
export const NOTIFICATION_EVENT_KEYS: readonly string[] = [...NOTIFICATION_EVENT_CATALOG.map((e) => e.key), ...NOTIFICATION_MEDIA_EVENT_TYPES];

/** Kind used in event keys for a media event: `mediaAdded`/`mediaDeleted` name the show, artist and author. */
export function mediaKindFor(eventType: string, mediaType: NotificationMediaType): NotificationEventMediaKind {
  const whole = eventType === 'mediaAdded' || eventType === 'mediaDeleted';
  switch (mediaType) {
    case 'movie':
      return 'movie';
    case 'series':
      return whole ? 'series' : 'episode';
    case 'music':
      return whole ? 'artist' : 'album';
    case 'audiobook':
      return whole ? 'author' : 'book';
  }
}

/** Keyed by event type (`grab`, `requestApproved`, ...) or `default`. Validated by the api. */
export const NotificationTemplates = z.record(z.string().min(1).max(64), NotificationMessageTemplate);
export type NotificationTemplates = z.infer<typeof NotificationTemplates>;

/** Delivery health of one destination (from its delivery log). */
export const NotificationDeliveryStatus = z.object({
  consecutiveFailures: z.number().int(),
  lastError: z.string().optional(),
  lastFailureAt: z.string().optional(),
  lastSuccessAt: z.string().optional(),
});
export type NotificationDeliveryStatus = z.infer<typeof NotificationDeliveryStatus>;

export const NOTIFICATION_MAX_RATE_PER_MINUTE = 600;
export const NOTIFICATION_MAX_ATTEMPTS = 6;

const deliveryOptionsShape = {
  filters: NotificationFilters,
  templates: NotificationTemplates,
  /** Own quiet hours; null follows the global quiet hours (Settings > Notifications). */
  quietHours: QuietHoursSettings.nullable(),
  /** At most this many messages a minute (0: no limit). Extra alerts wait and go out as one batch. */
  rateLimitPerMinute: z.number().int().min(0).max(NOTIFICATION_MAX_RATE_PER_MINUTE),
  /** Attempts per message including the first; retries back off (network errors, 429, 5xx). */
  maxAttempts: z.number().int().min(1).max(NOTIFICATION_MAX_ATTEMPTS),
};

const deliveryOptionsInputShape = {
  filters: NotificationFilters.default(NotificationFilters.parse({})),
  templates: NotificationTemplates.default({}),
  quietHours: QuietHoursSettings.nullable().default(null),
  rateLimitPerMinute: z.number().int().min(0).max(NOTIFICATION_MAX_RATE_PER_MINUTE).default(0),
  maxAttempts: z.number().int().min(1).max(NOTIFICATION_MAX_ATTEMPTS).default(3),
};

export const NotificationConnection = z.object({
  id: z.number().int(),
  name: z.string(),
  implementation: NotificationImplementation,
  enabled: z.boolean(),
  ...triggerShape,
  /** Send health Warnings too (Errors are always sent when onHealthIssue is on). */
  includeHealthWarnings: z.boolean(),
  /** Hold non-urgent alerts during quiet hours and send them as one batch afterwards. */
  respectQuietHours: z.boolean(),
  /** Tag ids. Empty: all media. Otherwise only media sharing a tag (non-media events always pass). */
  tags: z.array(z.number().int()),
  settings: NotificationSettingsJson,
  ...deliveryOptionsShape,
  status: NotificationDeliveryStatus,
  ...supportShape,
});
export type NotificationConnection = z.infer<typeof NotificationConnection>;

/** POST /notification and PUT /notification/:id body. */
export const NotificationInput = z.object({
  name: z.string().trim().min(1).max(100),
  implementation: NotificationImplementation,
  enabled: z.boolean().default(true),
  ...triggerInputShape,
  includeHealthWarnings: z.boolean().default(false),
  respectQuietHours: z.boolean().default(true),
  tags: z.array(z.number().int()).default([]),
  settings: NotificationSettingsJson.default({}),
  ...deliveryOptionsInputShape,
});
export type NotificationInput = z.infer<typeof NotificationInput>;
export type NotificationInputRaw = z.input<typeof NotificationInput>;

/** POST /notification/test: an unsaved candidate, or a saved one (`id`) with edits. */
export const NotificationTestRequest = NotificationInput.extend({
  id: z.number().int().positive().optional(),
});
export type NotificationTestRequest = z.infer<typeof NotificationTestRequest>;

export const NotificationTestResult = z.object({
  ok: z.boolean(),
  message: z.string().optional(),
  /** Error code from the agent package (`network`, `unauthorized`, ...). */
  code: z.string().optional(),
});
export type NotificationTestResult = z.infer<typeof NotificationTestResult>;

export const NotificationTestAllResult = z.array(
  NotificationTestResult.extend({ id: z.number().int(), name: z.string() }),
);
export type NotificationTestAllResult = z.infer<typeof NotificationTestAllResult>;

// ---- schema (form definitions) --------------------------------------------------------

export const NotificationFieldType = z.enum([
  'text',
  /** Multi-line text (templates). */
  'textarea',
  'password',
  'url',
  'email',
  'number',
  'boolean',
  'select',
  'multiSelect',
  'textList',
  'emailList',
  'keyValue',
]);
export type NotificationFieldType = z.infer<typeof NotificationFieldType>;

export const NotificationField = z.object({
  name: z.string(),
  label: z.string(),
  type: NotificationFieldType,
  /** The `.describe()` text of the settings schema. */
  helpText: z.string().optional(),
  required: z.boolean(),
  /** Masked on read; send NOTIFICATION_SECRET_MASK back to keep the stored value. */
  secret: z.boolean(),
  default: z.unknown().optional(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});
export type NotificationField = z.infer<typeof NotificationField>;

export const NotificationSchema = z.object({
  implementation: NotificationImplementation,
  implementationName: z.string(),
  fields: z.array(NotificationField),
  /** A ready-to-fill create body with defaults (name left blank for the user). */
  template: NotificationInput.extend({ name: z.string() }),
  ...supportShape,
});
export type NotificationSchema = z.infer<typeof NotificationSchema>;

export const NotificationsErrorResponse = z.object({ error: z.string(), code: z.string().optional() });
export type NotificationsErrorResponse = z.infer<typeof NotificationsErrorResponse>;

// ---- delivery log ------------------------------------------------------------------------

export const NotificationDeliveryState = z.enum(['sent', 'failed', 'held', 'rateLimited', 'skipped']);
export type NotificationDeliveryState = z.infer<typeof NotificationDeliveryState>;

/** One attempt to deliver one event to one destination (GET /notification/:id/deliveries). */
export const NotificationDelivery = z.object({
  id: z.number().int(),
  eventType: z.string(),
  /** Headline of the message. */
  title: z.string(),
  state: NotificationDeliveryState,
  attempts: z.number().int(),
  /** Secrets are redacted. */
  error: z.string().optional(),
  code: z.string().optional(),
  test: z.boolean(),
  /** ISO-8601 */
  at: z.string(),
  /** The service it went through (rule logs list several). */
  serviceId: z.number().int().optional(),
  /** The notification (rule) that sent it. */
  ruleId: z.number().int().optional(),
});
export type NotificationDelivery = z.infer<typeof NotificationDelivery>;

// ---- templates ----------------------------------------------------------------------------

/** GET /notification/templates: what the template editor offers. */
export const NotificationTemplateMeta = z.object({
  /** `default` first, then every event type. */
  keys: z.array(z.string()),
  variables: z.array(z.object({ name: z.string(), description: z.string() })),
});
export type NotificationTemplateMeta = z.infer<typeof NotificationTemplateMeta>;

/**
 * POST /notification/preview: render a template against a sample event. Send `eventKey`
 * (`import.movie`, `requestCreated`, `default`) and `channel`; the older body shape with just
 * `eventType` (and a message template) still works.
 */
export const NotificationPreviewRequest = z.object({
  /** Event key from the catalog, an event type, or `default` (previewed with a sample import). */
  eventKey: z.string().min(1).max(64).optional(),
  /** Older name of `eventKey`. One of the two is required. */
  eventType: z.string().min(1).max(64).optional(),
  /** Which template `template` is. Default `message`. */
  channel: z.enum(['email', 'message']).default('message'),
  /** A message template (title, body, image) or an email template (subject, headline, body, ...). */
  template: NotificationMessageTemplate.extend(NotificationEmailTemplate.shape).default({}),
  /** A library item (movie, series, album or audiobook id) to preview with, from GET /notification/sample-items. */
  sampleId: z.number().int().positive().optional(),
  /**
   * Library kind of `sampleId` for keys without a media kind (requests, health...): movie,
   * series, album or book. Keys like `import.album` imply it.
   */
  sampleKind: z.enum(['movie', 'series', 'album', 'book']).optional(),
});
export type NotificationPreviewRequest = z.input<typeof NotificationPreviewRequest>;

export const NotificationPreview = z.object({
  subject: z.string(),
  title: z.string(),
  body: z.string(),
  link: z.string().optional(),
  posterUrl: z.string().optional(),
  /** The image the template's pick resolves to for this sample (absent: no image). */
  imageUrl: z.string().optional(),
  /** Email channel: the full email HTML (for a sandboxed iframe). */
  html: z.string().optional(),
  /** Template syntax problem, when there is one (the defaults are shown instead). */
  error: z.string().optional(),
  /** Every simple variable with its value for the sample event. */
  values: z.record(z.string(), z.string()),
});
export type NotificationPreview = z.infer<typeof NotificationPreview>;
export type NotificationPreviewResponse = NotificationPreview;

/** Kinds of library item a preview can use. */
export const NotificationSampleKind = z.enum(['movie', 'series', 'album', 'book']);
export type NotificationSampleKind = z.infer<typeof NotificationSampleKind>;

/** GET /notification/sample-items?kind=movie: up to 50 library items for the preview picker. */
export interface NotificationSampleItem {
  id: number;
  title: string;
  year?: number;
  /** Album / book: the artist or author. */
  subtitle?: string;
}

/** A template variable with the editor group it is listed under. */
export interface NotificationTemplateVariable {
  name: string;
  description: string;
  group: 'Media' | 'Artwork' | 'Download' | 'Request' | 'System';
}

/** Built-in text of one event, so the editor can show what it looks like without a template. */
export interface NotificationTemplateDefault {
  message: { title: string; body: string };
  email: { subject: string; headline: string; body: string };
}

/** GET /notification/catalog. */
export interface NotificationCatalog {
  events: NotificationCatalogEvent[];
  groups: NotificationEventGroup[];
  variables: NotificationTemplateVariable[];
  imageSlots: Array<{ slot: NotificationImageSlot; label: string }>;
  /** Keyed by event key (and `default`). */
  defaults: Record<string, NotificationTemplateDefault>;
}

// ---- notifications (rules) -------------------------------------------------------------------

/**
 * Who an email notification goes to: users (by id; those with an email address) plus extra
 * addresses. Only email services use it; empty falls back to the service's own To list.
 */
export const NotificationRecipients = z.object({
  userIds: z.array(z.number().int().positive()).max(500).default([]),
  emails: z.array(z.string().trim().email().max(254)).max(500).default([]),
});
export type NotificationRecipients = z.infer<typeof NotificationRecipients>;

export const EMPTY_NOTIFICATION_RECIPIENTS: NotificationRecipients = { userIds: [], emails: [] };

/** Whether a recipients value names anyone. */
export function hasRecipients(r: Partial<NotificationRecipients> | null | undefined): boolean {
  return !!r && ((r.userIds?.length ?? 0) > 0 || (r.emails?.length ?? 0) > 0);
}

/** GET /notification/recipient-options: users who have an email address. */
export const NotificationRecipientOption = z.object({ id: z.number().int(), username: z.string(), email: z.string() });
export type NotificationRecipientOption = z.infer<typeof NotificationRecipientOption>;

/**
 * A notification: which events go to which services, with filters, quiet hours and optional
 * per-event template overrides (the template library applies otherwise).
 */
export const NotificationRule = z.object({
  id: z.number().int(),
  name: z.string(),
  enabled: z.boolean(),
  /** Event keys (`import.movie`) or bare event types (`import`: every kind). */
  events: z.array(z.string()),
  /** Services (GET /notification) this notification sends through. */
  serviceIds: z.array(z.number().int()),
  filters: NotificationFilters,
  /** Tag ids. Empty: all media. Otherwise only media sharing a tag (non-media events always pass). */
  tags: z.array(z.number().int()),
  /** Send health Warnings too (Errors are always sent). */
  includeHealthWarnings: z.boolean(),
  /** Hold non-urgent alerts during quiet hours and send them as one batch afterwards. */
  respectQuietHours: z.boolean(),
  /** Own quiet hours; null follows the global quiet hours. */
  quietHours: QuietHoursSettings.nullable(),
  /** Overrides of the template library, keyed by event key, event type or `default`. Usually empty. */
  templates: NotificationTemplateEntries,
  /** Email services only: who gets it. Empty uses each email service's own To list. */
  recipients: NotificationRecipients,
  status: NotificationDeliveryStatus,
  addedAt: z.string(),
  updatedAt: z.string(),
});
export type NotificationRule = z.infer<typeof NotificationRule>;

/** POST /notification/rule and PUT /notification/rule/:id body. */
export const NotificationRuleInput = z.object({
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean().default(true),
  events: z.array(z.string().min(1).max(64)).max(200).default([]),
  serviceIds: z.array(z.number().int().positive()).max(100).default([]),
  filters: NotificationFilters.default(NotificationFilters.parse({})),
  tags: z.array(z.number().int()).default([]),
  includeHealthWarnings: z.boolean().default(false),
  respectQuietHours: z.boolean().default(true),
  quietHours: QuietHoursSettings.nullable().default(null),
  templates: NotificationTemplateEntries.default({}),
  recipients: NotificationRecipients.default({ userIds: [], emails: [] }),
});
export type NotificationRuleInput = z.infer<typeof NotificationRuleInput>;
export type NotificationRuleInputRaw = z.input<typeof NotificationRuleInput>;

/** POST /notification/rule/:id/test: one result per service. */
export const NotificationRuleTestResult = z.array(
  NotificationTestResult.extend({ serviceId: z.number().int(), name: z.string() }),
);
export type NotificationRuleTestResult = z.infer<typeof NotificationRuleTestResult>;

// ---- personal destinations ------------------------------------------------------------------

/**
 * Services a user may add for themselves. No scripts, SMTP relays, MQTT brokers or media
 * servers: those run on, or reach into, the server owner's own setup.
 */
export const PersonalNotificationImplementation = z.enum([
  'discord',
  'telegram',
  'ntfy',
  'gotify',
  'pushover',
  'slack',
  'teams',
  'matrix',
  'mattermost',
  'rocketchat',
  'googlechat',
  'signal',
  'pushbullet',
  'prowl',
  'bark',
  'join',
  'simplepush',
  'homeassistant',
  'twilio',
  'apprise',
  'lunasea',
  'webhook',
]);
export type PersonalNotificationImplementation = z.infer<typeof PersonalNotificationImplementation>;

/** The events a user can get about their own activity. */
export const PERSONAL_NOTIFICATION_EVENTS = [
  'requestApproved',
  'requestAvailable',
  'requestDeclined',
  'issueUpdated',
  /** New episodes and movies of titles on the user's watchlist or that they requested. */
  'watchlistAvailable',
  /** Managers only: someone requested something. */
  'requestPending',
  /** Managers only: someone reported an issue. */
  'issueCreated',
] as const;
export const PersonalNotificationEvent = z.enum(PERSONAL_NOTIFICATION_EVENTS);
export type PersonalNotificationEvent = z.infer<typeof PersonalNotificationEvent>;
/** Events only users who manage requests / issues can pick. */
export const MANAGER_PERSONAL_EVENTS: readonly PersonalNotificationEvent[] = ['requestPending', 'issueCreated'];

export const DEFAULT_PERSONAL_EVENTS: PersonalNotificationEvent[] = ['requestApproved', 'requestAvailable', 'requestDeclined', 'issueUpdated', 'watchlistAvailable'];

export const PersonalDestination = z.object({
  id: z.number().int(),
  userId: z.number().int(),
  name: z.string(),
  implementation: PersonalNotificationImplementation,
  enabled: z.boolean(),
  events: z.array(PersonalNotificationEvent),
  /** Secrets masked. */
  settings: NotificationSettingsJson,
  templates: NotificationTemplates,
  quietHours: QuietHoursSettings.nullable(),
  status: NotificationDeliveryStatus,
  addedAt: z.string(),
  updatedAt: z.string(),
});
export type PersonalDestination = z.infer<typeof PersonalDestination>;

/** POST /me/notification-destination, PUT /me/notification-destination/:id. */
export const PersonalDestinationInput = z.object({
  name: z.string().trim().min(1).max(100),
  implementation: PersonalNotificationImplementation,
  enabled: z.boolean().default(true),
  events: z.array(PersonalNotificationEvent).default(DEFAULT_PERSONAL_EVENTS),
  settings: NotificationSettingsJson.default({}),
  templates: NotificationTemplates.default({}),
  quietHours: QuietHoursSettings.nullable().default(null),
});
export type PersonalDestinationInput = z.infer<typeof PersonalDestinationInput>;
export type PersonalDestinationInputRaw = z.input<typeof PersonalDestinationInput>;

/** POST /me/notification-destination/test: unsaved candidate, or a saved one (`id`) with edits. */
export const PersonalDestinationTestRequest = PersonalDestinationInput.extend({ id: z.number().int().positive().optional() });
export type PersonalDestinationTestRequest = z.infer<typeof PersonalDestinationTestRequest>;

/** GET /me/notification-destination/options: which kinds and events this user may use. */
export const PersonalDestinationOptions = z.object({
  /** False when the admin switched personal destinations off. */
  enabled: z.boolean(),
  implementations: z.array(PersonalNotificationImplementation),
  events: z.array(PersonalNotificationEvent),
});
export type PersonalDestinationOptions = z.infer<typeof PersonalDestinationOptions>;
