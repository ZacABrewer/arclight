import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { ToastProvider } from '../../../components/toast.js';
import { createToastStore } from '../../../lib/toast.js';
import { createQueryClient } from '../../../query-client.js';
import { NotificationsPage, deliveryErrors, eventFlagTag, notificationTestOutcome, tabOf } from './notifications-page.js';
import { ruleTestOutcome } from './rules-tab.js';
import { notificationFormFields } from '../../../api/notifications.js';
import { SchemaForm } from '../../../components/forms/schema-form.js';
import { insertAt, setTemplate } from '../../../features/notifications/template-editor.js';
import { cleanEntry, countEvents, isEventOn, sampleKindOf, setEntry, setEvents } from '../../../features/notifications/catalog.js';
import { defaultsFor, groupVariables } from '../../../features/notifications/template-designer.js';
import { deliveryStatusSummary } from '../../../features/notifications/labels.js';

type Call = { url: string; method: string; body: unknown };
let calls: Call[];

const services = [{ id: 1, name: 'Discord', implementation: 'discord', enabled: true, tags: [], settings: { webhookUrl: 'https://discord.test/hook', mentions: ['@here'] }, rateLimitPerMinute: 0, maxAttempts: 3 }];

const schemas = [
  {
    implementation: 'discord',
    implementationName: 'Discord',
    description: 'Post to a Discord channel',
    // The server's shape: names are keys of `settings`, list types have no widget of their own.
    fields: [
      { name: 'webhookUrl', label: 'Webhook URL', type: 'url', required: true, secret: true },
      { name: 'mentions', label: 'Mentions', type: 'textList', required: false, secret: false },
    ],
    template: { name: '', implementation: 'discord', enabled: true, tags: [], settings: {}, rateLimitPerMinute: 0, maxAttempts: 3 },
  },
];

const baseRule = {
  id: 1,
  name: 'Downloads',
  enabled: true,
  // A migrated rule: the bare type covers every kind.
  events: ['import'],
  serviceIds: [] as number[],
  filters: { mediaTypes: [], qualities: [], users: [] },
  tags: [],
  includeHealthWarnings: false,
  respectQuietHours: true,
  quietHours: null,
  templates: {},
  status: { consecutiveFailures: 0 },
  addedAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};
let rules: Array<typeof baseRule>;
let library: Record<string, unknown>;

const catalog = {
  events: [],
  groups: ['Movies', 'TV', 'Music', 'Audiobooks', 'Requests & issues', 'Downloads', 'System', 'Podcasts'],
  variables: [
    { name: 'mediaTitle', description: 'Title of the movie or show', group: 'Media' },
    { name: 'posterUrl', description: 'Poster image', group: 'Artwork' },
  ],
  imageSlots: [],
  defaults: {
    default: { message: { title: 'Arclight', body: 'Something happened' }, email: { subject: 'Arclight', headline: 'Arclight', body: '' } },
    'import.movie': { message: { title: 'Movie downloaded: Dune', body: 'WEBDL-1080p' }, email: { subject: 'Downloaded Dune', headline: 'Dune', body: 'Ready to watch' } },
  },
};

const deliveries = [
  { id: 11, eventType: 'grab', title: 'Grabbed Severance S02E01', state: 'sent', attempts: 1, test: false, at: '2026-10-30T10:00:00.000Z' },
  { id: 10, eventType: 'import', title: 'Imported Dune', state: 'failed', attempts: 3, error: '401 Unauthorized', code: 'unauthorized', test: false, at: '2026-10-30T09:00:00.000Z' },
  { id: 9, eventType: 'test', title: 'Test message', state: 'held', attempts: 0, test: true, at: '2026-10-30T08:00:00.000Z' },
];

const users = [{ id: 2, username: 'alex', displayName: 'Alex', role: 'user', permissions: 0, createdAt: '2026-01-01T00:00:00.000Z', settings: {} }];

const alertSettings = {
  quietHours: { enabled: true, start: '22:00', end: '07:00', days: [0, 1, 2, 3, 4, 5, 6] },
  dailySummary: { enabled: true, time: '08:00' },
  heldAlerts: 3,
  quietNow: true,
};

