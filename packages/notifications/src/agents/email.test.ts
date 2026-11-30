import { describe, expect, it } from 'vitest';
import { GRAB, HEALTH_ISSUE, IMPORT } from '../../fixtures/events.js';
import { createAgent } from '../index.js';
import type { SmtpConnect } from '../smtp.js';
import { fakeSmtp } from '../test-utils.js';
import { EmailAgent, encodeHeaderValue } from './email.js';

const SETTINGS = {
  host: 'smtp.example',
  port: 587,
  username: 'mt',
  password: 'pw',
  from: 'mt@example.com',
  to: ['a@example.com'],
  cc: ['c@example.com'],
  bcc: ['hidden@example.com'],
};

const OK_SCRIPT = [
  '250-smtp.example\r\n250-STARTTLS\r\n250 AUTH PLAIN\r\n',
  '220 go\r\n',
  '250-smtp.example\r\n250 AUTH PLAIN\r\n',
  '235 ok\r\n',
  '250 ok\r\n',
  '250 ok\r\n',
  '250 ok\r\n',
  '250 ok\r\n',
  '354 go\r\n',
  '250 queued\r\n',
  '221 bye\r\n',
];

function decodeBody(raw: string): string {
  const body = raw.split('\r\n\r\n')[1] ?? '';
  return Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8');
}

describe('EmailAgent', () => {
  it('builds a grab message with proper headers and a base64 UTF-8 body', () => {
    const agent = new EmailAgent({ ...SETTINGS, security: 'starttls', subjectPrefix: '[MT]', format: 'text' }, { now: () => new Date('2026-10-25T12:00:00Z') });
    const message = agent.buildMessage(GRAB);
    expect(message.subject).toBe('[MT] Episode Grabbed: Signal Lost (2023) - S02E03-E04 - Dead Air + Carrier Wave');
    expect(message.recipients).toEqual(['a@example.com', 'c@example.com', 'hidden@example.com']);

    const headers = message.raw.split('\r\n\r\n')[0]!.split('\r\n');
    expect(headers).toContain('From: Arclight <mt@example.com>');
    expect(headers).toContain('To: a@example.com');
    expect(headers).toContain('Cc: c@example.com');
    expect(headers.some((h) => h.startsWith('Bcc:'))).toBe(false);
    expect(headers).toContain('Date: Sun, 25 Oct 2026 12:00:00 GMT');
    expect(headers).toContain('Content-Type: text/plain; charset=utf-8');
    expect(headers.some((h) => /^Message-ID: <[0-9a-f]{24}@example\.com>$/.test(h))).toBe(true);
    expect(message.raw).not.toContain('\n\n'); // CRLF only
    expect(decodeBody(message.raw)).toContain('Quality: WEBDL-1080p');
  });

  it('encodes non-ASCII subjects and describes imports and health issues', () => {
    const agent = new EmailAgent({ ...SETTINGS, security: 'starttls', subjectPrefix: '[Média]', format: 'text' });
    const imported = agent.buildMessage(IMPORT);
    expect(imported.subject).toBe('[Média] Movie Imported: Harbour Lights (2021)');
    expect(imported.raw).toContain(`Subject: ${encodeHeaderValue(imported.subject)}`);
    expect(imported.raw).toContain('Subject: =?UTF-8?B?');
    expect(decodeBody(imported.raw)).toContain('Path: Harbour Lights (2021) Bluray-1080p.mkv');

    const health = agent.buildMessage(HEALTH_ISSUE);
    expect(health.subject).toBe('[Média] Health Issue: Error: Health Issue: Error');
    expect(decodeBody(health.raw)).toContain('Source: downloadClients');
  });

  it('delivers through the SMTP client with the configured security and recipients', async () => {
    const server = fakeSmtp(OK_SCRIPT);
    const agent = createAgent('email', SETTINGS, { connect: server.connect });
    await agent.send(GRAB);

    expect(server.options).toEqual([{ host: 'smtp.example', port: 587, tls: false }]);
    const commands = server.connections[0]!.commands();
    expect(commands).toContain('STARTTLS');
    expect(commands.filter((c) => c.startsWith('RCPT TO'))).toEqual(['RCPT TO:<a@example.com>', 'RCPT TO:<c@example.com>', 'RCPT TO:<hidden@example.com>']);
    expect(commands.find((c) => c.startsWith('From:'))).toContain('Subject: [Arclight] Episode Grabbed');
  });

  it('puts Bcc-only recipients out of sight and addresses the message to the sender', () => {
    const agent = new EmailAgent({ ...SETTINGS, to: [], cc: [], bcc: ['x@example.com', 'y@example.com', 'X@example.com'], security: 'starttls', subjectPrefix: '', format: 'text' });
    const message = agent.buildMessage(GRAB);
    expect(message.recipients).toEqual(['x@example.com', 'y@example.com']);
    const headers = message.raw.split('\r\n\r\n')[0]!;
    expect(headers).toContain('To: mt@example.com');
    expect(headers).not.toContain('x@example.com');
    expect(headers).not.toContain('y@example.com');
    expect(headers).not.toMatch(/^(Cc|Bcc):/m);
  });

  it('sends one SMTP transaction per 50 recipients', async () => {
    const bcc = Array.from({ length: 60 }, (_, i) => `u${i}@example.com`);
    const script = (n: number) => [...OK_SCRIPT.slice(0, 5), ...Array.from({ length: n }, () => '250 ok\r\n'), ...OK_SCRIPT.slice(8)];
    const servers = [fakeSmtp(script(50)), fakeSmtp(script(10))];
    let calls = 0;
    const connect: SmtpConnect = (opts) => servers[calls++]!.connect(opts);
    const agent = createAgent('email', { ...SETTINGS, to: [], cc: [], bcc }, { connect });
    await agent.send(GRAB);
    expect(calls).toBe(2);
    const rcpts = servers.map((s) => s.connections[0]!.commands().filter((x) => x.startsWith('RCPT TO')).length);
    expect(rcpts).toEqual([50, 10]);
  });

  it('fails with a clear error when there is nobody to send to', async () => {
    const settings = { host: 'smtp.example', from: 'mt@example.com' };
    const agent = createAgent('email', settings, { connect: fakeSmtp([]).connect });
    await expect(agent.send(GRAB)).rejects.toMatchObject({ code: 'invalidSettings', message: 'No recipients: pick users or add email addresses on the notification' });
  });

  it('surfaces SMTP failures from test()', async () => {
    const server = fakeSmtp(['250-x\r\n250 AUTH PLAIN\r\n', '535 bad credentials\r\n']);
    const agent = createAgent('email', { ...SETTINGS, security: 'none' }, { connect: server.connect });
    await expect(agent.test()).rejects.toMatchObject({ agent: 'email', code: 'unauthorized' });
  });
});
