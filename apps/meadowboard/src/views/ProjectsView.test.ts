import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp, snapshotOf } from '../test-utils.ts';

const status = (id: string, project_id: string, category: string) => ({
  kind: 'status',
  record: { id, project_id, name_key: `status.${category}`, name: null, category, position: 0 },
});
const item = (id: string, project_id: string, status_id: string) => ({
  kind: 'item',
  record: { id, project_id, title: id, status_id, rank: id, version: 1 },
});

describe('ProjectsView', () => {
  it('says the workspace is loading until the first copy arrives, not that it is empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const { wrapper, engine } = await mountApp({
      account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'signed-out' },
    });
    const loading = wrapper.get('main [data-loading]');
    expect(loading.attributes('aria-busy')).toBe('true');
    expect(wrapper.find('[data-first-run]').exists()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(loading.get('[role="status"]').text()).toBe('Copying the workspace to this device…');

    await engine.applySnapshot(
      snapshotOf(
        [{ kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } }],
        2,
      ),
    );
    await flush();
    expect(wrapper.find('[data-loading]').exists()).toBe(false);
    expect(wrapper.get('main .project-name').text()).toBe('Website');
    wrapper.unmount();
    vi.unstubAllGlobals();
  });

  it('shows how many items are open and done in each project', async () => {
    const { wrapper } = await mountApp({
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        { kind: 'project', record: { id: 'p3', key: 'NEW', name: 'Zero', archived_at: null } },
        status('s1', 'p1', 'todo'),
        status('s2', 'p1', 'in_progress'),
        status('s3', 'p1', 'done'),
        status('s4', 'p1', 'cancelled'),
        status('s5', 'p2', 'done'),
        item('i1', 'p1', 's1'),
        item('i2', 'p1', 's2'),
        item('i3', 'p1', 's3'),
        item('i4', 'p1', 's4'),
        item('i5', 'p2', 's5'),
      ],
    });
    expect(wrapper.findAll('main .project-progress').map((p) => p.text())).toEqual([
      'Nothing open, 1 done',
      '2 open items, 1 done',
      'No items yet',
    ]);
    wrapper.unmount();
  });

  it('shows the current cycle and how much of it is done, instead of the whole project', async () => {
    const day = (offset: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    };
    const cycle = (id: string, name: string, from: number, to: number) => ({
      kind: 'cycle',
      record: { id, project_id: 'p1', name, starts_on: day(from), ends_on: day(to) },
    });
    const inCycle = (id: string, statusId: string, cycleId: string) => ({
      kind: 'item',
      record: { ...item(id, 'p1', statusId).record, cycle_id: cycleId },
    });
    const { wrapper } = await mountApp({
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        status('s1', 'p1', 'todo'),
        status('s3', 'p1', 'done'),
        cycle('c0', 'Sprint 1', -20, -7),
        cycle('c1', 'Sprint 2', -6, 7),
        cycle('c2', 'Sprint 3', 8, 21),
        inCycle('i1', 's1', 'c1'),
        inCycle('i2', 's3', 'c1'),
        inCycle('i3', 's3', 'c1'),
        inCycle('i4', 's3', 'c0'),
        item('i5', 'p1', 's1'),
      ],
    });
    expect(wrapper.findAll('main .project-progress').map((p) => p.text())).toEqual([
      'No items yet',
      'Sprint 2: 2 of 3 done',
    ]);
    const fill = wrapper.findAll<HTMLElement>('main .fill')[1]!.element;
    expect(fill.style.inlineSize).toBe(`${(2 / 3) * 100}%`);
    wrapper.unmount();
  });

  it('shows the lead of each project, named for screen readers', async () => {
    const { wrapper } = await mountApp({
      records: [
        {
          kind: 'project',
          record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null, lead_actor_id: 'a1' },
        },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Mara Novak' } },
      ],
    });
    const [api, web] = wrapper.findAll('main .project-row');
    expect(api!.find('.project-lead .avatar').exists()).toBe(false);
    const lead = web!.get('.project-lead');
    expect(lead.find('.avatar').exists()).toBe(true);
    expect(lead.text()).toBe('Led by Mara Novak');
    const link = web!.get('.project-link');
    expect(link.attributes('aria-describedby')?.split(' ')).toContain(
      lead.get('.mb-visually-hidden').attributes('id'),
    );
    wrapper.unmount();
  });

  it('says when each project last changed, by its latest item', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    const changed = (id: string, project_id: string, updated_at: string) => ({
      kind: 'item',
      record: { ...item(id, project_id, 's1').record, created_at: updated_at, updated_at },
    });
    const { wrapper } = await mountApp({
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        status('s1', 'p1', 'todo'),
        changed('i1', 'p1', '2026-12-19T09:00:00Z'),
        changed('i2', 'p1', '2026-12-19T11:30:00Z'),
      ],
    });
    vi.useRealTimers();
    const rows = wrapper.findAll('main .project-row');
    const api = rows.find((row) => row.text().includes('API'))!;
    const web = rows.find((row) => row.text().includes('Website'))!;
    expect(api.find('.project-activity').exists()).toBe(false);
    const activity = web.get('.project-activity');
    expect(activity.text()).toBe('Updated 30 minutes ago');
    expect(activity.get('time').attributes('datetime')).toBe('2026-12-19T11:30:00Z');
    expect(web.get('.project-link').attributes('aria-describedby')).toContain(
      activity.attributes('id'),
    );
    wrapper.unmount();
  });

  it('lists projects in rows by team, with no headings when no project has a team', async () => {
    const project = (id: string, key: string, name: string, team_id: string | null = null) => ({
      kind: 'project',
      record: { id, key, name, archived_at: null, team_id },
    });
    const flat = await mountApp({
      records: [project('p1', 'WEB', 'Website'), project('p2', 'API', 'API')],
    });
    expect(flat.wrapper.findAll('main section.group h2')).toHaveLength(0);
    expect(
      flat.wrapper.findAll('main .project-link').map((l) => l.text().replace(/\s+/g, ' ')),
    ).toEqual(['API API', 'WEB Website']);
    flat.wrapper.unmount();

    const { wrapper } = await mountApp({
      records: [
        { kind: 'team', record: { id: 't1', key: 'PLT', name: 'Platform' } },
        { kind: 'team', record: { id: 't2', key: 'BRD', name: 'Brand' } },
        project('p1', 'WEB', 'Website', 't2'),
        project('p2', 'API', 'API', 't1'),
        project('p3', 'OPS', 'Infrastructure', 't1'),
        project('p4', 'MOB', 'Mobile'),
      ],
    });
    const groups = wrapper
      .findAll('main section.group')
      .map((section) => [
        section.get('h2').text().replace(/\s+/g, ' '),
        section.findAll('.project-name').map((name) => name.text()),
      ]);
    expect(groups).toEqual([
      ['Brand 1', ['Website']],
      ['Platform 2', ['API', 'Infrastructure']],
      ['No team 1', ['Mobile']],
    ]);
    wrapper.unmount();
  });

  it("shows a project's and a team's emoji beside the name, hidden from screen readers", async () => {
    const { wrapper } = await mountApp({
      records: [
        { kind: 'team', record: { id: 't1', key: 'PLT', name: 'Platform', icon: '🛠️' } },
        {
          kind: 'project',
          record: {
            id: 'p1',
            key: 'WEB',
            name: 'Website',
            archived_at: null,
            team_id: 't1',
            icon: '🌱',
          },
        },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
      ],
    });
    const icons = (root: string) =>
      wrapper
        .findAll(`${root} .entity-icon`)
        .map((icon) => [icon.text(), icon.attributes('aria-hidden')]);
    expect(icons('main')).toEqual([
      ['🛠️', 'true'],
      ['🌱', 'true'],
    ]);
    // The sidebar shows them too: the team beside its name, the project before its key.
    expect(icons('header nav')).toEqual([
      ['🛠️', 'true'],
      ['🌱', 'true'],
    ]);
    wrapper.unmount();
  });

  it('stars a project from its row, first in the row', async () => {
    const { wrapper } = await mountApp({
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
      ],
    });
    const row = wrapper.get('main .project-row');
    const star = row.get('button');
    expect(star.attributes('aria-label')).toBe('Add Website to favourites');
    expect(star.attributes('aria-pressed')).toBe('false');
    await star.trigger('click');
    await flush();
    expect(wrapper.get('main .project-row button').attributes('aria-pressed')).toBe('true');
    wrapper.unmount();
  });
  it('moves between projects with J and K or the arrow keys, across groups', async () => {
    const { wrapper } = await mountApp({
      records: [
        { kind: 'team', record: { id: 't1', key: 'CORE', name: 'Core' } },
        {
          kind: 'project',
          record: { id: 'p1', key: 'WEB', name: 'Website', team_id: 't1', archived_at: null },
        },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        { kind: 'project', record: { id: 'p3', key: 'OPS', name: 'Ops', archived_at: null } },
      ],
    });
    const links = () => wrapper.findAll('main .project-link').map((l) => l.element as HTMLElement);
    const press = (key: string) => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    };
    const focused = () => document.activeElement?.textContent?.replace(/\s+/g, ' ').trim();
    // With nothing focused, J starts at the first project.
    (document.activeElement as HTMLElement | null)?.blur();
    press('j');
    expect(focused()).toBe('WEB Website');
    press('j');
    expect(focused()).toBe('API API');
    press('ArrowDown');
    expect(focused()).toBe('OPS Ops');
    press('j');
    expect(focused()).toBe('OPS Ops');
    press('k');
    expect(focused()).toBe('API API');
    press('Home');
    expect(document.activeElement).toBe(links()[0]);
    press('End');
    expect(document.activeElement).toBe(links()[2]);
    wrapper.unmount();
  });
  it("shows each project's health from its newest update, signed in", async () => {
    const urls: string[] = [];
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        urls.push(String(input));
        const url = new URL(String(input), 'https://acme.test');
        if (url.pathname !== '/v1/projects') return new Response(null, { status: 404 });
        const update = (project_id: string, health: string) => ({
          id: `u-${project_id}`,
          project_id,
          author_actor_id: 'me',
          on_behalf_of_actor_id: null,
          health,
          body_md: '',
          created_at: '2026-12-01T10:00:00Z',
        });
        return url.searchParams.get('cursor')
          ? json({ projects: [], latest_updates: [update('p3', 'off_track')], next_cursor: null })
          : json({
              projects: [],
              latest_updates: [update('p1', 'at_risk'), update('p2', 'on_track')],
              next_cursor: 'next',
            });
      }),
    );
    const { wrapper } = await mountApp({
      account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'signed-out' },
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        { kind: 'project', record: { id: 'p3', key: 'OPS', name: 'Ops', archived_at: null } },
        { kind: 'project', record: { id: 'p4', key: 'NEW', name: 'Zero', archived_at: null } },
      ],
    });
    await vi.waitFor(() => expect(wrapper.findAll('main .health')).toHaveLength(2));
    const rows = wrapper.findAll('main .project-row');
    const healthOf = (name: string) =>
      rows.find((row) => row.get('.project-name').text() === name)!.find('.health');
    // On track is the default, so it is not repeated on the row.
    expect(healthOf('API').exists()).toBe(false);
    expect(healthOf('Website').text()).toBe('At risk');
    expect(healthOf('Ops').text()).toBe('Off track');
    expect(healthOf('Zero').exists()).toBe(false);
    // The health describes the project's link, ahead of its progress.
    const link = rows
      .find((row) => row.get('.project-name').text() === 'Website')!
      .get('.project-link');
    const described = link.attributes('aria-describedby')!.split(' ');
    expect(document.getElementById(described[0]!)?.textContent?.trim()).toBe('At risk');
    expect(urls.filter((u) => u.startsWith('/v1/projects?'))).toEqual([
      '/v1/projects?limit=200',
      '/v1/projects?limit=200&cursor=next',
    ]);
    wrapper.unmount();
    vi.unstubAllGlobals();
  });

  it('shows no health signed out or when the server cannot be reached', async () => {
    const calls = vi.fn(async (_input: string) => {
      throw new TypeError('offline');
    });
    vi.stubGlobal('fetch', calls);
    const records = [
      { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
    ];
    let { wrapper } = await mountApp({ records });
    await flush();
    expect(wrapper.find('main .health').exists()).toBe(false);
    expect(calls.mock.calls.filter(([url]) => String(url).startsWith('/v1/projects'))).toEqual([]);
    wrapper.unmount();
    ({ wrapper } = await mountApp({
      records,
      account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'signed-out' },
    }));
    await flush();
    await flush();
    expect(wrapper.find('main .project-name').text()).toBe('Website');
    expect(wrapper.find('main .health').exists()).toBe(false);
    wrapper.unmount();
    vi.unstubAllGlobals();
  });
});