beforeEach(() => {
  calls = [];
  rules = [structuredClone(baseRule)];
  library = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call: Call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const key = `${call.method} ${url}`;
      let body: unknown;
      if (key === 'GET /api/v1/notification') body = services;
      else if (key === 'GET /api/v1/notification/schema') body = schemas;
      else if (key === 'GET /api/v1/tag') body = [];
      else if (key === 'POST /api/v1/notification/test') body = { ok: true };
      else if (key === 'PUT /api/v1/notification/1') body = { id: 1, ...(call.body as object) };
      else if (key === 'GET /api/v1/notification/1/deliveries') body = deliveries;
      else if (key === 'GET /api/v1/notification/rule') body = rules;
      else if (key === 'PUT /api/v1/notification/rule/1') body = { ...baseRule, ...(call.body as object) };
      else if (key === 'POST /api/v1/notification/rule') body = { ...baseRule, id: 2, ...(call.body as object) };
      else if (key === 'POST /api/v1/notification/rule/1/test') body = [{ ok: true, serviceId: 1, name: 'Discord' }];
      else if (key === 'GET /api/v1/notification/rule/1/deliveries') body = deliveries;
      else if (key === 'GET /api/v1/notification/catalog') body = catalog;
      else if (key === 'GET /api/v1/notification/template-library') body = library;
      else if (url.startsWith('/api/v1/notification/template-library/') && (call.method === 'PUT' || call.method === 'DELETE')) {
        return new Response(null, { status: 204 });
      } else if (url.startsWith('/api/v1/notification/sample-items')) body = [{ id: 7, title: 'Dune', year: 2021 }];
      else if (key === 'GET /api/v1/settings/alerts') body = alertSettings;
      else if (key === 'PUT /api/v1/settings/alerts') body = { ...(call.body as object), heldAlerts: 3, quietNow: true };
      else if (key === 'GET /api/v1/user') body = users;
      else if (key === 'GET /api/v1/notification/recipient-options') body = [{ id: 2, username: 'alex', email: 'alex@example.com' }];
      else if (key === 'POST /api/v1/notification/preview') {
        const req = call.body as { channel?: string; template?: { title?: string; body?: string; subject?: string } };
        const title = (req.template?.title ?? 'Movie downloaded: Dune').replace('{{mediaTitle}}', 'Severance');
        body = {
          subject: req.template?.subject ?? 'Downloaded Dune',
          title,
          body: req.template?.body ?? 'WEBDL-1080p',
          imageUrl: 'https://img.example.com/poster.jpg',
          ...(req.channel === 'email' ? { html: `<html><body><h1>${title}</h1></body></html>` } : {}),
          values: { mediaTitle: 'Severance' },
        };
      }
      if (body === undefined) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function renderPage(path = '/settings/notifications') {
  const toasts = createToastStore();
  const queryClient = createQueryClient(toasts);
  const root = createRootRoute();
  const route = createRoute({ getParentRoute: () => root, path: '/settings/notifications', component: NotificationsPage });
  const router = createRouter({ routeTree: root.addChildren([route]), history: createMemoryHistory({ initialEntries: [path] }) });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider store={toasts}>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}

const lastCall = (method: string, url: string) => [...calls].reverse().find((c) => c.method === method && c.url === url);

describe('Settings -> Notifications tabs', () => {
  it('shows Notifications, Services and Templates tabs, keeping the tab in the URL', async () => {
    const router = renderPage();
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.slice(0, 3).map((t) => t.textContent)).toEqual(['Notifications', 'Services', 'Templates']);
    const grid = await screen.findByRole('list', { name: 'Notifications' });
    expect(await within(grid).findByRole('button', { name: 'Downloads' })).toBeTruthy();
    // Alert settings and the mobile app stay on the Notifications tab.
    expect(await screen.findByText('Quiet hours are in effect now · 3 alerts held')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Services' }));
    const services = await screen.findByRole('list', { name: 'Services' });
    expect(await within(services).findByRole('button', { name: 'Discord' })).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: 'services' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    expect(await screen.findByRole('navigation', { name: 'Events' })).toBeTruthy();
  });

  it('opens the tab the URL names', async () => {
    renderPage('/settings/notifications?tab=templates');
    expect(await screen.findByRole('navigation', { name: 'Events' })).toBeTruthy();
    expect(tabOf('nope')).toBe('rules');
  });
});

describe('notification (rule) editor', () => {
  it('shows a rule card with its services and tests it', async () => {
    rules[0]!.serviceIds = [1];
    renderPage();
    const grid = await screen.findByRole('list', { name: 'Notifications' });
    const card = (await within(grid).findByRole('button', { name: 'Downloads' })).closest('.al-item-card') as HTMLElement;
    expect(await within(card).findByText('Via Discord')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Test' }));
    expect(await within(card).findByText('Test passed')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/notification/rule/1/test')).toBe(true);
  });

  it('saves picked events and services', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Downloads' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Downloads' });
    // `import` covers every kind.
    const movie = within(dialog).getByRole('checkbox', { name: 'Movie downloaded' }) as HTMLInputElement;
    expect(movie.checked).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Episode downloaded' }));
    expect((within(dialog).getByRole('checkbox', { name: 'Episode downloaded' }) as HTMLInputElement).checked).toBe(false);
    // Whole-group toggle.
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'All Requests & issues events' }));
    const chip = await within(dialog).findByRole('button', { name: 'Discord' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastCall('PUT', '/api/v1/notification/rule/1')).toBeTruthy());
    const body = lastCall('PUT', '/api/v1/notification/rule/1')!.body as { events: string[]; serviceIds: number[]; name: string };
    expect(body.name).toBe('Downloads');
    expect(body.serviceIds).toEqual([1]);
    expect(body.events).toEqual(expect.arrayContaining(['import.movie', 'import.album', 'import.book', 'requestCreated', 'issueUpdated']));
    expect(body.events).not.toContain('import');
    expect(body.events).not.toContain('import.episode');
  });

  it('shows Recipients for email services and saves picked users and addresses', async () => {
    services.push({ id: 5, name: 'Mail', implementation: 'email', enabled: true, tags: [], settings: { host: 'smtp.example.com', from: 'alerts@example.com', to: [] } as never, rateLimitPerMinute: 0, maxAttempts: 3 });
    try {
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Edit Downloads' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit Downloads' });
      expect(within(dialog).queryByRole('group', { name: 'Recipients' })).toBeNull();
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Mail' }));
      const section = await within(dialog).findByRole('group', { name: 'Recipients' });
      // The service has no To list of its own: nobody would get it.
      expect(within(section).getByText(/would not reach anyone/)).toBeTruthy();
      fireEvent.click(await within(section).findByRole('button', { name: 'Users: No users' }));
      fireEvent.click(within(section).getByRole('checkbox', { name: 'alex · alex@example.com' }));
      const input = within(section).getByRole('textbox', { name: 'Other email addresses' });
      fireEvent.change(input, { target: { value: 'family@example.com' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(within(section).queryByText(/would not reach anyone/)).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(lastCall('PUT', '/api/v1/notification/rule/1')).toBeTruthy());
      const body = lastCall('PUT', '/api/v1/notification/rule/1')!.body as { serviceIds: number[]; recipients: unknown };
      expect(body.serviceIds).toEqual([5]);
      expect(body.recipients).toEqual({ userIds: [2], emails: ['family@example.com'] });
    } finally {
      services.splice(1);
    }
  });

  it('requires a name and offers to add a service', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add notification' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Add notification' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Give the notification a name.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/notification/rule')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add service' }));
    const chooser = await screen.findByRole('dialog', { name: 'Add service' });
    expect(await within(chooser).findByRole('button', { name: /Discord/ })).toBeTruthy();
  });

  it('saves media kind, quality and user filters and own quiet hours', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Downloads' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Downloads' });
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Filters' }));
    fireEvent.click(within(within(dialog).getByRole('group', { name: 'Media kinds' })).getByRole('checkbox', { name: 'Movies' }));
    const people = await within(dialog).findByRole('group', { name: 'Users' });
    fireEvent.click(await within(people).findByRole('button', { name: 'Alex' }));
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Delivery' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Own quiet hours' }));
    fireEvent.change(within(dialog).getByLabelText('Start'), { target: { value: '21:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastCall('PUT', '/api/v1/notification/rule/1')).toBeTruthy());
    expect(lastCall('PUT', '/api/v1/notification/rule/1')!.body).toMatchObject({
      filters: { mediaTypes: ['movie'], users: [2] },
      quietHours: { enabled: true, start: '21:00', end: '07:00' },
      respectQuietHours: true,
    });
  });

  it('shows the rule delivery log', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Downloads' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Downloads' });
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Delivery log' }));
    expect(await within(dialog).findByText('Grabbed Severance S02E01')).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/v1/notification/rule/1/deliveries')).toBe(true);
  });
});

