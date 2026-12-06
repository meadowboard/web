import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { resetUndoForTests } from '../undo.ts';
import { flush, listRows, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', 'todo', 0],
      ['s2', 'status.done', 'done', 1],
    ] as const
  ).map(([id, name_key, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name: null, category, position },
  })),
  ...(
    [
      ['i1', 1, 'Write copy', 's1', 'a1'],
      ['i2', 2, 'Pick font', 's1', 'a2'],
      ['i3', 3, 'Write tests', 's2', 'a3'],
    ] as const
  ).map(([id, number, title, status_id, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id, rank, priority: 0, version: 1 },
  })),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const box = (wrapper: Wrapper, name: string) =>
  wrapper.get(`.item-list input[type="checkbox"][aria-label="Select ${name}"]`);
const selectAll = (wrapper: Wrapper) => wrapper.get('.bulk input[type="checkbox"]');

describe('bulk status change', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('offers Undo in a toast and on Ctrl+Z, which puts each item back as it was', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await wrapper.get('.bulk select').setValue('s2');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set status')!
      .trigger('click');
    await flush();
    const toastRegion = wrapper.get('section[aria-label="Notifications"]');
    expect(toastRegion.text()).toContain('Moved 1 item to Done.');

    await toastRegion.get('.mb-toast-action').trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setStatus', { item_id: 'i1', status_id: 's2' }],
      ['setStatus', { item_id: 'i1', status_id: 's1' }],
    ]);
    expect(wrapper.find('.mb-toast').exists()).toBe(false);

    // Priority, then Ctrl+Z.
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await wrapper.get('.bulk select[id$="-priority"]').setValue('1');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set priority')!
      .trigger('click');
    await flush();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i2', fields: { priority: 1 } }],
      ['updateItemFields', { item_id: 'i2', fields: { priority: 0 } }],
    ]);
    // Nothing left to undo.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );
    await flush();
    expect(engine.pendingMutations).toHaveLength(4);
    wrapper.unmount();
  });

  it('selects items by row and changes their status together', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    expect(wrapper.get('.bulk').text()).toContain('No items selected');
    expect(wrapper.find('.bulk select').exists()).toBe(false);
    expect(listRows(wrapper)[0]!.reference).toBe('WEB-1');

    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    expect(wrapper.get('.bulk').text()).toContain('2 selected');
    expect((selectAll(wrapper).element as HTMLInputElement).indeterminate).toBe(true);

    await wrapper.get('.bulk select').setValue('s2');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set status')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['setStatus', { item_id: 'i1', status_id: 's2' }, { item_version: 1 }],
      ['setStatus', { item_id: 'i2', status_id: 's2' }, { item_version: 1 }],
    ]);
    expect(listRows(wrapper).map((row) => row.status)).toEqual(['Done', 'Done', 'Done']);
    expect(wrapper.get('.bulk').text()).toContain('No items selected');
    expect(document.activeElement).toBe(selectAll(wrapper).element);
    wrapper.unmount();
  });

  it('skips items already in the chosen status', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await selectAll(wrapper).setValue(true);
    expect(wrapper.get('.bulk').text()).toContain('3 selected');
    await wrapper.get('.bulk select').setValue('s2');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set status')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args.item_id)).toEqual(['i1', 'i2']);
    wrapper.unmount();
  });

  it('selects only the items shown, and drops hidden ones from the selection', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await router.replace({ query: { q: 'write' } });
    await flush();
    expect(wrapper.get('.bulk').text()).toContain('No items selected');
    await selectAll(wrapper).setValue(true);
    expect(wrapper.get('.bulk').text()).toContain('2 selected');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Clear selection')!
      .trigger('click');
    await flush();
    expect(wrapper.get('.bulk').text()).toContain('No items selected');
    wrapper.unmount();
  });

  it('offers no selection in an archived project', async () => {
    const archived = records.map((r) =>
      r.kind === 'project'
        ? { ...r, record: { ...r.record, archived_at: '2026-12-01T00:00:00Z' } }
        : r,
    );
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: archived });
    expect(wrapper.find('.bulk').exists()).toBe(false);
    expect(wrapper.find('.item-list input[type="checkbox"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('sets the priority of the selected items', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await wrapper.get('.bulk select[id$="-priority"]').setValue('1');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set priority')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['updateItemFields', { item_id: 'i1', fields: { priority: 1 } }, { item_version: 1 }],
      ['updateItemFields', { item_id: 'i3', fields: { priority: 1 } }, { item_version: 1 }],
    ]);
    expect(listRows(wrapper).map((row) => row.priority)).toEqual([
      'Urgent',
      'No priority',
      'Urgent',
    ]);
    wrapper.unmount();
  });

  it('assigns and unassigns the selected items', async () => {
    const withActor = [
      ...records,
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Ada' } },
    ];
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withActor });
    await selectAll(wrapper).setValue(true);
    const assignee = wrapper.get('.bulk select[id$="-assignee"]');
    expect(assignee.findAll('option').map((o) => o.text())).toEqual(['Unassigned', 'Ada']);
    await assignee.setValue('a1');
    const assign = () => wrapper.findAll('.bulk button').find((b) => b.text() === 'Assign')!;
    await assign().trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i1', assignee_actor_id: 'a1' }],
      ['assign', { item_id: 'i2', assignee_actor_id: 'a1' }],
      ['assign', { item_id: 'i3', assignee_actor_id: 'a1' }],
    ]);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await wrapper.get('.bulk select[id$="-assignee"]').setValue('');
    await assign().trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)!.args).toEqual({
      item_id: 'i2',
      assignee_actor_id: null,
    });
    wrapper.unmount();
  });

  it('offers cycle and release only in a project that has them', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await selectAll(wrapper).setValue(true);
    expect(wrapper.find('.bulk select[id$="-cycle"]').exists()).toBe(false);
    expect(wrapper.find('.bulk select[id$="-release"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('moves the selected items into a cycle and out again, with Undo', async () => {
    const withCycles = [
      ...records.map((r) =>
        r.kind === 'item' && r.record.id === 'i3'
          ? { ...r, record: { ...r.record, cycle_id: 'c1' } }
          : r,
      ),
      {
        kind: 'cycle',
        record: {
          id: 'c1',
          project_id: 'p1',
          name: 'Sprint 1',
          starts_on: '2026-01-05',
          ends_on: '2026-01-16',
        },
      },
    ];
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withCycles });
    await selectAll(wrapper).setValue(true);
    const cycle = wrapper.get('.bulk select[id$="-cycle"]');
    expect(cycle.findAll('option').map((o) => o.text())[0]).toBe('No cycle');
    expect(cycle.findAll('option')[1]!.text()).toContain('Sprint 1');
    await cycle.setValue('c1');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set cycle')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i1', fields: { cycle_id: 'c1' } }],
      ['updateItemFields', { item_id: 'i2', fields: { cycle_id: 'c1' } }],
    ]);
    const toastRegion = wrapper.get('section[aria-label="Notifications"]');
    expect(toastRegion.text()).toContain('Moved 2 items to Sprint 1.');
    await toastRegion.get('.mb-toast-action').trigger('click');
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i1', fields: { cycle_id: null } }],
      ['updateItemFields', { item_id: 'i2', fields: { cycle_id: null } }],
    ]);

    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await wrapper.get('.bulk select[id$="-cycle"]').setValue('');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set cycle')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)!.args).toEqual({
      item_id: 'i3',
      fields: { cycle_id: null },
    });
    expect(wrapper.get('section[aria-label="Notifications"]').text()).toContain(
      'Took 1 item out of its cycle.',
    );
    wrapper.unmount();
  });

  it('adds the selected items to a release, grouped by unreleased and released', async () => {
    const withReleases = [
      ...records,
      {
        kind: 'release',
        record: {
          id: 'r1',
          project_id: 'p1',
          name: '1.0',
          starts_on: null,
          target_on: null,
          released_at: '2026-01-01T00:00:00Z',
        },
      },
      {
        kind: 'release',
        record: {
          id: 'r2',
          project_id: 'p1',
          name: '1.1',
          starts_on: null,
          target_on: null,
          released_at: null,
        },
      },
    ];
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withReleases });
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    const release = wrapper.get('.bulk select[id$="-release"]');
    expect(release.findAll('optgroup').map((g) => g.attributes('label'))).toEqual([
      'Unreleased',
      'Released',
    ]);
    await release.setValue('r2');
    await wrapper
      .findAll('.bulk button')
      .find((b) => b.text() === 'Set release')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i2', fields: { release_id: 'r2' } }],
    ]);
    expect(wrapper.get('section[aria-label="Notifications"]').text()).toContain(
      'Added 1 item to 1.1.',
    );
    wrapper.unmount();
  });
});
