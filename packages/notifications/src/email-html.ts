/**
 * Arclight's built-in HTML email designs.
 *
 * Every email Arclight sends (event alerts through the Email and Resend connections, request
 * updates, the weekly newsletter) shares one layout: a dark brand header, a white card and a
 * small footer. It is written for mail clients, not browsers: tables for layout, inline
 * styles only, no web fonts, no scripts, images optional. Plain text always goes alongside.
 */

import type { FormattedEvent, Severity } from './format.js';
import type { EmailDesign } from './template.js';

/** Accent colour per severity: the header rule, the label pill and the buttons. */
export const SEVERITY_COLORS: Record<Severity, string> = {
  info: '#2f7bff',
  success: '#1f9d6b',
  upgrade: '#7a5af8',
  warning: '#c98a0b',
  error: '#d93f45',
};

const BRAND_NAVY = '#0b1830';
const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Only http(s) links and images make it into an email. */
export function safeUrl(url: string | undefined): string | undefined {
  return url && /^https?:\/\//i.test(url) ? url : undefined;
}

/** Plain text as HTML paragraphs: blank lines split paragraphs, single newlines become <br>. */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .filter((p) => p.trim() !== '')
    .map((p) => `<p style="margin:0 0 12px">${escapeHtml(p.trim()).replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
}

export function emailButton(label: string, url: string, color: string, primary = true): string {
  const style = primary
    ? `background:${color};color:#ffffff;border:1px solid ${color}`
    : `background:#ffffff;color:${color};border:1px solid ${color}`;
  return `<a href="${escapeHtml(url)}" style="${style};display:inline-block;padding:10px 18px;margin:0 8px 8px 0;border-radius:8px;font-weight:600;font-size:14px;text-decoration:none">${escapeHtml(label)}</a>`;
}

export interface EmailLayoutOptions {
  /** Shown in the header and footer. */
  instanceName: string;
  /** Hidden inbox preview line. */
  preheader?: string;
  /** Accent colour (header rule). */
  accent?: string;
  /** Full-width image above the card content (fanart). */
  bannerUrl?: string | undefined;
  /** Inner HTML of the card. */
  content: string;
  /** Extra footer line, e.g. "You get this because…". */
  footer?: string;
}

/** The shared document: header, card, footer. */
export function emailLayout(o: EmailLayoutOptions): string {
  const accent = o.accent ?? SEVERITY_COLORS.info;
  const banner = safeUrl(o.bannerUrl);
  const preheader = o.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(o.preheader)}</div>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(o.preheader ?? o.instanceName)}</title></head>
<body style="margin:0;padding:0;background:#eef2f7;-webkit-text-size-adjust:100%">${preheader}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef2f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;font-family:${FONT};color:#14213d">
<tr><td style="background:${BRAND_NAVY};border-radius:14px 14px 0 0;padding:18px 24px;border-bottom:3px solid ${accent}">
<span style="color:#e9fdff;font-size:17px;font-weight:700;letter-spacing:0.02em">${escapeHtml(o.instanceName)}</span>
</td></tr>
${banner ? `<tr><td style="background:${BRAND_NAVY};line-height:0"><img src="${escapeHtml(banner)}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>` : ''}
<tr><td style="background:#ffffff;border-radius:0 0 14px 14px;padding:24px;font-size:15px;line-height:1.55">
${o.content}
</td></tr>
<tr><td style="padding:16px 8px;text-align:center;font-size:12px;line-height:1.5;color:#6b7a90">
Sent by ${escapeHtml(o.instanceName)}${o.footer ? `<br>${escapeHtml(o.footer)}` : ''}
</td></tr>
</table></td></tr></table></body></html>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** The label on the main button: Arclight pages say "Open in …", outside links "View details". */
function linkLabel(link: string, instanceName: string): string {
  return /themoviedb\.org|thetvdb\.com|imdb\.com|musicbrainz\.org/i.test(link) ? 'View details' : `Open in ${instanceName}`;
}

/**
 * The part of the plain-text body that is not already shown elsewhere: the agents' text body
 * repeats the subject, every field as "Name: value" and the links, which the email lays out
 * as a heading, a details table and buttons. A body from a message template is kept whole.
 */
