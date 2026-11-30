/**
 * Resend (resend.com): email through Resend's HTTP API instead of SMTP.
 *
 * Each event goes out either with a template you designed and published in Resend (picked per
 * event type, with `default` as the fallback) or, without one, as Arclight's built-in HTML
 * email. Template variables are Arclight's message-template variables in Resend's
 * UPPER_SNAKE style: {{{TITLE}}}, {{{MEDIA_TITLE}}}, {{{POSTER_URL}}} and so on.
 */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { renderEventEmail } from '../email-html.js';
import { formatEvent, type FormattedEvent } from '../format.js';
import { httpRequest, type FetchLike } from '../http.js';
import { emailDesign, TEMPLATE_KEYS, TEMPLATE_VARIABLES, templateContext } from '../template.js';
import type { NotificationAgentKind, NotificationEvent, NotificationEventType } from '../types.js';
import { chunk, noRecipientsError, uniqueAddresses } from '../email-recipients.js';
import { BaseAgent, MESSAGE_EVENTS, type AgentDeps } from './base.js';

export const RESEND_URL = 'https://api.resend.com/emails';
/** Resend's limit on `to`. */
export const RESEND_MAX_TO = 50;
/** Resend's limit on one variable's value. */
const MAX_VARIABLE_LENGTH = 2000;

const TEMPLATE_KEY_SET: ReadonlySet<string> = new Set(TEMPLATE_KEYS);

export const ResendSettings = z.object({
  apiKey: z.string().min(1).describe('A Resend API key with sending access (starts with re_).'),
  from: z.email().describe('Sender address on a domain you verified in Resend.'),
  to: z
    .array(z.email())
    .max(RESEND_MAX_TO)
    .default([])
    .describe(
      'Fallback recipients (at most 50). Each notification normally picks its own recipients (users or addresses); this list is used only when it has none.',
    ),
  cc: z.array(z.email()).default([]).describe('CC recipients (fallback only, with To).'),
  bcc: z.array(z.email()).default([]).describe('BCC recipients (fallback only, with To).'),
  replyTo: z.email().optional().describe('Where replies go. Leave blank to reply to the sender.'),
  subjectPrefix: z.string().max(100).default('[Arclight]').describe('Prepended to every subject line.'),
  templates: z
    .record(z.string(), z.string().trim().min(1).max(200))
    .default({})
    .refine((t) => Object.keys(t).every((k) => TEMPLATE_KEY_SET.has(k)), {
      message: `Template keys must be "default" or an event type (${TEMPLATE_KEYS.slice(1, 6).join(', ')}, ...).`,
    })
    .describe(
      'Resend template ID or alias per event: the key is an event type (grab, import, requestAvailable, ...) or "default" for every other event. Events without a template get Arclight\'s built-in email.',
    ),
  templateSubject: z
    .boolean()
    .default(false)
    .describe("Use the template's own subject line instead of Arclight's. The template needs a default subject."),
});
export type ResendSettings = z.infer<typeof ResendSettings>;

/** `posterUrl` -> `POSTER_URL`. */
export function resendVariableName(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

/** Every variable a Resend template can use, with what it holds (for the docs and the UI). */
export const RESEND_TEMPLATE_VARIABLES: readonly { name: string; description: string }[] = [
  ...TEMPLATE_VARIABLES.filter((v) => v.name !== 'event').map((v) => ({ name: resendVariableName(v.name), description: v.description })),
  { name: 'ACTION_LABEL', description: 'Label of the first action button, e.g. "Approve"' },
  { name: 'ACTION_URL', description: 'Link of the first action button' },
];

function stringValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  const s = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  return s.length > MAX_VARIABLE_LENGTH ? `${s.slice(0, MAX_VARIABLE_LENGTH - 1)}…` : s;
}

/** The values sent to a Resend template for one event. Every variable is always present (blank when unset). */
export function resendVariables(event: NotificationEvent, formatted: FormattedEvent = formatEvent(event)): Record<string, string> {
  const ctx = templateContext(event, formatted);
  const out: Record<string, string> = {};
  for (const v of TEMPLATE_VARIABLES) {
    if (v.name !== 'event') out[resendVariableName(v.name)] = stringValue(ctx[v.name]);
  }
  const action = formatted.actions?.[0];
  out['ACTION_LABEL'] = stringValue(action?.label);
  out['ACTION_URL'] = stringValue(action?.url);
  return out;
}

