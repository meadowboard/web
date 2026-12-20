import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const team = (id: string, key: string, name: string, extra: Record<string, unknown> = {}) => ({
  kind: 'team',
  record: { id, key, name, color_token: 'green', member_actor_ids: [], ...extra },
});
const project = (id: string, key: string, name: string, team_id: string | null) => ({
  kind: 'project',
  record: { id, key, name, team_id, archived_at: null },
});
const actor = (id: string, display_name: string, kind = 'human') => ({
  kind: 'actor',
  record: { id, kind, display_name },
});

const RECORDS = [
  team('t1', 'WEB', 'Web', { member_actor_ids: ['a1', 'a2'] }),
  team('t2', 'SUP', 'Support', { color_token: 'blue', member_actor_ids: ['a1', 'gone'] }),
  project('p1', 'SITE', 'Website', 't1'),
  project('p2', 'APP', 'App', 't1'),
  project('p3', 'OPS', 'Operations', null),
  actor('a1', 'Zoe'),
  actor('a2', 'Adam'),
  actor('a3', 'Triage bot', 'agent'),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

async function clickButton(wrapper: Wrapper, name: string) {
  const button = wrapper
    .findAll('button')
    .filter((b) => !b.element.closest('dialog:not([open])'))
    .find((b) => b.text().replace(/\s+/g, ' ').trim() === name);
  if (!button) throw new Error(`No button ${name}`);
  await button.trigger('click');
  await flush();
}

async function menu(wrapper: Wrapper, label: string) {
  await wrapper.get('.head [aria-haspopup="menu"]').trigger('click');
  await flush();
  await wrapper
    .findAll('[role="menuitem"]')
    .find((o) => o.text() === label)!
    .trigger('click');
  await flush();
}

const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('TeamsView', () => {
  it('lists teams by name with their member and project counts', async () => {
    const { wrapper } = await mountApp({ path: '/teams', records: RECORDS as never[] });
    expect(wrapper.get('h1').text()).toBe('Teams');
    expect(document.title).toBe('Teams · Meadowboard');
    const rows = wrapper.findAll('[data-team]').map((r) => r.text().replace(/\s+/g, ' '));
    expect(rows).toEqual([expect.stringContaining('Support'), expect.stringContaining('Web')]);
    expect(rows[0]).toContain('2 members · no projects');
    expect(rows[1]).toContain('2 members · 2 projects');
    wrapper.unmount();
  });

  it('shows New team as the main action of the page', async () => {
    const { wrapper } = await mountApp({ path: '/teams', records: [] });
    const button = wrapper.findAll('button').find((b) => b.text().trim() === 'New team');
    expect(button?.classes()).toContain('mb-button--highlight');
    wrapper.unmount();
  });

  it('says when there are no teams', async () => {
    const { wrapper } = await mountApp({ path: '/teams', records: [] });
    expect(wrapper.get('.empty-state h2').text()).toBe('No teams yet');
    wrapper.unmount();
  });

  it('creates a team with a key suggested from its name and opens it', async () => {
    const { wrapper, engine, router } = await mountApp({
      path: '/teams',
      records: RECORDS as never[],
    });
    await clickButton(wrapper, 'New team');
    const [name, key] = wrapper.findAll('dialog[open] .mb-text-field__input');
    await name!.setValue('Mobile apps');
    expect((key!.element as HTMLInputElement).value).toBe('MA');
    await key!.setValue('mob');
    expect((key!.element as HTMLInputElement).value).toBe('MOB');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createTeam',
      args: { key: 'MOB', name: 'Mobile apps' },
    });
    await vi.waitUntil(() => router.currentRoute.value.name === 'team-page');
    expect(router.currentRoute.value.params.teamKey).toBe('MOB');
    await vi.waitFor(() => expect(liveText()).toBe('Created team Mobile apps.'));
    wrapper.unmount();
  });

  it('creates a team with an emoji icon, refusing anything but one emoji', async () => {
    const { wrapper, engine } = await mountApp({ path: '/teams', records: RECORDS as never[] });
    await clickButton(wrapper, 'New team');
    const [name, , icon] = wrapper.findAll('dialog[open] .mb-text-field__input');
    await name!.setValue('Mobile apps');
    await icon!.setValue('phone');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain(
      'Enter a single emoji, or leave it empty.',
    );
    expect(document.activeElement).toBe(icon!.element);
    expect(engine.pendingMutations).toEqual([]);
    await icon!.setValue('📱');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createTeam',
      args: { key: 'MA', name: 'Mobile apps', icon: '📱' },
    });
    wrapper.unmount();
  });

  it('rejects an empty name, a malformed key and a key in use', async () => {
    const { wrapper, engine } = await mountApp({ path: '/teams', records: RECORDS as never[] });
    await clickButton(wrapper, 'New team');
    const [, key] = wrapper.findAll('dialog[open] .mb-text-field__input');
    await key!.setValue('1X');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    let dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Enter a name.');
    expect(dialog.text()).toContain('Use 2–10 capital letters or digits, starting with a letter.');
    await key!.setValue('web');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Another team already uses the key WEB.');
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });
});

