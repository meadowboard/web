import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { resetUndoForTests } from '../undo.ts';

const statuses = (
  [
    ['s1', 'status.todo', 'todo', 0],
    ['s2', 'status.in_progress', 'in_progress', 1],
  ] as const
).map(([id, name_key, category, position]) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key, name: null, category, position },
}));

const actor = (id: string, display_name: string) => ({
  kind: 'actor',
  record: { id, kind: 'human', display_name },
});

const item = (
  id: string,
  number: number,
  title: string,
  rank: string,
  fields: { priority?: number; assignee_actor_id?: string | null; status_id?: string },
) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id: 's1',
    rank,
    priority: 0,
    assignee_actor_id: null,
    version: 1,
    ...fields,
  },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...statuses,
  actor('a1', 'Zoë'),
  actor('a2', 'Ana'),
  item('i1', 1, 'Write copy', 'a1', { priority: 3, assignee_actor_id: 'a1' }),
  item('i2', 2, 'Pick font', 'a2', { priority: 1, status_id: 's2' }),
  item('i3', 3, 'Ship it', 'a3', { priority: 3, assignee_actor_id: 'a2' }),
  item('i4', 4, 'Fix nav', 'a4', { assignee_actor_id: 'a1' }),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const groups = (wrapper: Wrapper) =>
  wrapper.findAll('.item-list section').map((section) => ({
    name: section.get('h2 .group-name').text(),
    titles: section.findAll('a.title').map((a) => a.text()),
  }));
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('item list grouped by assignee or priority', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('groups by priority from Urgent to Low, then items without one', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?group=priority', records });
    expect(groups(wrapper)).toEqual([
      { name: 'Urgent', titles: ['Pick font'] },
      { name: 'Medium', titles: ['Write copy', 'Ship it'] },
      { name: 'No priority', titles: ['Fix nav'] },
    ]);
    wrapper.unmount();
  });

  it('groups by assignee by name, then unassigned items', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?group=assignee', records });
    expect(groups(wrapper)).toEqual([
      { name: 'Ana', titles: ['Ship it'] },
      { name: 'Zoë', titles: ['Write copy', 'Fix nav'] },
      { name: 'Unassigned', titles: ['Pick font'] },
    ]);
    wrapper.unmount();
  });

  it('groups by status by default and for an unknown grouping', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    expect(groups(wrapper).map((g) => g.name)).toEqual(['To do', 'In progress']);
    await router.push('/projects/WEB?group=label');
    await flush();
    expect(groups(wrapper).map((g) => g.name)).toEqual(['To do', 'In progress']);
    wrapper.unmount();
  });

  it('moves a row within its section, keeping its priority', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?group=priority', records });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Ship it')!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['moveItem', { item_id: 'i3', after_item_id: null }],
    ]);
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-3 to the top of Medium.'));
    wrapper.unmount();
  });

  it('moves a row past the edge of its section into the next, changing its priority, with Undo', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?group=priority', records });
    const link = () => wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Ship it')!;
    (link().element as HTMLElement).focus();
    await link().trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i3', fields: { priority: 0 } }],
      ['moveItem', { item_id: 'i3', after_item_id: null }],
    ]);
    expect(groups(wrapper).at(-1)).toEqual({ name: 'No priority', titles: ['Ship it', 'Fix nav'] });
    expect(document.activeElement?.textContent).toBe('Ship it');
    await vi.waitFor(() => expect(live()).toBe('Moved WEB-3 to the top of No priority.'));

    await wrapper.findAll('.mb-toast-action').at(-1)!.trigger('click');
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i3', fields: { priority: 3 } }],
      ['moveItem', { item_id: 'i3', after_item_id: 'i1' }],
    ]);
    wrapper.unmount();
  });

  it("assigns a row moved into another person's section", async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB?group=assignee', records });
    const link = wrapper.findAll('.item-list a.title').find((a) => a.text() === 'Ship it')!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i3', assignee_actor_id: 'a1' }],
      ['moveItem', { item_id: 'i3', after_item_id: null }],
    ]);
    expect(groups(wrapper)[0]!.name).toBe('Zoë');
    wrapper.unmount();
  });
});
