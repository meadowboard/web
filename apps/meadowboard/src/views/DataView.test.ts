import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
const PROJECTS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
];

type Call = { path: string; method: string; body?: unknown };

/**
 * A fake server. Jobs finish on their first poll. `problems` makes an import fail with them;
 * `role` is the viewer's role.
 */
function fakeServer(options: { role?: string; problems?: unknown[] } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  let dryRun = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body =
        typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body ? 'file' : undefined;
      calls.push({ path, method, body });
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
      if (path === '/v1/exports')
        return json({ id: 'e1', status: 'running', created_at: '2026-12-05T08:00:00Z' }, 202);
      if (path === '/v1/exports/e1')
        return json({
          id: 'e1',
          status: 'ready',
          created_at: '2026-12-05T08:00:00Z',
          counts: { projects: 2, items: 14, comments: 1 },
          download_url: 'https://acme.test/v1/exports/e1/download?token=abc',
          expires_at: '2026-12-12T08:00:00Z',
        });
      if (path.startsWith('/v1/imports?')) {
        dryRun = path.includes('dry_run=true');
        return json(
          {
            id: 'i1',
            status: 'validating',
            dry_run: dryRun,
            created_at: '2026-12-05T08:00:00Z',
            counts: {},
            problems: [],
          },
          202,
        );
      }
      if (path === '/v1/imports/i1')
        return json({
          id: 'i1',
          status: options.problems ? 'failed' : 'done',
          dry_run: dryRun,
          created_at: '2026-12-05T08:00:00Z',
          counts: { projects: 1, items: 3 },
          problems: options.problems ?? [],
        });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  window.dispatchEvent(new Event('offline'));
}

async function open() {
  const mounted = await mountApp({
    path: '/export',
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
    records: PROJECTS,
  });
  await flush();
  await flush();
  return mounted;
}

/** Waits out a job's first poll (half a second). */
async function poll() {
  await new Promise((resolve) => setTimeout(resolve, 600));
  await flush();
}

async function chooseFile(wrapper: Awaited<ReturnType<typeof open>>['wrapper']) {
  const input = wrapper.get<HTMLInputElement>('input[type="file"]');
  const file = new File(['{"format":"meadowboard.export"}'], 'export.json', {
    type: 'application/json',
  });
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
  await input.trigger('change');
}

describe('DataView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exports chosen projects and offers the download', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Export and import');
    await wrapper.get('input[value="some"]').setValue(true);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toBe('Choose at least one project.');

    await wrapper.get('input[value="p2"]').setValue(true);
    await wrapper.findAll('main form')[0]!.findAll('input[type="checkbox"]').at(-1)!.setValue(true);
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(calls.find((c) => c.path === '/v1/exports')?.body).toEqual({
      projects: ['p2'],
      include_events: true,
    });
    await poll();
    const result = wrapper.get('.result');
    expect(result.text()).toContain('Ready: 2 projects, 14 items, and 1 comment.');
    expect(result.get('a').attributes('href')).toBe(
      'https://acme.test/v1/exports/e1/download?token=abc',
    );
    wrapper.unmount();
  });

  it('offers export and import only while online, and says why', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    goOffline();
    await flush();
    const [exportForm, importForm] = wrapper.findAll('main form');
    for (const form of [exportForm!, importForm!]) {
      const submit = form.get('button[type="submit"]');
      expect(submit.attributes('aria-disabled')).toBe('true');
      const reason = wrapper.get(`#${submit.attributes('aria-describedby')}`);
      expect(reason.text()).toBe("Available when you're online.");
    }
    await exportForm!.trigger('submit');
    await flush();
    expect(calls.some((c) => c.path === '/v1/exports')).toBe(false);
    wrapper.unmount();
  });

  it('checks a file first, then imports it', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const form = wrapper.findAll('main form')[1]!;
    await form.trigger('submit');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toBe('Choose an export file first.');

    await chooseFile(wrapper);
    expect(form.get('button[type="submit"]').text()).toBe('Check file');
    await form.trigger('submit');
    await flush();
    await poll();
    expect(calls.find((c) => c.path.startsWith('/v1/imports?'))).toMatchObject({
      path: '/v1/imports?dry_run=true&id_conflict=reject',
      body: 'file',
    });
    expect(wrapper.get('.result').text()).toContain(
      'The file is fine. Importing adds: 1 project and 3 items.',
    );

    expect(form.get('button[type="submit"]').text()).toBe('Import');
    await form.trigger('submit');
    await flush();
    await poll();
    expect(calls.filter((c) => c.path.startsWith('/v1/imports?')).at(-1)?.path).toBe(
      '/v1/imports?dry_run=false&id_conflict=reject',
    );
    expect(wrapper.get('.result').text()).toContain('Imported: 1 project and 3 items.');
    wrapper.unmount();
  });

  it('lists the problems that stop an import', async () => {
    fakeServer({
      problems: [{ reason_key: 'import.project_key_taken', pointer: '/projects/0/key' }],
    });
    const { wrapper } = await open();
    await chooseFile(wrapper);
    await wrapper.findAll('main form')[1]!.trigger('submit');
    await flush();
    await poll();
    const result = wrapper.get('.result');
    expect(result.text()).toContain('1 problem stops the import:');
    expect(result.text()).toContain('A project here already uses this key.');
    expect(result.get('code').text()).toBe('/projects/0/key');
    wrapper.unmount();
  });

  it('offers import to owners and admins only', async () => {
    fakeServer({ role: 'member' });
    const { wrapper } = await open();
    expect(wrapper.findAll('main h2').map((h) => h.text())).toEqual(['Export']);
    wrapper.unmount();
  });
});
