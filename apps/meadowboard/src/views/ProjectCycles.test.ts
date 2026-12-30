import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const project = (archived_at: string | null = null) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', archived_at },
});
const cycles = [
  {
    id: 'c2',
    project_id: 'p1',
    name: 'Sprint 2',
    starts_on: '2026-12-15',
    ends_on: '2026-12-28',
    version: 1,
  },
  {
    id: 'c1',
    project_id: 'p1',
    name: 'Sprint 1',
    starts_on: '2026-12-01',
    ends_on: '2026-12-14',
    version: 3,
  },
  {
    id: 'c3',
    project_id: 'p2',
    name: 'Elsewhere',
    starts_on: '2026-12-01',
    ends_on: '2026-12-02',
    version: 1,
  },
].map((record) => ({ kind: 'cycle', record }));
const items = [
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', title: 'Fix', cycle_id: 'c1', version: 4 },
  },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const open = (archived_at: string | null = null, records: unknown[] = cycles) =>
  mountApp({
    path: '/projects/WEB/settings',
    records: [project(archived_at), ...(records as never[]), ...items],
  });

const section = (wrapper: Wrapper) => wrapper.get('section.cycles');
const rows = (wrapper: Wrapper) =>
  section(wrapper)
    .findAll('li .name')
    .map((n) => n.text().replace(/\s+/g, ' '));

async function clickButton(wrapper: Wrapper, name: string) {
  const button = wrapper
    .findAll('button')
    .filter((b) => !b.element.closest('dialog:not([open])'))
    .find((b) => b.text().replace(/\s+/g, ' ') === name);
  if (!button) throw new Error(`No button ${name}`);
  await button.trigger('click');
  await flush();
}

const dateInputs = (wrapper: Wrapper) => wrapper.findAll('dialog[open] input[type="date"]');

/** Opens the More menu of a cycle and picks an action. */
async function choose(wrapper: Wrapper, name: string, action: string) {
  await clickButton(wrapper, `Actions for ${name}`);
  const item = wrapper.findAll('[role="menuitem"]').find((i) => i.text() === action);
  if (!item) throw new Error(`No menu item ${action}`);
  await item.trigger('click');
  await flush();
}

