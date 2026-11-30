import { renderEventEmail } from '../email-html.js';
import { emailDesign } from '../template.js';
import { buildMimeMessage, encodeHeaderValue } from '../mime.js';
import type { EmailSettings } from '../settings.js';
import { connectSmtp, sendMail, type SmtpConnect } from '../smtp.js';
import type { NotificationEvent } from '../types.js';
import { chunk, noRecipientsError, uniqueAddresses } from '../email-recipients.js';
import { BaseAgent, MESSAGE_EVENTS, type AgentDeps } from './base.js';

export interface MailMessage {
  from: string;
  /** Envelope recipients: To, Cc and Bcc (deduplicated). */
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

  /**
   * The message as it is sent. Nobody in Bcc shows in the headers; when there is no To (the
   * notification's own recipients all go in Bcc), To is the sender's own address so the
   * recipients never see each other.
   */
  buildMessage(event: NotificationEvent): MailMessage {
    const to = this.settings.to ?? [];
    const cc = this.settings.cc ?? [];
    const bcc = this.settings.bcc ?? [];
    const recipients = uniqueAddresses([...to, ...cc, ...bcc]);
    if (recipients.length === 0) throw noRecipientsError(this.kind);
    const formatted = this.format(event);
    const design = this.template ? emailDesign(event, formatted, this.template.email) : undefined;
    const subjectLine = design?.subject ?? `${formatted.subject}: ${design?.headline ?? formatted.title}`;
    const subject = `${this.settings.subjectPrefix} ${subjectLine}`.trim();
    const html = this.settings.format !== 'text';
    const rendered = renderEventEmail(formatted, { instanceName: event.instanceName, subject, timestamp: event.timestamp, ...(design ? { design } : {}) });
    const raw = buildMimeMessage({
      fromName: event.instanceName,
      from: this.settings.from,
      to: to.length ? to : [this.settings.from],
      cc,
      subject,
      text: html ? rendered.text : `${formatted.title}\n\n${formatted.body}\n`,
      html: html ? rendered.html : undefined,
      date: this.now(),
    });
    return {
      from: this.settings.from,
      recipients,
      subject,
      raw,
    };
  }

  /** The same message goes out once per batch of 50 envelope recipients. */
  protected async deliver(event: NotificationEvent): Promise<void> {
    const message = this.buildMessage(event);
    for (const batch of chunk(message.recipients)) {
      await sendMail(this.connect, {
        host: this.settings.host,
        port: this.settings.port,
        security: this.settings.security,
        username: this.settings.username,
        password: this.settings.password,
        from: message.from,
        recipients: batch,
        message: message.raw,
      });
    }
  }
}