describe('TeamPageView', () => {
  const open = () => mountApp({ path: '/teams/WEB', records: RECORDS as never[] });

  it("shows the team's projects and members", async () => {
    const { wrapper } = await open();
    expect(wrapper.get('h1').text()).toBe('Web');
    expect(document.title).toBe('Web · Meadowboard');
    const section = (heading: string) =>
      wrapper
        .findAll('section')
        .find((s) => s.find('h2').exists() && s.get('h2').text() === heading)!;
    expect(
      section('Projects')
        .findAll('.list a')
        .map((a) => a.text()),
    ).toEqual(['App', 'Website']);
    expect(
      section('Members')
        .findAll('.member-name')
        .map((m) => m.text()),
    ).toEqual(['Adam', 'Zoe']);
    wrapper.unmount();
  });

  it("shows the team's active work, in progress first, most urgent first", async () => {
    const status = (id: string, project_id: string, category: string) => ({
      kind: 'status',
      record: { id, project_id, name_key: `status.${category}`, name: null, category, position: 0 },
    });
    const item = (
      id: string,
      project_id: string,
      number: number,
      title: string,
      status_id: string,
      priority: number,
      assignee_actor_id: string | null = null,
    ) => ({
      kind: 'item',
      record: {
        id,
        project_id,
        number,
        title,
        status_id,
        priority,
        assignee_actor_id,
        rank: 'a',
        version: 1,
      },
    });
    const { wrapper } = await mountApp({
      path: '/teams/WEB',
      records: [
        ...RECORDS,
        status('s1', 'p1', 'todo'),
        status('s2', 'p1', 'in_progress'),
        status('s3', 'p2', 'done'),
        status('s4', 'p3', 'in_progress'),
        item('i1', 'p1', 1, 'Write copy', 's1', 3),
        item('i2', 'p1', 2, 'Fix header', 's1', 1),
        item('i3', 'p1', 3, 'Build nav', 's2', 0, 'a1'),
        item('i4', 'p2', 1, 'Shipped', 's3', 1),
        item('i5', 'p3', 1, 'Other team', 's4', 1),
      ] as never[],
    });
    const section = wrapper.get('section[aria-labelledby$="-active"]');
    expect(section.findAll('h3').map((h) => h.text().replace(/\s+/g, ' '))).toEqual([
      'In progress 1',
      'Up next 2',
    ]);
    expect(section.findAll('.work-row .reference').map((r) => r.text())).toEqual([
      'SITE-3',
      'SITE-2',
      'SITE-1',
    ]);
    expect(section.get('.work-row a').attributes('href')).toBe('/projects/SITE/items/i3');
    expect(section.find('.work-row [title="Zoe"], .work-row .avatar').exists()).toBe(true);
    wrapper.unmount();
  });

  it('stars a team, which the sidebar then lists as a favourite', async () => {
    const { wrapper } = await mountApp({ path: '/teams/WEB', records: RECORDS as never[] });
    const star = wrapper.get('.head button[aria-pressed]');
    expect(star.attributes('aria-pressed')).toBe('false');
    await star.trigger('click');
    await flush();
    expect(star.attributes('aria-pressed')).toBe('true');
    const favorite = wrapper.get('section[aria-labelledby$="-favorites"] a');
    expect(favorite.text()).toBe('Web');
    expect(favorite.attributes('href')).toBe('/teams/WEB');
    wrapper.unmount();
  });

  it('shows the not-found page for an unknown team', async () => {
    const { wrapper } = await mountApp({ path: '/teams/NOPE', records: RECORDS as never[] });
    expect(wrapper.find('[data-member-add]').exists()).toBe(false);
    expect(wrapper.get('h1').text()).not.toBe('Web');
    wrapper.unmount();
  });

  it('counts members the device does not know yet', async () => {
    const { wrapper } = await mountApp({ path: '/teams/SUP', records: RECORDS as never[] });
    expect(wrapper.text()).toContain("1 more member isn't on this device yet.");
    wrapper.unmount();
  });

  it('adds a member and announces it', async () => {
    const { wrapper, engine } = await open();
    await wrapper.get('[data-member-add]').setValue('a3');
    await wrapper.get('form.add').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'addTeamMember',
      args: { team_id: 't1', actor_id: 'a3' },
    });
    expect(wrapper.findAll('.member-name').map((m) => m.text())).toContain('Triage bot');
    await vi.waitFor(() => expect(liveText()).toBe('Added Triage bot to Web.'));
    wrapper.unmount();
  });

  it("removes a member and moves focus to the next member's button", async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'Remove Adam');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'removeTeamMember',
      args: { team_id: 't1', actor_id: 'a2' },
    });
    expect(wrapper.findAll('.member-name').map((m) => m.text())).toEqual(['Zoe']);
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('Zoe'));
    wrapper.unmount();
  });

  it("won't delete a team that still has projects", async () => {
    const { wrapper, engine } = await open();
    await menu(wrapper, 'Delete team');
    expect(wrapper.get('dialog[open]').text()).toContain(
      'Move its 2 projects out of the team first.',
    );
    await clickButton(wrapper, 'OK');
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('deletes an empty team after confirmation and goes back to the list', async () => {
    const { wrapper, engine, router } = await mountApp({
      path: '/teams/SUP',
      records: RECORDS as never[],
    });
    await menu(wrapper, 'Delete team');
    expect(wrapper.get('dialog[open] h2').text()).toBe('Delete team “Support”?');
    await clickButton(wrapper, 'Delete team');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'deleteTeam',
      args: { team_id: 't2' },
    });
    await vi.waitUntil(() => router.currentRoute.value.name === 'teams');
    wrapper.unmount();
  });

  it('renames a team', async () => {
    const { wrapper, engine } = await open();
    await menu(wrapper, 'Edit team');
    await wrapper.get('dialog[open] .mb-text-field__input').setValue('Web platform');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateTeam',
      args: { team_id: 't1', fields: { name: 'Web platform' } },
    });
    expect(wrapper.get('h1').text()).toBe('Web platform');
    wrapper.unmount();
  });

  it("sets and clears the team's icon", async () => {
    const { wrapper, engine } = await open();
    await menu(wrapper, 'Edit team');
    const icon = () => wrapper.findAll('dialog[open] .mb-text-field__input').at(-1)!;
    await icon().setValue('🌐');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    await menu(wrapper, 'Edit team');
    expect((icon().element as HTMLInputElement).value).toBe('🌐');
    await icon().setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { team_id: 't1', fields: { icon: '🌐' } },
      { team_id: 't1', fields: { icon: null } },
    ]);
    wrapper.unmount();
  });
});
