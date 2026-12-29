import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const actor = (id: string, display_name: string) => ({
  kind: 'actor',
  record: { id, kind: 'human', display_name },
});
const RECORDS = [project(), actor('me', 'Ana'), actor('a2', 'Ben')];

const update = (id: string, author: string, health: string, body: string, at: string) => ({
  id,
  project_id: 'p1',
  author_actor_id: author,
  on_behalf_of_actor_id: null,
  health,
  body_md: body,
  created_at: at,
});

type Call = {
  path: string;
  method: string;
  body?: { name: string; args: Record<string, unknown> };
};

function fakeServer(
  options: {
    pages?: Record<string, { updates: unknown[]; next_cursor: string | null }>;
    role?: string;
    reject?: string;
    offline?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  const pages = options.pages ?? { first: { updates: [], next_cursor: null } };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (options.offline) throw new TypeError('offline');
      const url = new URL(path, 'https://acme.test');
      if (url.pathname === '/v1/projects/p1/updates')
        return json(pages[url.searchParams.get('cursor') ?? 'first']);
      if (url.pathname === '/v1/me')
        return json({ actor_id: 'me', role: options.role ?? 'member' });
      if (url.pathname === '/v1/mutations')
        return options.reject
          ? json({ reason_key: options.reject }, 422)
          : json({ status: 'applied', seq: 3 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

const account = {
  account: { host: 'acme.test', actorId: 'me' },
  signOut: async () => 'signed-out',
};

async function open(options: { signedIn?: boolean; records?: unknown[] } = {}) {
  const mounted = await mountApp({
    path: '/projects/WEB/updates',
    records: (options.records ?? RECORDS) as never[],
    actorId: 'me',
    ...(options.signedIn === false ? {} : { account: account as never }),
  });
  await flush();
  await flush();
  return mounted;
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
const mutations = (calls: Call[]) =>
  calls.filter((c) => c.path === '/v1/mutations').map((c) => c.body!);

describe('ProjectUpdatesView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetMeForTests();
  });

  it('lists the updates newest first, with health, author and the current one marked', async () => {
    fakeServer({
      pages: {
        first: {
          updates: [
            update('u2', 'a2', 'at_risk', 'Design is **late**.', '2026-12-10T10:00:00Z'),
            update('u1', 'me', 'on_track', 'Kick-off went well.', '2026-12-01T10:00:00Z'),
          ],
          next_cursor: null,
        },
      },
    });
    const { wrapper } = await open();
    expect(wrapper.get('h1').text()).toBe('Updates');
    const articles = wrapper.findAll('article');
    expect(articles.map((a) => a.get('h3').text())).toEqual(['At risk by Ben', 'On track by Ana']);
    expect(articles[0]!.get('.body strong').text()).toBe('late');
    expect(articles[0]!.find('.current').text()).toBe('Current');
    expect(articles[1]!.find('.current').exists()).toBe(false);
    expect(articles[0]!.get('time').attributes('datetime')).toBe('2026-12-10T10:00:00Z');
    // Only your own update can be deleted.
    expect(articles[0]!.find('.delete').exists()).toBe(false);
    expect(articles[1]!.get('.delete').attributes('aria-label')).toMatch(
      /^Delete the update by Ana from /,
    );
    expect(wrapper.find('[data-updates-more]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says there are none yet', async () => {
    fakeServer();
    const { wrapper } = await open();
    expect(wrapper.text()).toContain('No updates yet');
    wrapper.unmount();
  });

  it('posts an update with its health and shows it', async () => {
    const posted = update('u9', 'me', 'at_risk', 'Waiting on legal.', '2026-12-20T10:00:00Z');
    const pages = { first: { updates: [] as unknown[], next_cursor: null } };
    const calls = fakeServer({ pages });
    const { wrapper } = await open();
    await wrapper.get('input[type="radio"][value="at_risk"]').setValue(true);
    await wrapper.get('[data-update-body]').setValue('  Waiting on legal.  ');
    pages.first = { updates: [posted], next_cursor: null };
    await wrapper.get('form.compose').trigger('submit');
    await flush();
    await flush();
    expect(mutations(calls)).toMatchObject([
      {
        name: 'postProjectUpdate',
        args: { project_id: 'p1', health: 'at_risk', body_md: 'Waiting on legal.' },
      },
    ]);
    expect(mutations(calls)[0]!.args.update_id).toMatch(/^[0-9a-f-]{36}$/);
    await vi.waitFor(() => expect(wrapper.findAll('article')).toHaveLength(1));
    expect(wrapper.get('article h3').text()).toBe('At risk by Ana');
    expect((wrapper.get('[data-update-body]').element as HTMLTextAreaElement).value).toBe('');
    expect(
      (wrapper.get('input[type="radio"][value="on_track"]').element as HTMLInputElement).checked,
    ).toBe(true);
    await vi.waitFor(() => expect(liveText()).toBe('Posted the update.'));
    wrapper.unmount();
  });

  it('drafts an update from the work since the last one', async () => {
    const status = (id: string, category: string, position: number) => ({
      kind: 'status',
      record: {
        id,
        project_id: 'p1',
        name_key: `status.${category}`,
        name: null,
        category,
        position,
      },
    });
    const item = (id: string, number: number, status_id: string, status_changed_at: string) => ({
      kind: 'item',
      record: {
        id,
        project_id: 'p1',
        number,
        title: `Item ${number}`,
        status_id,
        status_changed_at,
        rank: id,
        version: 1,
      },
    });
    fakeServer({
      pages: {
        first: {
          updates: [update('u1', 'a2', 'on_track', 'Started.', '2026-12-10T10:00:00Z')],
          next_cursor: null,
        },
      },
    });
    const { wrapper } = await open({
      records: [
        ...RECORDS,
        status('s1', 'todo', 0),
        status('s2', 'in_progress', 1),
        status('s3', 'done', 2),
        // Finished before the last update, so already reported.
        item('i1', 1, 's3', '2026-12-09T10:00:00Z'),
        item('i2', 2, 's3', '2026-12-12T10:00:00Z'),
        item('i3', 3, 's2', '2026-12-11T10:00:00Z'),
        item('i4', 4, 's1', '2026-12-11T10:00:00Z'),
      ],
    });
    await wrapper.get('[data-update-body]').setValue('Good week.');
    await wrapper.get('[data-update-draft]').trigger('click');
    await flush();
    expect((wrapper.get('[data-update-body]').element as HTMLTextAreaElement).value).toBe(
      'Good week.\n\n### Finished\n\n- WEB-2 Item 2\n\n### Under way\n\n- WEB-3 Item 3',
    );
    expect(document.activeElement).toBe(wrapper.get('[data-update-body]').element);
    await vi.waitFor(() =>
      expect(liveText()).toBe('Added a draft from recent work. Edit it before you post.'),
    );
    wrapper.unmount();
  });

  it('asks for text before posting and explains a failed post', async () => {
    const calls = fakeServer({ reject: 'project.archived' });
    const { wrapper } = await open();
    const field = wrapper.get('[data-update-body]');
    await wrapper.get('form.compose').trigger('submit');
    await flush();
    expect(field.attributes('aria-invalid')).toBe('true');
    expect(
      document.getElementById(field.attributes('aria-describedby')!.split(' ')[0]!)?.textContent,
    ).toBe('Write what happened.');
    expect(document.activeElement).toBe(field.element);
    expect(mutations(calls)).toEqual([]);

    await field.setValue('Done.');
    await wrapper.get('form.compose').trigger('submit');
    await flush();
    await flush();
    expect(field.attributes('aria-invalid')).toBeUndefined();
    expect(wrapper.get('.compose [role="alert"]').text()).toBe(
      "The update wasn't posted. Try again.",
    );
    expect((field.element as HTMLTextAreaElement).value).toBe('Done.');
    wrapper.unmount();
  });

  it('deletes an update after confirming', async () => {
    const calls = fakeServer({
      pages: {
        first: {
          updates: [update('u1', 'me', 'on_track', 'Fine.', '2026-12-01T10:00:00Z')],
          next_cursor: null,
        },
      },
    });
    const { wrapper } = await open();
    await wrapper.get('article .delete').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Delete this update?');
    const confirm = dialog.findAll('button').find((b) => b.text() === 'Delete update')!;
    await confirm.trigger('click');
    await flush();
    await flush();
    expect(mutations(calls)).toEqual(
      [{ name: 'deleteProjectUpdate', args: { update_id: 'u1' } }].map((m) =>
        expect.objectContaining(m),
      ),
    );
    expect(wrapper.findAll('article')).toHaveLength(0);
    await vi.waitFor(() => expect(liveText()).toBe('Deleted the update.'));
    wrapper.unmount();
  });

  it("lets an admin delete someone else's update", async () => {
    fakeServer({
      role: 'admin',
      pages: {
        first: {
          updates: [update('u2', 'a2', 'off_track', 'Blocked.', '2026-12-10T10:00:00Z')],
          next_cursor: null,
        },
      },
    });
    const { wrapper } = await open();
    await vi.waitFor(() => expect(wrapper.find('article .delete').exists()).toBe(true));
    wrapper.unmount();
  });

  it('shows older updates on request and moves focus to the first of them', async () => {
    const calls = fakeServer({
      pages: {
        first: {
          updates: [update('u3', 'me', 'on_track', 'Three.', '2026-12-03T10:00:00Z')],
          next_cursor: 'c2',
        },
        c2: {
          updates: [
            update('u2', 'me', 'at_risk', 'Two.', '2026-12-02T10:00:00Z'),
            update('u1', 'me', 'on_track', 'One.', '2026-12-01T10:00:00Z'),
          ],
          next_cursor: null,
        },
      },
    });
    const { wrapper } = await open();
    await wrapper.get('[data-updates-more]').trigger('click');
    await flush();
    await flush();
    expect(wrapper.findAll('article').map((a) => a.attributes('data-update'))).toEqual([
      'u3',
      'u2',
      'u1',
    ]);
    expect(document.activeElement).toBe(wrapper.findAll('article')[1]!.element);
    expect(wrapper.find('[data-updates-more]').exists()).toBe(false);
    expect(calls.some((c) => c.path.includes('cursor=c2'))).toBe(true);
    wrapper.unmount();
  });

  it('offers no form in an archived project', async () => {
    fakeServer();
    const { wrapper } = await open({
      records: [project('2026-12-01T00:00:00Z'), actor('me', 'Ana')],
    });
    expect(wrapper.find('form.compose').exists()).toBe(false);
    wrapper.unmount();
  });

  it('explains that updates need the server, signed out or offline', async () => {
    let calls = fakeServer();
    let { wrapper } = await open({ signedIn: false });
    expect(wrapper.find('form.compose').exists()).toBe(false);
    expect(wrapper.text()).toContain('Sign in to see them.');
    expect(calls.filter((c) => c.path.includes('/updates'))).toEqual([]);
    wrapper.unmount();
    vi.unstubAllGlobals();

    calls = fakeServer({ offline: true });
    ({ wrapper } = await open());
    expect(wrapper.text()).toContain("The server can't be reached.");
    wrapper.unmount();
  });

  it('is reached from the project menu', async () => {
    fakeServer();
    const { wrapper, router } = await mountApp({
      path: '/projects/WEB',
      records: RECORDS as never[],
      account: account as never,
    });
    await flush();
    const more = wrapper.findAll('.top-bar button').find((b) => b.text().includes('More'))!;
    await more.trigger('click');
    await flush();
    const entry = wrapper.findAll('[role="menuitem"]').find((m) => m.text() === 'Updates')!;
    await entry.trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.name === 'project-updates');
    wrapper.unmount();
  });
});
