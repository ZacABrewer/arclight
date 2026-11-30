import { and, desc, eq, gte, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { MediaImage, NewsletterItem, NewsletterPreview, NewsletterRun, WatchStatsSettings } from '@arclight/shared';
import {
  buildMimeMessage,
  connectSmtp,
  emailLayout,
  escapeHtml,
  parseAgentSettings,
  sendMail,
  sendResendEmail,
  type EmailSettings,
  type FetchLike,
  type ResendSettings,
  type SmtpConnect,
} from '@arclight/notifications';
import type { Db } from '../../db/index.js';
import { episodes, mediaFiles, movies, notifications, series, users } from '../../db/schema.js';
import { newsletterRuns } from './schema.js';

// The weekly "recently added" newsletter. It lists the movies and episodes whose files arrived
// in the last seven days and goes out through an Email (SMTP) or Resend notification connection
// (the connection's own recipients, or Bcc to every active user with an email address).

const WEEK_MS = 7 * 24 * 60 * 60_000;

type NewsletterSettings = WatchStatsSettings['newsletter'];

export interface NewsletterOptions {
  db: Db;
  now: () => Date;
  connect?: SmtpConnect;
  /** HTTP for Resend connections. */
  fetch?: FetchLike;
  instanceName?: string;
}

/** The connection the newsletter goes out through. */
type MailConnection = { kind: 'email'; settings: EmailSettings } | { kind: 'resend'; settings: ResendSettings };

/** Resend takes at most 50 addresses per field; larger Bcc lists go out in batches. */
const RESEND_BATCH = 50;

function poster(images: readonly MediaImage[] | null | undefined): string | null {
  const p = (images ?? []).find((i) => i.coverType === 'poster');
  if (!p) return null;
  if (p.remoteUrl) return p.remoteUrl;
  return /^https?:\/\//.test(p.url) ? p.url : null;
}

export class Newsletter {
  private readonly db: Db;
  private readonly now: () => Date;
  private readonly connect: SmtpConnect;
  private readonly fetch: FetchLike;
  private readonly instanceName: string;

  constructor(opts: NewsletterOptions) {
    this.db = opts.db;
    this.now = opts.now;
    this.connect = opts.connect ?? connectSmtp;
    this.fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.instanceName = opts.instanceName ?? 'Arclight';
  }

  /** Movies and episodes (grouped per series) whose files were added since `sinceMs`. */
  items(sinceMs: number, maxItems: number): NewsletterItem[] {
    const since = new Date(sinceMs).toISOString();
    const movieRows = this.db
      .select({ id: movies.id, title: movies.title, year: movies.year, overview: movies.overview, images: movies.images, added: mediaFiles.dateAdded })
      .from(mediaFiles)
      .innerJoin(movies, eq(mediaFiles.movieId, movies.id))
      .where(and(eq(mediaFiles.mediaType, 'movie'), gte(mediaFiles.dateAdded, since)))
      .orderBy(desc(mediaFiles.dateAdded))
      .all();
    const seenMovies = new Set<number>();
    const out: NewsletterItem[] = [];
    for (const m of movieRows) {
      if (seenMovies.has(m.id) || seenMovies.size >= maxItems) continue;
      seenMovies.add(m.id);
      out.push({ mediaType: 'movie', title: m.title, year: m.year || null, detail: null, addedAt: m.added, posterUrl: poster(m.images), overview: m.overview });
    }

    const epRows = this.db
      .select({ seriesId: episodes.seriesId, season: episodes.seasonNumber, episode: episodes.episodeNumber, added: mediaFiles.dateAdded })
      .from(episodes)
      .innerJoin(mediaFiles, eq(episodes.episodeFileId, mediaFiles.id))
      .where(and(isNotNull(episodes.episodeFileId), gte(mediaFiles.dateAdded, since)))
      .orderBy(desc(mediaFiles.dateAdded))
      .all();
    const perSeries = new Map<number, { codes: string[]; added: string }>();
    for (const e of epRows) {
      const entry = perSeries.get(e.seriesId) ?? { codes: [], added: e.added };
      entry.codes.push(`S${String(e.season).padStart(2, '0')}E${String(e.episode).padStart(2, '0')}`);
      perSeries.set(e.seriesId, entry);
    }
    const ids = [...perSeries.keys()].slice(0, maxItems);
    const seriesRows = ids.length
      ? this.db.select({ id: series.id, title: series.title, year: series.year, overview: series.overview, images: series.images }).from(series).where(inArray(series.id, ids)).all()
      : [];
    for (const s of seriesRows) {
      const entry = perSeries.get(s.id)!;
      const codes = [...new Set(entry.codes)].sort();
      const detail = codes.length === 1 ? codes[0]! : `${codes.length} new episodes (${codes[0]} - ${codes[codes.length - 1]})`;
      out.push({ mediaType: codes.length === 1 ? 'episode' : 'series', title: s.title, year: s.year || null, detail, addedAt: entry.added, posterUrl: poster(s.images), overview: s.overview });
    }
    return out.sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1));
  }

  private connection(settings: NewsletterSettings): { problem: string | null; conn: MailConnection | null } {
    if (settings.notificationId === null) return { problem: 'choose an email connection', conn: null };
    const row = this.db.select().from(notifications).where(eq(notifications.id, settings.notificationId)).get();
    if (!row) return { problem: 'the chosen email connection no longer exists', conn: null };
    if (row.implementation !== 'email' && row.implementation !== 'resend') return { problem: 'the chosen connection is not an email connection', conn: null };
    try {
      const conn: MailConnection =
        row.implementation === 'email'
          ? { kind: 'email', settings: parseAgentSettings('email', row.settings) }
          : { kind: 'resend', settings: parseAgentSettings('resend', row.settings) };
      return { problem: null, conn };
    } catch (err) {
      return { problem: `the email connection's settings are invalid: ${err instanceof Error ? err.message : String(err)}`, conn: null };
    }
  }

  private recipients(settings: NewsletterSettings, email: Pick<EmailSettings, 'to' | 'cc' | 'bcc'>): { to: string[]; bcc: string[] } {
    if (settings.recipients === 'connection') return { to: email.to, bcc: [...email.cc, ...email.bcc] };
    const addresses = this.db
      .select({ email: users.email, settings: users.settings })
      .from(users)
      .where(isNotNull(users.email))
      .all()
      // A user can opt out with the `newsletterOptOut` user setting.
      .filter((u) => (u.settings as Record<string, unknown> | null)?.['newsletterOptOut'] !== true)
      .flatMap((u) => (u.email && /^[^\s@]+@[^\s@]+$/.test(u.email) ? [u.email.trim()] : []));
    return { to: [], bcc: [...new Set(addresses)] };
  }

  render(items: NewsletterItem[]): { subject: string; html: string; text: string } {
    const movieCount = items.filter((i) => i.mediaType === 'movie').length;
    const showCount = items.length - movieCount;
    const parts: string[] = [];
    if (movieCount) parts.push(`${movieCount} ${movieCount === 1 ? 'movie' : 'movies'}`);
    if (showCount) parts.push(`${showCount} ${showCount === 1 ? 'show' : 'shows'}`);
    const subject = `New on ${this.instanceName} this week${parts.length ? `: ${parts.join(', ')}` : ''}`;
    const line = (i: NewsletterItem) => `${i.title}${i.year ? ` (${i.year})` : ''}${i.detail ? ` - ${i.detail}` : ''}`;
    const text = [
      `Recently added on ${this.instanceName}`,
      '',
      ...(movieCount ? ['Movies', ...items.filter((i) => i.mediaType === 'movie').map((i) => `  ${line(i)}`), ''] : []),
      ...(showCount ? ['Shows', ...items.filter((i) => i.mediaType !== 'movie').map((i) => `  ${line(i)}`), ''] : []),
      ...(items.length === 0 ? ['Nothing new this week.'] : []),
    ].join('\r\n');
    const card = (i: NewsletterItem) =>
      `<tr><td valign="top" style="padding:10px 14px 10px 0;width:72px">${
        i.posterUrl ? `<img src="${escapeHtml(i.posterUrl)}" width="64" alt="" style="display:block;width:64px;height:auto;border-radius:6px;border:0">` : ''
      }</td><td valign="top" style="padding:10px 0;border-bottom:1px solid #e3e8f0"><strong style="color:#0b1830">${escapeHtml(i.title)}</strong>${i.year ? ` <span style="color:#6b7a90">(${i.year})</span>` : ''}${
        i.detail ? `<br><span style="color:#2f7bff;font-size:14px">${escapeHtml(i.detail)}</span>` : ''
      }${i.overview ? `<br><span style="color:#4a5872;font-size:13px">${escapeHtml(i.overview.length > 220 ? `${i.overview.slice(0, 219)}…` : i.overview)}</span>` : ''}</td></tr>`;
    const section = (title: string, list: NewsletterItem[]) =>
      list.length
        ? `<h2 style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:#6b7a90;margin:24px 0 4px">${title}</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${list.map(card).join('')}</table>`
        : '';
    const html = emailLayout({
      instanceName: this.instanceName,
      preheader: subject,
      content: `<h1 style="margin:0;font-size:22px;line-height:1.3;color:#0b1830">Recently added on ${escapeHtml(this.instanceName)}</h1>${section('Movies', items.filter((i) => i.mediaType === 'movie'))}${section('Shows', items.filter((i) => i.mediaType !== 'movie'))}${
        items.length === 0 ? '<p style="margin:16px 0 0">Nothing new this week.</p>' : ''
      }`,
      footer: 'You get this weekly email because you have an account here.',
    });
    return { subject, html, text };
  }

  preview(settings: NewsletterSettings): NewsletterPreview {
    const items = this.items(this.now().getTime() - WEEK_MS, settings.maxItems);
    const { subject, html, text } = this.render(items);
    const { problem, conn } = this.connection(settings);
    const rcpt = conn ? this.recipients(settings, conn.settings) : { to: [], bcc: [] };
    const count = rcpt.to.length + rcpt.bcc.length;
    return {
      subject,
      from: conn?.settings.from ?? '',
      to: rcpt.to.join(', '),
      items,
      html,
      text,
      recipients: count,
      problem: problem ?? (count === 0 ? 'no recipients' : null),
    };
  }

  /** RFC 5322 multipart/alternative message (text + HTML). */
  buildMessage(input: { from: string; to: string[]; subject: string; html: string; text: string }): string {
    return buildMimeMessage({ fromName: this.instanceName, from: input.from, to: input.to, subject: input.subject, text: input.text, html: input.html, date: this.now() });
  }

  /** Sends the newsletter now and logs the run. Throws when it cannot be sent. */
  async send(settings: NewsletterSettings, trigger: 'scheduled' | 'manual'): Promise<NewsletterRun> {
    const sentAt = this.now().toISOString();
    const log = (recipients: number, items: number, error: string | null): NewsletterRun =>
      this.db.insert(newsletterRuns).values({ sentAt, trigger, recipients, items, error }).returning().get();
    const { problem, conn } = this.connection(settings);
    if (!conn) {
      log(0, 0, problem);
      throw new Error(problem ?? 'no email connection');
    }
    const items = this.items(this.now().getTime() - WEEK_MS, settings.maxItems);
    const rcpt = this.recipients(settings, conn.settings);
    const all = [...new Set([...rcpt.to, ...rcpt.bcc])];
    if (all.length === 0) {
      log(0, items.length, 'no recipients');
      throw new Error('no recipients');
    }
    const { subject, html, text } = this.render(items);
    try {
      if (conn.kind === 'email') {
        const email = conn.settings;
        await sendMail(this.connect, {
          host: email.host,
          port: email.port,
          security: email.security,
          username: email.username,
          password: email.password,
          from: email.from,
          recipients: all,
          message: this.buildMessage({ from: email.from, to: rcpt.to, subject, html, text }),
        });
      } else {
        await this.sendResend(conn.settings, rcpt, { subject, html, text });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(all.length, items.length, message);
      throw err;
    }
    return log(all.length, items.length, null);
  }

  /** Resend needs someone in To: with only Bcc recipients the sender addresses itself. */
  private async sendResend(r: ResendSettings, rcpt: { to: string[]; bcc: string[] }, msg: { subject: string; html: string; text: string }): Promise<void> {
    const from = `${this.instanceName.replace(/[<>"]/g, '')} <${r.from}>`;
    const to = rcpt.to.length ? rcpt.to : [r.from];
    const batches: string[][] = [];
    for (let i = 0; i < rcpt.bcc.length; i += RESEND_BATCH) batches.push(rcpt.bcc.slice(i, i + RESEND_BATCH));
    for (const [n, bcc] of (batches.length ? batches : [[]]).entries()) {
      // Later batches only go to their Bcc list, so To does not get the email twice.
      const batchTo = n === 0 ? to : [r.from];
      await sendResendEmail(this.fetch, r.apiKey, {
        from,
        to: batchTo,
        ...(bcc.length ? { bcc } : {}),
        ...(r.replyTo ? { reply_to: r.replyTo } : {}),
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        tags: [{ name: 'event', value: 'newsletter' }],
      });
    }
  }

  runs(limit = 10): NewsletterRun[] {
    return this.db.select().from(newsletterRuns).orderBy(desc(newsletterRuns.id)).limit(limit).all();
  }

  /** The last successful scheduled send. */
  lastScheduled(): string | null {
    return (
      this.db
        .select({ sentAt: newsletterRuns.sentAt })
        .from(newsletterRuns)
        .where(and(eq(newsletterRuns.trigger, 'scheduled'), isNull(newsletterRuns.error)))
        .orderBy(desc(newsletterRuns.id))
        .limit(1)
        .get()?.sentAt ?? null
    );
  }
}