describe('ProjectCycles', () => {
  it('adds a cycle to favourites, which the sidebar links to the list filtered by it', async () => {
    const { wrapper, engine } = await open();
    const star = section(wrapper)
      .findAll('li')
      .find((li) => li.text().includes('Sprint 2'))!
      .get('button[aria-pressed]');
    expect(star.attributes('aria-pressed')).toBe('false');
    await star.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'setFavorites',
      args: { favorites: [{ kind: 'cycle', id: 'c2' }] },
    });
    expect(star.attributes('aria-pressed')).toBe('true');
    const favourites = wrapper
      .get('header nav[aria-label="Main"]')
      .findAll('section')
      .find((s) => s.get('h2').text() === 'Favourites')!;
    const link = favourites.get('a');
    expect(link.text().replace(/\s+/g, ' ')).toBe('WEB Sprint 2');
    expect(link.attributes('href')).toBe('/projects/WEB?cycle=c2');
    wrapper.unmount();
  });

  it("lists the project's cycles by start date with their date range", async () => {
    const { wrapper } = await open();
    expect(section(wrapper).get('h2').text()).toBe('Cycles');
    expect(rows(wrapper)).toEqual(['Sprint 1 Dec 1 – 14, 2026', 'Sprint 2 Dec 15 – 28, 2026']);
    wrapper.unmount();
  });

  it("counts each cycle's open and done items and links to the list filtered by it", async () => {
    const statuses = (
      [
        ['s1', 'todo'],
        ['s2', 'done'],
        ['s3', 'cancelled'],
      ] as const
    ).map(([id, category], position) => ({
      kind: 'status',
      record: {
        id,
        project_id: 'p1',
        name_key: `status.${category}`,
        name: null,
        category,
        position,
      },
    }));
    const extra = (['s1', 's2', 's3'] as const).map((status_id, n) => ({
      kind: 'item',
      record: { id: `x${n}`, project_id: 'p1', title: 'X', cycle_id: 'c1', status_id, version: 1 },
    }));
    const { wrapper } = await mountApp({
      path: '/projects/WEB/settings',
      records: [project(), ...cycles, ...statuses, ...extra],
    });
    const progress = section(wrapper)
      .findAll('li .progress')
      .map((p) => p.text());
    expect(progress).toEqual(['1 open item, 1 done', 'No items in this cycle']);
    const link = section(wrapper).get('li a');
    expect(link.text()).toBe('Sprint 1');
    expect(link.attributes('href')).toBe('/projects/WEB?cycle=c1');
    const described = (link.attributes('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim().replace(/\s+/g, ' '));
    expect(described).toEqual(['Dec 1 – 14, 2026', '1 open item, 1 done']);
    wrapper.unmount();
  });

  it('says when there are no cycles', async () => {
    const { wrapper } = await open(null, []);
    expect(section(wrapper).text()).toContain('This project has no cycles yet.');
    wrapper.unmount();
  });

  it('creates a two-week cycle starting today by default', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 25, 10));
    try {
      const { wrapper, engine } = await open(null, []);
      await clickButton(wrapper, 'New cycle');
      expect(dateInputs(wrapper).map((i) => (i.element as HTMLInputElement).value)).toEqual([
        '2027-01-25',
        '2027-02-07',
      ]);
      await wrapper.get('dialog[open] input:not([type="date"])').setValue(' Sprint 3 ');
      await wrapper.get('dialog[open] form').trigger('submit');
      await flush();
      expect(engine.pendingMutations[0]).toMatchObject({
        name: 'createCycle',
        args: {
          project_id: 'p1',
          name: 'Sprint 3',
          starts_on: '2027-01-25',
          ends_on: '2027-02-07',
        },
      });
      expect(rows(wrapper)).toEqual(['Sprint 3 Jan 25 – Feb 7, 2027']);
      await vi.waitFor(() =>
        expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
          'Created cycle Sprint 3.',
        ),
      );
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a missing name and an end before the start, focusing the first error', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'New cycle');
    const [start, end] = dateInputs(wrapper);
    await start!.setValue('2026-12-10');
    await end!.setValue('2026-12-09');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Enter a name.');
    expect(dialog.text()).toContain("The end date can't be before the start date.");
    expect(document.activeElement).toBe(
      wrapper.get('dialog[open] input:not([type="date"])').element,
    );
    expect(end!.attributes('aria-invalid')).toBe('true');

    await wrapper.get('dialog[open] input:not([type="date"])').setValue('Short');
    await end!.setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(dialog.text()).toContain('Enter an end date.');
    expect(document.activeElement).toBe(end!.element);
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('a one-day cycle is allowed', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'New cycle');
    await wrapper.get('dialog[open] input:not([type="date"])').setValue('Launch day');
    const [start, end] = dateInputs(wrapper);
    await start!.setValue('2026-12-31');
    await end!.setValue('2026-12-31');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => m.name)).toEqual(['createCycle']);
    wrapper.unmount();
  });

  it('edits only the changed fields', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 'Sprint 1', 'Edit');
    expect(wrapper.get('dialog[open] h2').text()).toBe('Edit cycle “Sprint 1”');
    await dateInputs(wrapper)[1]!.setValue('2026-12-16');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateCycle', { cycle_id: 'c1', fields: { ends_on: '2026-12-16' } }],
    ]);
    expect(rows(wrapper)[0]).toBe('Sprint 1 Dec 1 – 16, 2026');
    wrapper.unmount();
  });

  it('sets, shows, changes and clears a cycle goal', async () => {
    const { wrapper, engine } = await open();
    await clickButton(wrapper, 'New cycle');
    const goal = () => wrapper.get('dialog[open] textarea');
    expect(wrapper.get(`label[for="${goal().attributes('id')}"]`).text()).toBe('Goal');
    await wrapper.get('dialog[open] input:not([type="date"])').setValue('Sprint 3');
    await goal().setValue(' Ship sign-in with passkeys ');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    const created = engine.pendingMutations[0]!;
    expect(created.args).toMatchObject({ name: 'Sprint 3', goal: 'Ship sign-in with passkeys' });
    expect(section(wrapper).get('.goal').text()).toBe('Ship sign-in with passkeys');

    await choose(wrapper, 'Sprint 3', 'Edit');
    expect((goal().element as HTMLTextAreaElement).value).toBe('Ship sign-in with passkeys');
    await goal().setValue('x'.repeat(501));
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(goal().attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('dialog[open]').text()).toContain('Use at most 500 characters.');
    expect(document.activeElement).toBe(goal().element);
    await goal().setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[1]).toMatchObject({
      name: 'updateCycle',
      args: { cycle_id: created.args.cycle_id, fields: { goal: '' } },
    });
    expect(section(wrapper).find('.goal').exists()).toBe(false);
    wrapper.unmount();
  });

  it("moves a cycle's open items on to the next cycle, with Undo", async () => {
    const statuses = [
      ['s1', 'todo'],
      ['s2', 'done'],
      ['s3', 'cancelled'],
    ].map(([id, category], position) => ({
      kind: 'status',
      record: {
        id,
        project_id: 'p1',
        name_key: `status.${category}`,
        name: null,
        category,
        position,
      },
    }));
    const more = [
      ['i2', 's1', 'c1', 2],
      ['i3', 's2', 'c1', 1],
      ['i4', 's3', 'c1', 1],
    ].map(([id, status_id, cycle_id, version]) => ({
      kind: 'item',
      record: { id, project_id: 'p1', title: id, status_id, cycle_id, version },
    }));
    const { wrapper, engine } = await open(null, [...cycles, ...statuses, ...more]);
    // The last cycle has nowhere to move its work to.
    await clickButton(wrapper, 'Actions for Sprint 2');
    expect(wrapper.findAll('[role="menuitem"]').map((i) => i.text())).toEqual(['Edit', 'Delete']);
    await wrapper.trigger('keydown', { key: 'Escape' });

    await choose(wrapper, 'Sprint 1', 'Move 2 open items to Sprint 2');
    await flush();
    // Done and cancelled items stay where they were finished.
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['updateItemFields', { item_id: 'i2', fields: { cycle_id: 'c2' } }, { item_version: 2 }],
      ['updateItemFields', { item_id: 'i1', fields: { cycle_id: 'c2' } }, { item_version: 4 }],
    ]);
    expect(engine.get('item', 'i3')).toMatchObject({ cycle_id: 'c1' });
    expect(document.body.textContent).toContain('Moved 2 open items to Sprint 2.');

    [...document.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim().startsWith('Undo'))
      .at(-1)!
      .click();
    await flush();
    expect(engine.get('item', 'i1')).toMatchObject({ cycle_id: 'c1' });
    expect(engine.get('item', 'i2')).toMatchObject({ cycle_id: 'c1' });
    wrapper.unmount();
  });

  it('deletes a cycle after confirming, takes its items out, and moves focus on', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 'Sprint 1', 'Delete');
    expect(wrapper.get('dialog[open] h2').text()).toBe('Delete cycle “Sprint 1”?');
    expect(engine.pendingMutations).toEqual([]);
    await clickButton(wrapper, 'Delete cycle');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['deleteCycle', { cycle_id: 'c1' }],
    ]);
    expect(rows(wrapper)).toEqual(['Sprint 2 Dec 15 – 28, 2026']);
    expect(engine.get('item', 'i1')).toMatchObject({ cycle_id: null, version: 4 });
    expect(document.activeElement?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Actions for Sprint 2',
    );
    wrapper.unmount();
  });

  it('offers no changes in an archived project', async () => {
    const { wrapper } = await open('2026-01-01T00:00:00Z');
    const buttons = section(wrapper)
      .findAll('button')
      .filter((b) => !b.element.closest('dialog, .mb-help-tip'))
      .map((b) => b.text());
    expect(buttons).toEqual([]);
    expect(rows(wrapper)).toHaveLength(2);
    wrapper.unmount();
  });
});
