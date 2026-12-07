import { describe, expect, it } from 'vitest';
import { GRAB, IMPORT } from '../../fixtures/events.js';
import { createAgent, parseAgentSettings } from '../index.js';
import type { FetchLike } from '../http.js';
import { RESEND_TEMPLATE_VARIABLES, RESEND_URL, ResendAgent, resendVariableName, resendVariables, type ResendEmail } from './resend.js';

const SETTINGS = { apiKey: 're_secret', from: 'alerts@example.com', to: ['me@example.com'] };

function recorder(status = 200, json: unknown = { id: 'abc' }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init: init ?? {} });
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetch, calls, body: (i = 0) => JSON.parse(String(calls[i]!.init.body)) as ResendEmail };
}

describe('Resend settings', () => {
  it('applies defaults and checks template keys', () => {
    const s = parseAgentSettings('resend', SETTINGS);
    expect(s.templates).toEqual({});
    expect(s.subjectPrefix).toBe('[Arclight]');
    expect(s.templateSubject).toBe(false);
    expect(() => parseAgentSettings('resend', { ...SETTINGS, templates: { notAnEvent: 'x' } })).toThrow(/Template keys/);
    expect(() => parseAgentSettings('resend', { ...SETTINGS, to: Array.from({ length: 51 }, (_, i) => `u${i}@example.com`) })).toThrow();
  });
});

describe('resend variables', () => {
  it('names variables in UPPER_SNAKE', () => {
    expect(resendVariableName('posterUrl')).toBe('POSTER_URL');
    expect(resendVariableName('instanceName')).toBe('INSTANCE_NAME');
    expect(resendVariableName('title')).toBe('TITLE');
    expect(RESEND_TEMPLATE_VARIABLES.map((v) => v.name)).toContain('MEDIA_TITLE');
    expect(RESEND_TEMPLATE_VARIABLES.map((v) => v.name)).not.toContain('EVENT');
    for (const v of RESEND_TEMPLATE_VARIABLES) expect(v.name).toMatch(/^[A-Z0-9_]{1,50}$/);
  });

  it('sends every variable as a string, blank when unset', () => {
    const vars = resendVariables(GRAB);
    expect(Object.keys(vars).sort()).toEqual(RESEND_TEMPLATE_VARIABLES.map((v) => v.name).sort());
    expect(vars['QUALITY']).toBe('WEBDL-1080p');
    expect(vars['POSTER_URL']).toBe('https://img.example/poster.jpg');
    expect(vars['REASON']).toBe('');
    for (const value of Object.values(vars)) {
      expect(typeof value).toBe('string');
      expect(value.length).toBeLessThanOrEqual(2000);
    }
  });
});

describe('ResendAgent', () => {
  it("posts Arclight's built-in HTML when no template is set", async () => {
    const r = recorder();
    const agent = createAgent('resend', { ...SETTINGS, cc: ['c@example.com'], replyTo: 'reply@example.com' }, { fetch: r.fetch });
    await agent.send(GRAB);
    expect(r.calls[0]!.url).toBe(RESEND_URL);
    const headers = r.calls[0]!.init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer re_secret');
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    const body = r.body();
    expect(body.from).toBe('Arclight <alerts@example.com>');
    expect(body.to).toEqual(['me@example.com']);
    expect(body.cc).toEqual(['c@example.com']);
    expect(body.bcc).toBeUndefined();
    expect(body.reply_to).toBe('reply@example.com');
    expect(body.subject).toBe('[Arclight] Episode Grabbed: Signal Lost (2023) - S02E03-E04 - Dead Air + Carrier Wave');
    expect(body.html).toContain('<!doctype html>');
    expect(body.text).toContain('Quality: WEBDL-1080p');
    expect(body.template).toBeUndefined();
    expect(body.tags).toEqual([{ name: 'event', value: 'grab' }]);
  });

  it('uses the per-event template, falling back to default, and never sends html with it', () => {
    const agent = new ResendAgent(parseAgentSettings('resend', { ...SETTINGS, templates: { grab: 'grabbed-v2', default: 'arclight-alert' } }));
    const grab = agent.buildEmail(GRAB);
    expect(grab.template?.id).toBe('grabbed-v2');
    expect(grab.template?.variables['MEDIA_TITLE']).toBe('Signal Lost');
    expect(grab.subject).toContain('Episode Grabbed');
    expect(grab.html).toBeUndefined();
    expect(grab.text).toBeUndefined();
    expect(agent.buildEmail(IMPORT).template?.id).toBe('arclight-alert');
  });

  it("leaves the subject to the template when asked", () => {
    const agent = new ResendAgent(parseAgentSettings('resend', { ...SETTINGS, templates: { default: 't' }, templateSubject: true }));
    expect(agent.buildEmail(GRAB).subject).toBeUndefined();
  });

  it('sends Bcc-only recipients in batches of 50, addressed to the sender', async () => {
    const r = recorder();
    const bcc = Array.from({ length: 120 }, (_, i) => `user${i}@example.com`);
    const agent = createAgent('resend', { ...SETTINGS, to: [], cc: [], bcc: [...bcc, 'USER0@example.com'] }, { fetch: r.fetch });
    await agent.send(GRAB);
    expect(r.calls).toHaveLength(3);
    const bodies = [0, 1, 2].map((i) => r.body(i));
    expect(bodies.map((b) => b.bcc?.length)).toEqual([50, 50, 20]);
    for (const b of bodies) {
      expect(b.to).toEqual(['alerts@example.com']);
      expect(b.cc).toBeUndefined();
    }
    expect(bodies.flatMap((b) => b.bcc)).toEqual(bcc);
  });

  it('keeps old settings with a To list working and fails clearly without recipients', async () => {
    const agent = new ResendAgent(parseAgentSettings('resend', { ...SETTINGS, bcc: ['hidden@example.com'] }));
    expect(agent.buildEmails(GRAB)).toMatchObject([{ to: ['me@example.com'], bcc: ['hidden@example.com'] }]);
    const empty = createAgent('resend', { apiKey: 're_x', from: 'alerts@example.com' }, { fetch: recorder().fetch });
    await expect(empty.send(GRAB)).rejects.toMatchObject({
      code: 'invalidSettings',
      message: 'No recipients: pick users or add email addresses on the notification',
    });
  });

  it('reports Resend errors', async () => {
    const r = recorder(403, { name: 'validation_error', message: 'The domain is not verified' });
    const agent = createAgent('resend', SETTINGS, { fetch: r.fetch });
    await expect(agent.test()).rejects.toMatchObject({ agent: 'resend', code: 'unauthorized' });
  });
});
