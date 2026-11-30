import { describe, expect, it } from 'vitest';
import { createAgent } from './index.js';
import { eventArtwork, eventKeyOf, pickImage } from './artwork.js';
import { formatEvent } from './format.js';
import { ResendAgent } from './agents/resend.js';
import { EmailAgent } from './agents/email.js';
import { sampleEvent, sampleEventForKey } from './samples.js';
import { applyMessageTemplate, templateContext } from './template.js';
import type { NotificationEvent } from './types.js';

const NOW = new Date('2026-03-01T12:00:00Z');

describe('event keys', () => {
  it('name the media kind of media events and the bare type otherwise', () => {
    expect(eventKeyOf(sampleEventForKey('import.movie', 'A', undefined, NOW))).toBe('import.movie');
    expect(eventKeyOf(sampleEvent('grab', 'A', undefined, NOW))).toMatch(/^grab\.(movie|episode)$/);
    expect(eventKeyOf(sampleEventForKey('grab.album', 'A', undefined, NOW))).toBe('grab.album');
    expect(eventKeyOf(sampleEventForKey('import.book', 'A', undefined, NOW))).toBe('import.book');
    expect(eventKeyOf(sampleEventForKey('mediaAdded.series', 'A', undefined, NOW))).toBe('mediaAdded.series');
    expect(eventKeyOf(sampleEventForKey('mediaAdded.artist', 'A', undefined, NOW))).toBe('mediaAdded.artist');
    expect(eventKeyOf(sampleEventForKey('mediaDeleted.author', 'A', undefined, NOW))).toBe('mediaDeleted.author');
    expect(eventKeyOf(sampleEvent('requestCreated', 'A', undefined, NOW))).toBe('requestCreated');
    expect(eventKeyOf(sampleEvent('healthIssue', 'A', undefined, NOW))).toBe('healthIssue');
  });
});

describe('artwork', () => {
  const album = sampleEventForKey('import.album', 'A', undefined, NOW);

  it('uses the album cover as the poster of music events and exposes every slot as a variable', () => {
    const art = eventArtwork(album);
    expect(art.albumCover).toMatch(/^https:\/\/images\.example\.com\//);
    expect(art.poster).toBe(art.albumCover);
    expect(art.artistImage).toBeTruthy();
    const formatted = formatEvent(album);
    expect(formatted.posterUrl).toBe(art.albumCover);
    const ctx = templateContext(album, formatted);
    expect(ctx['albumCoverUrl']).toBe(art.albumCover);
    expect(ctx['artistImageUrl']).toBe(art.artistImage);
    expect(ctx['imageUrl']).toBe(art.albumCover);
  });

  it('a message template picks its image slot (none drops it)', () => {
    const formatted = formatEvent(album);
    expect(applyMessageTemplate(album, formatted, { image: 'artistImage' }).posterUrl).toBe(eventArtwork(album).artistImage);
    expect(applyMessageTemplate(album, formatted, { image: 'none' }).posterUrl).toBeUndefined();
    expect(pickImage(album, 'auto')).toBe(eventArtwork(album).albumCover);
    const book = sampleEventForKey('import.book', 'A', undefined, NOW);
    expect(pickImage(book, 'bookCover')).toMatch(/book-cover/);
  });

  it('agents built with a resolved template use it instead of their own templates', async () => {
    const sent: string[] = [];
    const agent = createAgent(
      'discord',
      { webhookUrl: 'https://discord.example.com/api/webhooks/1/x' },
      {
        templates: { default: { title: 'legacy' } },
        template: { message: { title: 'Resolved {{mediaTitle}}' } },
        fetch: async (_url, init) => {
          sent.push(String(init?.headers ? JSON.stringify(init.headers) : '') + String(init?.body ?? ''));
          return new Response('{}', { status: 200 });
        },
      },
    );
    await agent.send(sampleEventForKey('import.movie', 'A', undefined, NOW));
    expect(sent.join('')).toContain('Resolved');
    expect(sent.join('')).not.toContain('legacy');
  });
});

describe('email templates', () => {
  const event: NotificationEvent = sampleEventForKey('import.movie', 'Arclight', 'https://arclight.example.com', NOW);
  const template = {
    email: {
      subject: 'New: {{mediaTitle}}',
      headline: 'Ready to watch: {{mediaTitle}}',
      body: 'Pop the popcorn.',
      buttonLabel: 'Play it',
      showDetails: false,
    },
  };

  it('Resend renders the headline, body and button into the HTML and uses the subject', () => {
    const agent = new ResendAgent({ apiKey: 're_x', from: 'a@example.com', to: ['b@example.com'], cc: [], bcc: [], subjectPrefix: '[Arclight]', templates: {}, templateSubject: false }, { template });
    const email = agent.buildEmail(event);
    const title = 'media' in event ? event.media.title : '';
    expect(email.subject).toBe(`[Arclight] New: ${title}`);
    expect(email.html).toContain(`Ready to watch: ${title}`);
    expect(email.html).toContain('Pop the popcorn.');
    expect(email.html).toContain('Play it');
  });

  it('the email template picks a Resend template over the service map', () => {
    const agent = new ResendAgent(
      { apiKey: 're_x', from: 'a@example.com', to: ['b@example.com'], cc: [], bcc: [], subjectPrefix: '', templates: { default: 'service-tpl' }, templateSubject: false },
      { template: { email: { resendTemplate: 'designed-tpl', headline: 'H' } } },
    );
    const email = agent.buildEmail(event);
    expect(email.template?.id).toBe('designed-tpl');
    expect(email.template?.variables['TITLE']).toBe('H');
  });

  it('SMTP email uses the template subject', () => {
    const agent = new EmailAgent(
      { host: 'smtp.example.com', port: 587, security: 'starttls', from: 'a@example.com', to: ['b@example.com'], cc: [], bcc: [], subjectPrefix: '', format: 'html' } as never,
      { template },
    );
    expect(agent.buildMessage(event).subject).toMatch(/^New: /);
  });
});