export interface ResendEmail {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  reply_to?: string;
  subject?: string;
  html?: string;
  text?: string;
  template?: { id: string; variables: Record<string, string> };
  tags?: { name: string; value: string }[];
}

/** POST one email to Resend. Throws a NotificationError on failure. */
export async function sendResendEmail(fetchImpl: FetchLike, apiKey: string, email: ResendEmail, kind: NotificationAgentKind = 'resend'): Promise<void> {
  await httpRequest(fetchImpl, kind, RESEND_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'Idempotency-Key': randomUUID() },
    body: JSON.stringify(email),
    label: 'Resend',
  });
}

export class ResendAgent extends BaseAgent {
  readonly kind = 'resend' as const;
  readonly supportedEvents = MESSAGE_EVENTS;

  constructor(
    private readonly settings: ResendSettings,
    deps: AgentDeps = {},
  ) {
    super(deps);
  }

  templateFor(type: NotificationEventType): string | undefined {
    const t = this.settings.templates ?? {};
    return t[type] ?? t['default'];
  }

  /**
   * The emails one event goes out as. Bcc is sent in batches of 50 (Resend's limit per
   * field): the first email carries the To and Cc, later ones only a batch of Bcc. An email
   * without To (the notification's recipients are all Bcc) is addressed to the sender, so
   * recipients never see each other.
   */
  buildEmails(event: NotificationEvent): ResendEmail[] {
    const to = uniqueAddresses(this.settings.to ?? []);
    const cc = uniqueAddresses(this.settings.cc ?? []);
    const shown = new Set([...to, ...cc].map((a) => a.toLowerCase()));
    const bcc = uniqueAddresses(this.settings.bcc ?? []).filter((a) => !shown.has(a.toLowerCase()));
    if (to.length + cc.length + bcc.length === 0) throw noRecipientsError(this.kind);
    const email = this.buildEmail(event);
    return chunk(bcc).map((batch, i) => {
      const { cc: _cc, bcc: _bcc, ...rest } = email;
      return {
        ...rest,
        to: i === 0 && to.length ? to : [this.settings.from],
        ...(i === 0 && cc.length ? { cc } : {}),
        ...(batch.length ? { bcc: batch } : {}),
      };
    });
  }

  buildEmail(event: NotificationEvent): ResendEmail {
    const formatted = this.format(event);
    const design = this.template ? emailDesign(event, formatted, this.template.email) : undefined;
    const subjectLine = design?.subject ?? `${formatted.subject}: ${design?.headline ?? formatted.title}`;
    const subject = `${this.settings.subjectPrefix ?? ''} ${subjectLine}`.trim();
    const from = `${event.instanceName.replace(/[<>"]/g, '')} <${this.settings.from}>`;
    const base: ResendEmail = {
      from,
      to: this.settings.to,
      ...(this.settings.cc?.length ? { cc: this.settings.cc } : {}),
      ...(this.settings.bcc?.length ? { bcc: this.settings.bcc } : {}),
      ...(this.settings.replyTo ? { reply_to: this.settings.replyTo } : {}),
      tags: [{ name: 'event', value: event.type }],
    };
    // The email template's Resend template wins over the service's own map.
    const templateId = this.template?.email?.resendTemplate?.trim() || this.templateFor(event.type);
    if (templateId) {
      return {
        ...base,
        ...(this.settings.templateSubject ? {} : { subject }),
        template: {
          id: templateId,
          variables: {
            ...resendVariables(event, formatted),
            // The email template's image pick and texts, when it has them.
            ...(design ? { IMAGE_URL: design.imageUrl ?? '' } : {}),
            ...(design?.headline ? { TITLE: design.headline } : {}),
            ...(design?.body ? { BODY: design.body } : {}),
          },
        },
      };
    }
    const rendered = renderEventEmail(formatted, { instanceName: event.instanceName, subject, timestamp: event.timestamp, ...(design ? { design } : {}) });
    return { ...base, subject, html: rendered.html, text: rendered.text };
  }

  protected async deliver(event: NotificationEvent): Promise<void> {
    for (const email of this.buildEmails(event)) await sendResendEmail(this.fetch, this.settings.apiKey, email);
  }
}