describe('services', () => {
  it('draws a service card with its type and a working Test', async () => {
    renderPage('/settings/notifications?tab=services');
    const grid = await screen.findByRole('list', { name: 'Services' });
    const card = (await within(grid).findByRole('button', { name: 'Discord' })).closest('.al-item-card') as HTMLElement;
    expect(await within(card).findByText(/Message template/)).toBeTruthy();
    expect(within(card).getByText('Not used by any notification')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Test' }));
    expect(await within(card).findByText('Test passed')).toBeTruthy();
    expect(calls.find((c) => c.url === '/api/v1/notification/test')!.body).toMatchObject({ id: 1, name: 'Discord' });
  });

  it('edits connection settings without triggers or templates, lists as arrays', async () => {
    renderPage('/settings/notifications?tab=services');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Discord' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Discord' });
    expect(within(dialog).queryByRole('tab', { name: 'Templates' })).toBeNull();
    expect(within(dialog).queryByRole('tab', { name: 'Filters' })).toBeNull();
    expect(within(dialog).queryByRole('checkbox', { name: 'On grab' })).toBeNull();
    const mentions = within(dialog).getByLabelText(/Mentions/) as HTMLTextAreaElement;
    expect(mentions.value).toBe('@here');
    fireEvent.change(mentions, { target: { value: '@here\n@everyone' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = calls.find((c) => c.method === 'PUT')!.body as Record<string, unknown>;
    expect(body.settings).toEqual({ webhookUrl: 'https://discord.test/hook', mentions: ['@here', '@everyone'] });
  });

  it('saves rate limit and attempts, blocking out-of-range numbers', async () => {
    renderPage('/settings/notifications?tab=services');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Discord' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Discord' });
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Delivery' }));
    fireEvent.change(within(dialog).getByLabelText('Messages per minute'), { target: { value: '10' } });
    const attempts = within(dialog).getByLabelText('Attempts per message');
    fireEvent.change(attempts, { target: { value: '9' } });
    expect(within(dialog).getByText('Use a whole number from 1 to 6.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(attempts, { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ rateLimitPerMinute: 10, maxAttempts: 5 });
  });

  it('shows the delivery log and names the service in the delete confirm', async () => {
    renderPage('/settings/notifications?tab=services');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Discord' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Discord' });
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Delivery log' }));
    expect(await within(dialog).findByText('unauthorized: 401 Unauthorized')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Discord?' });
    expect(within(confirm).getByRole('button', { name: 'Delete service' })).toBeTruthy();
  });
});

describe('template library', () => {
  it('inserts a variable at the caret, previews it and saves the event template', async () => {
    renderPage('/settings/notifications?tab=templates');
    const list = await screen.findByRole('navigation', { name: 'Events' });
    fireEvent.click(within(list).getByRole('button', { name: /^Movie downloaded/ }));
    expect(await screen.findByRole('heading', { name: 'Movie downloaded' })).toBeTruthy();
    expect(screen.getByText('Using default')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Message' }));
    const title = screen.getByLabelText(/^Title/) as HTMLInputElement;
    // The built-in text shows while the field is empty.
    expect(title.placeholder).toBe('Movie downloaded: Dune');
    fireEvent.change(title, { target: { value: 'Got ' } });
    title.focus();
    title.setSelectionRange(4, 4);
    fireEvent.click(screen.getByRole('button', { name: '{{mediaTitle}}' }));
    expect(title.value).toBe('Got {{mediaTitle}}');
    expect(screen.getByRole('list', { name: 'Artwork variables' })).toBeTruthy();
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(await within(preview).findByText('Got Severance')).toBeTruthy();
    expect(preview.querySelector('img.al-tpl-chat__image')?.getAttribute('src')).toBe('https://img.example.com/poster.jpg');
    const req = [...calls].reverse().find((c) => c.url === '/api/v1/notification/preview')!.body as Record<string, unknown>;
    expect(req).toMatchObject({ eventKey: 'import.movie', channel: 'message', template: { title: 'Got {{mediaTitle}}' } });
    // A sample item from the library.
    const sample = (await screen.findByRole('combobox', { name: 'Preview with' })) as HTMLSelectElement;
    await waitFor(() => expect([...sample.options].map((o) => o.textContent)).toContain('Dune (2021)'));
    fireEvent.change(sample, { target: { value: '7' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/notification/preview' && (c.body as { sampleId?: number }).sampleId === 7)).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastCall('PUT', '/api/v1/notification/template-library/import.movie')).toBeTruthy());
    expect(lastCall('PUT', '/api/v1/notification/template-library/import.movie')!.body).toEqual({ message: { title: 'Got {{mediaTitle}}' } });
  });

  it('previews email in a sandboxed frame and resets a customised event', async () => {
    library = { 'import.movie': { email: { subject: 'New: {{mediaTitle}}', banner: 'backdrop' } } };
    renderPage('/settings/notifications?tab=templates');
    const list = await screen.findByRole('navigation', { name: 'Events' });
    const item = await within(list).findByRole('button', { name: /^Movie downloaded/ });
    expect(item.textContent).toContain('Custom');
    fireEvent.click(item);
    const subject = (await screen.findByLabelText(/^Subject/)) as HTMLInputElement;
    await waitFor(() => expect(subject.value).toBe('New: {{mediaTitle}}'));
    expect((screen.getByLabelText(/^Banner/) as HTMLSelectElement).value).toBe('backdrop');
    expect(screen.queryByText('Using default')).toBeNull();
    const frame = (await screen.findByTitle('Email preview')) as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin'); // no allow-scripts: email scripts never run
    expect(frame.getAttribute('srcdoc')).toContain('<h1>');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    await waitFor(() => expect(lastCall('DELETE', '/api/v1/notification/template-library/import.movie')).toBeTruthy());
    expect(await screen.findByText('Using default')).toBeTruthy();
  });
});

describe('notification editor helpers', () => {
  it('labels legacy event flags in sentence case', () => {
    expect(eventFlagTag('onGrab')).toBe('On grab');
    expect(eventFlagTag('onHealthIssue')).toBe('On health issue');
  });

  it('switches events on and off, spelling out bare types', () => {
    expect(isEventOn(['import'], 'import.movie')).toBe(true);
    expect(isEventOn(['import.movie'], 'import.album')).toBe(false);
    expect(setEvents(['import'], ['import.episode'], false)).toEqual(['import.movie', 'import.album', 'import.book']);
    expect(setEvents([], ['requestCreated', 'healthIssue'], true)).toEqual(['requestCreated', 'healthIssue']);
    expect(setEvents(['import'], ['import.movie'], true)).toEqual(['import']);
    expect(countEvents(['import'])).toBe(4);
    expect(sampleKindOf('mediaAdded.series')).toBe('series');
    expect(sampleKindOf('healthIssue')).toBeNull();
  });

  it('keeps template entries tidy', () => {
    expect(cleanEntry({ message: { title: '', body: '' }, email: { subject: 'Hi', showDetails: undefined } })).toEqual({ email: { subject: 'Hi' } });
    expect(cleanEntry({ message: {} })).toBeNull();
    expect(setEntry({ grab: { message: { title: 'x' } } }, 'grab', { message: { title: '' } })).toEqual({});
    expect(setTemplate({}, 'default', { title: 'Hi', body: '' })).toEqual({ default: { title: 'Hi' } });
    expect(insertAt('Hello world', '{{x}}', 6, 11)).toEqual({ text: 'Hello {{x}}', caret: 11 });
    expect(defaultsFor(catalog, 'import.album')?.message.title).toBe('Arclight');
    expect(groupVariables(catalog.variables as never).map((g) => g.group)).toEqual(['Media', 'Artwork']);
  });

  it('summarises test results', () => {
    expect(notificationTestOutcome({ ok: false, message: 'Webhook rejected', code: 'unauthorized' })).toEqual({ ok: false, warnings: [], errors: ['Webhook rejected (unauthorized)'] });
    expect(ruleTestOutcome([{ ok: true, serviceId: 1, name: 'Discord' }]).ok).toBe(true);
    expect(ruleTestOutcome([{ ok: false, serviceId: 2, name: 'Mail', message: 'Auth failed' }]).errors).toEqual(['Mail: Auth failed']);
    expect(ruleTestOutcome([]).ok).toBe(false);
  });

  it('validates the delivery numbers', () => {
    expect(deliveryErrors({ rateLimitPerMinute: 0, maxAttempts: 3, quietHours: null })).toEqual({});
    expect(Object.keys(deliveryErrors({ rateLimitPerMinute: 601, maxAttempts: 0, quietHours: null })).sort()).toEqual(['maxAttempts', 'rateLimitPerMinute']);
    expect(deliveryStatusSummary({ consecutiveFailures: 1 })).toBe('1 consecutive failure');
  });

  it('renders textarea fields and notes masked secret list entries', () => {
    const fields = notificationFormFields([
      { name: 'body', label: 'Body template', type: 'textarea', required: false, secret: false },
      { name: 'urls', label: 'Apprise URLs', type: 'textList', required: true, secret: true },
    ]);
    render(<SchemaForm fields={fields} values={{ settings: { body: 'Hello', urls: '********\n********' } }} onChange={() => {}} />);
    expect(screen.getByLabelText(/Body template/).tagName).toBe('TEXTAREA');
    expect(screen.getByText(/Saved entries show as \*{8}/)).toBeTruthy();
  });
});

describe('alert settings', () => {
  it('shows quiet-hours status and saves quiet hours and the daily summary', async () => {
    renderPage();
    const section = (await screen.findByText('Quiet hours are in effect now · 3 alerts held')).closest('section') as HTMLElement;
    expect(section.getAttribute('aria-label')).toBe('Quiet hours and daily summary');
    fireEvent.change(within(section).getByLabelText('Start'), { target: { value: '23:30' } });
    fireEvent.click(within(within(section).getByRole('group', { name: 'Days' })).getByRole('checkbox', { name: 'Sat' }));
    fireEvent.click(within(section).getByRole('switch', { name: 'Daily summary' }));
    fireEvent.click(within(section).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastCall('PUT', '/api/v1/settings/alerts')).toBeTruthy());
    expect(lastCall('PUT', '/api/v1/settings/alerts')!.body).toEqual({
      quietHours: { enabled: true, start: '23:30', end: '07:00', days: [0, 1, 2, 3, 4, 5] },
      dailySummary: { enabled: false, time: '08:00' },
      personalDestinations: true,
    });
  });

  it('blocks saving an invalid time', async () => {
    renderPage();
    const time = (await screen.findByLabelText('Summary time')) as HTMLInputElement;
    const section = time.closest('section') as HTMLElement;
    fireEvent.change(time, { target: { value: '' } });
    expect(within(section).getByText('Use HH:MM (24-hour)')).toBeTruthy();
    expect((within(section).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches personal destinations off for every user', async () => {
    renderPage();
    const toggle = (await screen.findByRole('switch', { name: 'Personal destinations' })) as HTMLInputElement;
    const section = toggle.closest('section') as HTMLElement;
    fireEvent.click(toggle);
    fireEvent.click(within(section).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastCall('PUT', '/api/v1/settings/alerts')).toBeTruthy());
    expect(lastCall('PUT', '/api/v1/settings/alerts')!.body).toMatchObject({ personalDestinations: false });
  });
});
