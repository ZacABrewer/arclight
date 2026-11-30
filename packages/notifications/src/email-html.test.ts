import { describe, expect, it } from 'vitest';
import { GRAB, HEALTH_ISSUE, IMPORT } from '../fixtures/events.js';
import { emailLayout, escapeHtml, proseOf, renderEventEmail, safeUrl, textToHtml } from './email-html.js';
import { formatEvent } from './format.js';
import { buildMimeMessage } from './mime.js';

describe('email html helpers', () => {
  it('escapes markup and keeps only http(s) links', () => {
    expect(escapeHtml(`<b a="1">'&'</b>`)).toBe('&lt;b a=&quot;1&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;');
    expect(safeUrl('https://x.example/a')).toBe('https://x.example/a');
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl(undefined)).toBeUndefined();
  });

  it('turns text into paragraphs and line breaks', () => {
    expect(textToHtml('one\ntwo\n\n<three>')).toBe('<p style="margin:0 0 12px">one<br>two</p><p style="margin:0 0 12px">&lt;three&gt;</p>');
  });

  it('wraps content in the shared layout', () => {
    const html = emailLayout({ instanceName: 'Home <Media>', preheader: 'Hi', content: '<p>body</p>', footer: 'later' });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('Home &lt;Media&gt;');
    expect(html).toContain('<p>body</p>');
    expect(html).toContain('later');
    expect(html).not.toContain('<script');
  });
});

describe('renderEventEmail', () => {
  it('lays a grab out as heading, poster, details table and a button, without repeating the details as text', () => {
    const formatted = formatEvent(GRAB);
    const email = renderEventEmail(formatted, { instanceName: 'Arclight', subject: 'S', timestamp: GRAB.timestamp });
    expect(email.subject).toBe('S');
    expect(email.html).toContain('Episode Grabbed');
    expect(email.html).toContain(escapeHtml(formatted.title));
    expect(email.html).toContain('src="https://img.example/poster.jpg"');
    expect(email.html).toContain('>WEBDL-1080p<');
    expect(email.html).toContain('href="https://mt.example.com/series/7"');
    expect(email.html).toContain('Open in Arclight');
    // The overview is a paragraph, not a table row; "Quality: ..." is not repeated as prose.
    expect(email.html).toContain('A radio operator hears a broadcast');
    expect(email.html).not.toContain('Quality: WEBDL-1080p');
    expect(email.text).toContain('Quality: WEBDL-1080p');
    expect(email.text).toContain('Open in Arclight: https://mt.example.com/series/7');
    expect(email.text.split('Quality: WEBDL-1080p')).toHaveLength(2);
  });

  it('colours by severity and keeps health text', () => {
    const imported = renderEventEmail(formatEvent(IMPORT), { instanceName: 'Arclight', subject: 'S' });
    expect(imported.html).toContain('#1f9d6b');
    const health = renderEventEmail(formatEvent(HEALTH_ISSUE), { instanceName: 'Arclight', subject: 'S' });
    expect(health.html).toContain('#d93f45');
    expect(health.text.length).toBeGreaterThan(10);
  });

  it('keeps a templated body whole', () => {
    const formatted = { ...formatEvent(GRAB), body: 'Custom: hello', templated: { body: true } };
    expect(proseOf(formatted)).toBe('Custom: hello');
    expect(renderEventEmail(formatted, { instanceName: 'A', subject: 'S' }).html).toContain('Custom: hello');
  });
});

describe('buildMimeMessage', () => {
  const date = new Date('2026-10-25T12:00:00Z');

  it('builds plain text when there is no HTML', () => {
    const raw = buildMimeMessage({ fromName: 'Arclight', from: 'a@example.com', to: ['b@example.com'], subject: 'Hi', text: 'one\ntwo', date });
    expect(raw).toContain('Content-Type: text/plain; charset=utf-8');
    expect(raw).not.toMatch(/[^\r]\n/);
  });

  it('builds multipart/alternative with HTML, and hides recipients when To is empty', () => {
    const raw = buildMimeMessage({ fromName: 'Arclight', from: 'a@example.com', to: [], cc: ['c@example.com'], subject: 'Hi', text: 't', html: '<p>h</p>', date });
    expect(raw).toContain('Content-Type: multipart/alternative; boundary="arclight-');
    expect(raw).toContain('To: undisclosed-recipients:;');
    expect(raw).toContain('Cc: c@example.com');
    expect(raw).toContain('Content-Type: text/plain; charset=utf-8');
    expect(raw).toContain('Content-Type: text/html; charset=utf-8');
    expect(raw).toContain(Buffer.from('<p>h</p>').toString('base64'));
  });
});
