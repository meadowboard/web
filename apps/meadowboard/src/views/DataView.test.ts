import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
const PROJECTS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
];

type Call = { path: string; method: string; body?: unknown; raw?: unknown };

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
      calls.push({ path, method, body, raw: init?.body });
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

async function chooseFile(
  wrapper: Awaited<ReturnType<typeof open>>['wrapper'],
  file = new File(['{"format":"meadowboard.export"}'], 'export.json', {
    type: 'application/json',
  }),
) {
  const input = wrapper.get<HTMLInputElement>('input[type="file"]');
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
    expect(wrapper.get('[role="alert"]').text()).toBe('Choose a file first.');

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

    expect(form.get('button[type="submit"]').text()).toBe('Import file');
    await form.trigger('submit');
    await flush();
    await poll();
    expect(calls.filter((c) => c.path.startsWith('/v1/imports?')).at(-1)?.path).toBe(
      '/v1/imports?dry_run=false&id_conflict=reject',
    );
    expect(wrapper.get('.result').text()).toContain('Imported: 1 project and 3 items.');
    wrapper.unmount();
  });

  it('turns a Linear CSV export into a Meadowboard export, with keys that can change', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const csv = [
      'ID,Team,Title,Description,Status,Priority,Creator,Assignee,Labels,Created',
      'WEB-1,Website,Fix header,,Done,High,Jana,Petr,"bug, ui",2026-01-02T10:00:00.000Z',
      'MOB-3,Mobile,Offline mode,,Todo,No priority,Jana,,,2026-01-03T10:00:00.000Z',
    ].join('\n');
    await chooseFile(wrapper, new File([csv], 'issues.csv', { type: 'text/csv' }));
    await flush();
    await flush();
    const keys = wrapper.get('fieldset.keys');
    expect(keys.text()).toContain('2 issues in 2 teams.');
    // WEB is taken here, so the import waits for another key.
    const web = keys.get<HTMLInputElement>('input[id$="-key-WEB"]');
    expect(web.attributes('aria-invalid')).toBe('true');
    expect(wrapper.get(`#${web.attributes('aria-describedby')}`).text()).toBe(
      'A project here already has this key.',
    );
    const form = wrapper.findAll('main form')[1]!;
    await form.trigger('submit');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toBe('Fix the project keys first.');
    expect(calls.some((c) => c.path.startsWith('/v1/imports?'))).toBe(false);

    await web.setValue('site');
    expect(web.element.value).toBe('SITE');
    expect(web.attributes('aria-invalid')).toBeUndefined();
    await form.trigger('submit');
    await flush();
    await poll();
    const upload = calls.find((c) => c.path.startsWith('/v1/imports?'))!;
    expect(upload.path).toBe('/v1/imports?dry_run=true&id_conflict=reject');
    const document = JSON.parse(await (upload.raw as Blob).text());
    expect(document.format).toBe('meadowboard.export');
    expect(document.projects.map((p: { key: string }) => p.key)).toEqual(['SITE', 'MOB']);
    expect(document.items.map((i: { title: string }) => i.title)).toEqual([
      'Fix header',
      'Offline mode',
    ]);
    // Jana is a member here and keeps the work; Petr is only a name.
    expect(document.items[0].created_by_actor_id).toBe(ME);
    const petr = document.actors.find((a: { display_name: string }) => a.display_name === 'Petr');
    expect(petr.status).toBe('disabled');
    expect(document.items[0].assignee_actor_id).toBe(petr.id);
    wrapper.unmount();
  });

  it('turns a Jira CSV export into a Meadowboard export', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const csv = [
      'Summary,Issue key,Issue id,Status,Status Category,Project key,Project name,Reporter,Created,Parent,Comment',
      'Epic,APP-1,101,To Do,To Do,APP,Mobile app,Jana,02/Jan/26 10:00 AM,,',
      'Child,APP-2,102,Done,Done,APP,Mobile app,Jana,03/Jan/26 10:00 AM,101,03/Jan/26 11:00 AM;acc;Shipped',
    ].join('\n');
    await chooseFile(wrapper, new File([csv], 'jira.csv', { type: 'text/csv' }));
    await flush();
    await flush();
    const keys = wrapper.get('fieldset.keys');
    expect(keys.get('legend').text()).toBe('Issues from Jira');
    expect(keys.text()).toContain('2 issues in 1 project.');
    await wrapper.findAll('main form')[1]!.trigger('submit');
    await flush();
    await poll();
    const upload = calls.find((c) => c.path.startsWith('/v1/imports?'))!;
    const document = JSON.parse(await (upload.raw as Blob).text());
    expect(document.projects[0].key).toBe('APP');
    expect(document.items[1].parent_item_id).toBe(document.items[0].id);
    expect(document.comments).toMatchObject([
      { body_md: 'Shipped', item_id: document.items[1].id },
    ]);
    wrapper.unmount();
  });

  it('turns a Trello board into a Meadowboard export', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const board = {
      name: 'Launch',
      lists: [
        { id: 'l0', name: 'To do', pos: 0 },
        { id: 'l1', name: 'Next', pos: 1 },
        { id: 'l2', name: 'Done', pos: 2 },
      ],
      cards: [
        { id: '6956a800aaaaaaaaaaaaaaaa', idShort: 1, name: 'Pick a date', idList: 'l2' },
        { id: '6956a801aaaaaaaaaaaaaaaa', idShort: 2, name: 'Invite people', idList: 'l1' },
      ],
    };
    await chooseFile(
      wrapper,
      new File([JSON.stringify(board)], 'launch.json', { type: 'application/json' }),
    );
    await flush();
    await flush();
    const keys = wrapper.get('fieldset.keys');
    expect(keys.get('legend').text()).toBe('Cards from Trello');
    expect(keys.text()).toContain('2 cards on the board.');
    await wrapper.findAll('main form')[1]!.trigger('submit');
    await flush();
    await poll();
    const upload = calls.find((c) => c.path.startsWith('/v1/imports?'))!;
    const document = JSON.parse(await (upload.raw as Blob).text());
    expect(document.projects[0].key).toBe('LAUNCH');
    // Lists become statuses in board order; defaults fill the categories the board lacks.
    expect(
      document.statuses.map(
        (s: { name: string | null; name_key: string | null }) => s.name ?? s.name_key,
      ),
    ).toEqual([
      'status.backlog',
      'To do',
      'Next',
      'status.in_progress',
      'Done',
      'status.cancelled',
    ]);
    wrapper.unmount();
  });

  it('turns an Asana project into a Meadowboard export', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const project = { gid: 'p', name: 'Launch plan' };
    const exported = {
      data: [
        {
          gid: '1',
          name: 'Book the venue',
          created_at: '2026-01-02T10:00:00.000Z',
          completed: true,
          memberships: [{ project, section: { gid: 's1', name: 'Planning' } }],
          subtasks: [{ gid: '2', name: 'Compare prices', created_at: '2026-01-03T10:00:00.000Z' }],
        },
      ],
    };
    await chooseFile(
      wrapper,
      new File([JSON.stringify(exported)], 'export.json', { type: 'application/json' }),
    );
    await flush();
    await flush();
    const keys = wrapper.get('fieldset.keys');
    expect(keys.get('legend').text()).toBe('Tasks from Asana');
    expect(keys.text()).toContain('2 tasks in the project.');
    await wrapper.findAll('main form')[1]!.trigger('submit');
    await flush();
    await poll();
    const upload = calls.find((c) => c.path.startsWith('/v1/imports?'))!;
    const document = JSON.parse(await (upload.raw as Blob).text());
    expect(document.projects[0]).toMatchObject({ key: 'LAUNCHPLAN', name: 'Launch plan' });
    const done = document.statuses.find(
      (s: { name_key: string | null }) => s.name_key === 'status.done',
    );
    const [venue, prices] = document.items;
    expect(venue).toMatchObject({ number: 1, title: 'Book the venue', status_id: done.id });
    expect(prices).toMatchObject({ number: 2, parent_item_id: venue.id });
    wrapper.unmount();
  });

  it('sends a Meadowboard export as it is', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await chooseFile(wrapper);
    await flush();
    expect(wrapper.find('fieldset.keys').exists()).toBe(false);
    await wrapper.findAll('main form')[1]!.trigger('submit');
    await flush();
    const upload = calls.find((c) => c.path.startsWith('/v1/imports?'))!;
    expect(await (upload.raw as Blob).text()).toBe('{"format":"meadowboard.export"}');
    wrapper.unmount();
  });

  it('says when a CSV is not from Linear or Jira', async () => {
    fakeServer();
    const { wrapper } = await open();
    await chooseFile(wrapper, new File(['a,b\n1,2'], 'other.csv', { type: 'text/csv' }));
    await flush();
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toContain(
      "This CSV isn't an issue export from Linear or Jira.",
    );
    expect(wrapper.find('fieldset.keys').exists()).toBe(false);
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
