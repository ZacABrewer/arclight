import { renderEventEmail } from '../email-html.js';
import { emailDesign } from '../template.js';
import { buildMimeMessage, encodeHeaderValue } from '../mime.js';
import type { EmailSettings } from '../settings.js';
import { connectSmtp, sendMail, type SmtpConnect } from '../smtp.js';
import type { NotificationEvent } from '../types.js';
import { BaseAgent, MESSAGE_EVENTS, type AgentDeps } from './base.js';

export interface MailMessage {
  from: string;
  recipients: string[];
  subject: string;
  /** Full RFC 5322 message, CRLF line endings. */
  raw: string;
}

export { encodeHeaderValue };

export class EmailAgent extends BaseAgent {
  readonly kind = 'email' as const;
  readonly supportedEvents = MESSAGE_EVENTS;
  private readonly connect: SmtpConnect;

  constructor(
    private readonly settings: EmailSettings,
    deps: AgentDeps = {},
  ) {
    super(deps);
    this.connect = deps.connect ?? connectSmtp;
  }

  buildMessage(event: NotificationEvent): MailMessage {
    const formatted = this.format(event);
    const design = this.template ? emailDesign(event, formatted, this.template.email) : undefined;
    const subjectLine = design?.subject ?? `${formatted.subject}: ${design?.headline ?? formatted.title}`;
    const subject = `${this.settings.subjectPrefix} ${subjectLine}`.trim();
    const html = this.settings.format !== 'text';
    const rendered = renderEventEmail(formatted, { instanceName: event.instanceName, subject, timestamp: event.timestamp, ...(design ? { design } : {}) });
    const raw = buildMimeMessage({
      fromName: event.instanceName,
      from: this.settings.from,
      to: this.settings.to,
      cc: this.settings.cc,
      subject,
      text: html ? rendered.text : `${formatted.title}\n\n${formatted.body}\n`,
      html: html ? rendered.html : undefined,
      date: this.now(),
    });
    return {
      from: this.settings.from,
      recipients: [...new Set([...this.settings.to, ...this.settings.cc, ...this.settings.bcc])],
      subject,
      raw,
    };
  }

  protected async deliver(event: NotificationEvent): Promise<void> {
    const message = this.buildMessage(event);
    await sendMail(this.connect, {
      host: this.settings.host,
      port: this.settings.port,
      security: this.settings.security,
      username: this.settings.username,
      password: this.settings.password,
      from: message.from,
      recipients: message.recipients,
      message: message.raw,
    });
  }
}
