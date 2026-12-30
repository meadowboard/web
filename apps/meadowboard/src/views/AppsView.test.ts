import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
const FILES_URL = 'https://files.example.com/manifest.json';
const NOTES = {
  id: 'p1',
  manifest_id: 'org.example.notes',
  version: '1.0.0',
  granted_scopes: ['items:read'],
  installed_at: '2026-11-01T08:00:00Z',
  webhook: { url: 'https://notes.example.org/hook', enabled: false },
  manifest_url: 'https://notes.example.org/manifest.json',
  available_update: { version: '2.0.0', added_scopes: ['comments:write'] },
  manifest_problem: null,
};
const PREVIEW = {
  manifest: {
    id: 'com.example.files',
    version: '1.2.0',
    license: 'MIT',
    publisher: { name: 'Example GmbH', url: 'https://example.com' },
    scopes: ['items:read', 'attachments:write', 'confidential:read'],
    webhook: { url: 'https://files.example.com/hooks' },
    base_url: 'https://files.example.com',
    ui: { attachment_source: { allow_same_origin: true } },
  },
  installed_app_id: null,
};

type Call = { path: string; method: string; body?: unknown };

/** A fake server. `role` is the viewer's role; `problem` answers every write with it. */
function fakeServer(
  options: { role?: string; problem?: [number, string]; apps?: unknown[]; tools?: unknown[] } = {},
) {
  const calls: Call[] = [];
  let apps: unknown[] = options.apps ?? [NOTES];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      // A read the page repeats after changes; the tests look at the writes.
      if (path === '/v1/app-tools') return json({ tools: options.tools ?? [] });
      calls.push({ path, method, body });
      if (method === 'GET' && path === '/v1/apps') return json({ apps });
      if (path.startsWith('/v1/members'))
        return json({
          members: [
            {
              actor: { id: ME, kind: 'human', display_name: 'Jana' },
              role: options.role ?? 'admin',
              joined_at: '2026-10-01T08:00:00Z',
            },
          ],
          next_cursor: null,
        });
      if (options.problem) return json({ reason_key: options.problem[1] }, options.problem[0]);
      if (path === '/v1/apps/manifest-preview') return json(PREVIEW);
      if (method === 'POST' && path === '/v1/apps') {
        apps = [
          ...apps,
          { ...NOTES, id: 'p2', manifest_id: 'com.example.files', available_update: null },
        ];
        return json(
          {
            app_id: 'p2',
            webhook_secret: { secret: 'whsec_signing' },
            oauth_client: { client_id: 'c2', client_secret: 'mbcs_client' },
          },
          201,
        );
      }
      if (path === '/v1/apps/p1/update')
        return json({
          ...NOTES,
          version: body.granted_scopes ? '2.0.0' : '1.0.0',
          granted_scopes: body.granted_scopes ?? NOTES.granted_scopes,
          available_update: body.granted_scopes ? null : NOTES.available_update,
        });
      if (path === '/v1/apps/p1/webhook/enable') return new Response(null, { status: 204 });
      if (path === '/v1/apps/p1/webhook/secret')
        return json({
          secret: 'whsec_new',
          previous_secret_expires_at: body.previous_secret_ttl_seconds
            ? '2026-12-06T08:00:00Z'
            : null,
        });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open() {
  const mounted = await mountApp({
    path: '/apps',
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

const rows = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper.findAll('main ul.rows > li');
const button = (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], text: string) =>
  wrapper.findAll('button').find((b) => b.text() === text)!;

describe('AppsView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lists installed apps with their access, update and webhook state', async () => {
    fakeServer();
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Apps');
    expect(document.title).toBe('Apps · Meadowboard');
    const row = rows(wrapper)[0]!;
    expect(row.find('.row-title').text()).toBe('org.example.notes');
    expect(row.text()).toContain('May: See items');
    expect(row.text()).toContain('Deliveries to notes.example.org are paused');
    expect(row.text()).toContain('Version 2.0.0 is available. It also asks to: Write comments.');
    expect(row.findAll('button').map((b) => b.text())).toEqual([
      'Resume deliveries',
      'New signing secret',
      'Allow and update',
      'Change access',
      'Uninstall',
    ]);
    wrapper.unmount();
  });

  it('lists the tools each app gives agents, under that app', async () => {
    fakeServer({
      apps: [NOTES, { ...NOTES, id: 'p2', manifest_id: 'com.example.files' }],
      tools: [
        {
          name: 'notes__search',
          app_id: 'p1',
          tool: 'search',
          description: 'Searches notes',
          input_schema: {},
        },
        {
          name: 'notes__add',
          app_id: 'p1',
          tool: 'add',
          description: 'Adds a note',
          input_schema: {},
        },
      ],
    });
    const { wrapper } = await open();
    const [files, notes] = rows(wrapper);
    expect(notes!.text()).toContain('Gives agents 2 tools:');
    expect(notes!.findAll('.tools li').map((li) => li.text().replace(/\s+/g, ' '))).toEqual([
      'notes__search Searches notes',
      'notes__add Adds a note',
    ]);
    expect(files!.find('.tools').exists()).toBe(false);
    wrapper.unmount();
  });

  it('checks a manifest, then installs it with the chosen scopes and shows its secrets', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.text()).toContain("Enter the manifest's https:// address.");

    await wrapper.get('main input[type="url"]').setValue(FILES_URL);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/apps/manifest-preview',
      body: { manifest_url: FILES_URL },
    });
    expect(wrapper.get('main h3').text()).toBe('com.example.files');
    expect(wrapper.text()).toContain('By Example GmbH, version 1.2.0, MIT');
    expect(wrapper.text()).toContain('Receives workspace events at files.example.com.');
    expect(wrapper.text()).toContain(
      'Can keep people signed in to files.example.com inside Meadowboard.',
    );
    // Confidential access is never ticked for the admin.
    const boxes = wrapper.findAll<HTMLInputElement>('main .grant input[type="checkbox"]');
    expect(boxes.map((b) => [b.element.value, b.element.checked])).toEqual([
      ['items:read', true],
      ['attachments:write', true],
      ['confidential:read', false],
    ]);
    await boxes[1]!.setValue(false);
    await wrapper.get('main .grant').trigger('submit');
    await flush();
    await flush();
    expect(calls.find((c) => c.method === 'POST' && c.path === '/v1/apps')?.body).toEqual({
      manifest_url: FILES_URL,
      granted_scopes: ['items:read'],
    });
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Secrets for com.example.files');
    expect(dialog.text()).toContain('mbcs_client');
    expect(dialog.text()).toContain('whsec_signing');
    expect(rows(wrapper)).toHaveLength(2);
    expect(wrapper.find('main h3').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says why a manifest was refused', async () => {
    fakeServer({ problem: [422, 'app.manifest_invalid'] });
    const { wrapper } = await open();
    await wrapper.get('main input[type="url"]').setValue(FILES_URL);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toContain("That manifest isn't valid.");
    expect(wrapper.find('main h3').exists()).toBe(false);
    wrapper.unmount();
  });

  it('applies an update that asks for more, granting what it adds', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await button(wrapper, 'Allow and update').trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/apps/p1/update',
      body: { granted_scopes: ['items:read', 'comments:write'] },
    });
    expect(rows(wrapper)[0]!.text()).toContain('Version 2.0.0, installed');
    expect(rows(wrapper)[0]!.text()).not.toContain('is available');
    wrapper.unmount();
  });

  it('changes what an app may do, within what it asks for', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Change access for org.example.notes"]').trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/apps/manifest-preview',
      body: { manifest_url: NOTES.manifest_url },
    });
    const dialog = wrapper.get('dialog[open]');
    const boxes = dialog.findAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes.map((b) => [b.element.value, b.element.checked])).toEqual([
      ['items:read', true],
      ['attachments:write', false],
      ['confidential:read', false],
    ]);
    await boxes[0]!.setValue(false);
    await boxes[1]!.setValue(true);
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Save access')!
      .trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/apps/p1/update',
      body: { granted_scopes: ['attachments:write'] },
    });
    expect(rows(wrapper)[0]!.text()).toContain('May: Add and remove attachments');
    wrapper.unmount();
  });

  it('uninstalls after confirming', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Uninstall org.example.notes"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Uninstall org.example.notes?');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Uninstall app')!
      .trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({ path: '/v1/apps/p1', method: 'DELETE' });
    expect(wrapper.text()).toContain('No apps are installed yet.');
    wrapper.unmount();
  });

  it('resumes paused webhook deliveries', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper
      .get('button[aria-label="Resume deliveries to org.example.notes"]')
      .trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({ path: '/v1/apps/p1/webhook/enable', method: 'POST' });
    const row = rows(wrapper)[0]!;
    expect(row.text()).toContain('Sends workspace events to notes.example.org.');
    expect(row.find('button[aria-label^="Resume"]').exists()).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'New signing secret for org.example.notes',
    );
    wrapper.unmount();
  });

  it('creates a new signing secret, keeping the old one for a day unless asked', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const start = () =>
      wrapper.get('button[aria-label="New signing secret for org.example.notes"]').trigger('click');
    const confirm = () =>
      wrapper
        .get('dialog[open]')
        .findAll('button')
        .find((b) => b.text() === 'Create secret')!
        .trigger('click');

    await start();
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain(
      'Create a new signing secret for org.example.notes?',
    );
    await confirm();
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/apps/p1/webhook/secret',
      body: { previous_secret_ttl_seconds: 86400 },
    });
    let shown = wrapper.get('dialog[open]');
    expect(shown.text()).toContain('whsec_new');
    expect(shown.text()).toContain('The old secret keeps working until');
    await shown
      .findAll('button')
      .find((b) => b.text() === 'Done')!
      .trigger('click');
    await flush();
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'New signing secret for org.example.notes',
    );

    await start();
    await flush();
    await wrapper.get('dialog[open] input[type="checkbox"]').setValue(true);
    await confirm();
    await flush();
    expect(calls.at(-1)?.body).toEqual({ previous_secret_ttl_seconds: 0 });
    shown = wrapper.get('dialog[open]');
    expect(shown.text()).toContain('The old secret no longer works.');
    wrapper.unmount();
  });

  it('shows members the apps without the admin tools', async () => {
    fakeServer({ role: 'member' });
    const { wrapper } = await open();
    expect(wrapper.find('main form').exists()).toBe(false);
    expect(rows(wrapper)[0]!.find('button').exists()).toBe(false);
    wrapper.unmount();
  });

  it('is not offered without a server', async () => {
    const { wrapper } = await mountApp({ path: '/projects' });
    expect(wrapper.find('header nav a[href="/apps"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('names apps as they name themselves, with the manifest id beside', async () => {
    fakeServer({
      apps: [
        { ...NOTES, name: 'Notes' },
        {
          ...NOTES,
          id: 'p2',
          manifest_id: 'com.example.files',
          name: 'Archive',
          available_update: null,
        },
      ],
    });
    const { wrapper } = await open();
    expect(rows(wrapper).map((row) => row.get('.row-title').text())).toEqual(['Archive', 'Notes']);
    expect(rows(wrapper)[0]!.text()).toContain('com.example.files');
    expect(wrapper.find('[aria-label="Uninstall Notes"]').exists()).toBe(true);
    wrapper.unmount();
  });
});