export function proseOf(formatted: FormattedEvent): string {
  if (formatted.templated?.body) return formatted.body.trim();
  const shown = new Set<string>([
    formatted.subject,
    formatted.title,
    ...formatted.fields.map((f) => `${f.name}: ${f.value}`),
    ...(formatted.link ? [formatted.link] : []),
    ...(formatted.actions ?? []).flatMap((a) => [a.url, `${a.label}: ${a.url}`]),
  ]);
  return formatted.body
    .split(/\r?\n/)
    .filter((line) => !shown.has(line.trim()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * One notification event as an email. `formatted` is the event after the destination's
 * message templates, so a custom title or body shows up here too. `design` (an email template
 * resolved by `emailDesign`) replaces the headline, body, images, details and button label.
 */
export function renderEventEmail(
  formatted: FormattedEvent,
  opts: { instanceName: string; subject: string; timestamp?: string; design?: EmailDesign },
): RenderedEmail {
  const design = opts.design;
  const accent = SEVERITY_COLORS[formatted.severity];
  const poster = safeUrl(design ? design.imageUrl : formatted.posterUrl);
  const bannerUrl = design ? design.bannerUrl : poster ? undefined : formatted.fanartUrl;
  const link = safeUrl(formatted.link);
  const fields = formatted.fields.filter((f) => f.value.trim() !== '');
  const overview = design?.body ? undefined : fields.find((f) => f.name === 'Overview');
  const details = design?.showDetails === false ? [] : fields.filter((f) => f.name !== 'Overview');
  const prose = design?.body ?? proseOf(formatted);
  const headline = design?.headline ?? formatted.title;
  const mainLabel = (url: string): string => design?.buttonLabel ?? linkLabel(url, opts.instanceName);

  const pill = `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${accent}1a;color:${accent};font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase">${escapeHtml(formatted.subject)}</span>`;
  const heading = `<h1 style="margin:12px 0 12px;font-size:22px;line-height:1.3;color:#0b1830">${escapeHtml(headline)}</h1>`;
  const person = formatted.person && !fields.some((f) => f.value === formatted.person?.name) ? `<p style="margin:0 0 12px;color:#4a5872;font-size:14px">${escapeHtml(formatted.person.name)}</p>` : '';
  const body = `${person}${textToHtml(prose)}${overview ? `<p style="margin:0 0 12px;color:#4a5872">${escapeHtml(overview.value)}</p>` : ''}`;
  const main = poster
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td width="112" valign="top" style="padding:0 16px 12px 0"><img src="${escapeHtml(poster)}" width="112" alt="" style="display:block;width:112px;height:auto;border-radius:8px;border:0"></td>
<td valign="top">${body}</td></tr></table>`
    : body;
  const table = details.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 16px;border-top:1px solid #e3e8f0;font-size:14px">${details
        .map(
          (f) =>
            `<tr><td valign="top" style="padding:8px 12px 8px 0;border-bottom:1px solid #e3e8f0;color:#6b7a90;white-space:nowrap">${escapeHtml(f.name)}</td><td valign="top" style="padding:8px 0;border-bottom:1px solid #e3e8f0;color:#14213d;word-break:break-word">${escapeHtml(f.value).replace(/\r?\n/g, '<br>')}</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const actions = (formatted.actions ?? []).filter((a) => safeUrl(a.url));
  const buttons = [
    ...(link ? [emailButton(mainLabel(link), link, accent, true)] : []),
    ...actions.map((a, i) => emailButton(a.label, a.url, accent, !link && i === 0)),
  ];
  const content = `${pill}${heading}${main}${table}${buttons.length ? `<div style="margin-top:8px">${buttons.join('')}</div>` : ''}`;
  const when = opts.timestamp && !Number.isNaN(Date.parse(opts.timestamp)) ? new Date(opts.timestamp).toUTCString() : undefined;

  const textLines = [
    headline,
    '',
    ...(prose ? [prose] : []),
    ...(overview ? ['', overview.value] : []),
    ...(details.length ? ['', ...details.map((f) => `${f.name}: ${f.value}`)] : []),
    ...(link ? ['', `${mainLabel(link)}: ${link}`] : []),
    ...actions.map((a) => `${a.label}: ${a.url}`),
  ];
  return {
    subject: opts.subject,
    html: emailLayout({
      instanceName: opts.instanceName,
      preheader: headline,
      accent,
      bannerUrl,
      content,
      ...(when ? { footer: when } : {}),
    }),
    text: `${textLines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`,
  };
}
