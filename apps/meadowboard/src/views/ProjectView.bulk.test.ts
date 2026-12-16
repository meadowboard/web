import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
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
const bar = (wrapper: Wrapper) => wrapper.find('.bulk');

/** Ctrl+A in the list selects every item shown. */
async function selectEverything(wrapper: Wrapper) {
  const first = wrapper.get('.item-list input.select').element as HTMLElement;
  first.focus();
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
  await flush();
}

/** Opens a bulk picker and returns its options as [group, label]. */
async function options(wrapper: Wrapper, field: string) {
  const picker = wrapper.get(`.bulk [data-bulk="${field}"]`);
  if (picker.get('.mb-picker__trigger').attributes('aria-expanded') !== 'true')
    await picker.get('.mb-picker__trigger').trigger('click');
  await flush();
  return wrapper
    .get(`.bulk [data-bulk="${field}"]`)
    .findAll('[role="option"]')
    .map((o) => [
      o.element.closest('.mb-picker [role="group"]')?.querySelector('.mb-picker__group-label')
        ?.textContent ?? '',
      o.get('.mb-picker__label').text(),
    ]);
}

/** Picks a value in a bulk picker, which applies it to the selected items at once. */
async function pick(wrapper: Wrapper, field: string, label: string) {
  await options(wrapper, field);
  const option = wrapper
    .get(`.bulk [data-bulk="${field}"]`)
    .findAll('[role="option"]')
    .find((o) => o.get('.mb-picker__label').text() === label);
  if (!option) throw new Error(`No option ${label} in ${field}`);
  await option.trigger('click');
  await flush();
}

describe('bulk status change', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('offers Undo in a toast and on Ctrl+Z, which puts each item back as it was', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await pick(wrapper, 'status', 'Done');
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
    await pick(wrapper, 'priority', 'Urgent');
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

  it('makes an undone change again on Ctrl+Shift+Z, with a new Undo', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const key = (init: KeyboardEventInit) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await pick(wrapper, 'status', 'Done');
    key({ key: 'z', ctrlKey: true });
    await flush();
    key({ key: 'Z', ctrlKey: true, shiftKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setStatus', { item_id: 'i1', status_id: 's2' }],
      ['setStatus', { item_id: 'i1', status_id: 's1' }],
      ['setStatus', { item_id: 'i1', status_id: 's2' }],
    ]);
    expect(wrapper.get('section[aria-label="Notifications"]').text()).toContain(
      'Moved 1 item to Done.',
    );
    // The redone change can be undone again.
    key({ key: 'z', ctrlKey: true });
    await flush();
    expect(engine.pendingMutations.at(-1)?.args).toEqual({ item_id: 'i1', status_id: 's1' });
    wrapper.unmount();
  });

  it('selects items by row and changes their status together', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    expect(bar(wrapper).exists()).toBe(false);
    expect(listRows(wrapper)[0]!.reference).toBe('WEB-1');

    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    expect(wrapper.get('.bulk').text()).toContain('2 selected');
    expect((selectAll(wrapper).element as HTMLInputElement).indeterminate).toBe(true);

    await pick(wrapper, 'status', 'Done');
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['setStatus', { item_id: 'i1', status_id: 's2' }, { item_version: 1 }],
      ['setStatus', { item_id: 'i2', status_id: 's2' }, { item_version: 1 }],
    ]);
    expect(listRows(wrapper).map((row) => row.status)).toEqual(['Done', 'Done', 'Done']);
    expect(bar(wrapper).exists()).toBe(false);
    expect(document.activeElement).toBe(box(wrapper, 'WEB-1 Write copy').element);
    wrapper.unmount();
  });

  it('skips items already in the chosen status', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await selectEverything(wrapper);
    expect(wrapper.get('.bulk').text()).toContain('3 selected');
    await pick(wrapper, 'status', 'Done');
    expect(engine.pendingMutations.map((m) => m.args.item_id)).toEqual(['i1', 'i2']);
    wrapper.unmount();
  });

  it('selects only the items shown, and drops hidden ones from the selection', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await router.replace({ query: { q: 'write' } });
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
    await selectEverything(wrapper);
    expect(wrapper.get('.bulk').text()).toContain('2 selected');
    await wrapper.get('.bulk [data-bulk="clear"]').trigger('click');
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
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
    await pick(wrapper, 'priority', 'Urgent');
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

  it('adds a label to the selected items that lack it, then takes it off them all', async () => {
    const withLabels = [
      ...records.map((row) =>
        row.kind === 'item' && row.record.id === 'i1'
          ? { ...row, record: { ...row.record, label_ids: ['l1'] } }
          : row,
      ),
      { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Design', color: 'blue' } },
      { kind: 'label', record: { id: 'l2', project_id: 'p1', name: 'Bug', color: 'red' } },
    ];
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withLabels });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await options(wrapper, 'labels');
    const descriptions = wrapper
      .get('.bulk [data-bulk="labels"]')
      .findAll('[role="option"]')
      .map((o) => {
        const description = o.find('.mb-picker__description');
        return [o.get('.mb-picker__label').text(), description.exists() ? description.text() : ''];
      });
    expect(descriptions).toEqual([
      ['Bug', ''],
      ['Design', 'On 1 of 2'],
    ]);
    await pick(wrapper, 'labels', 'Design');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['addLabel', { item_id: 'i2', label_id: 'l1' }],
    ]);
    expect(wrapper.get('.mb-toast').text()).toContain('Added Design to 1 item.');

    // Now both have it, so picking it again takes it off both.
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await pick(wrapper, 'labels', 'Design');
    expect(engine.pendingMutations.slice(1).map((m) => [m.name, m.args])).toEqual([
      ['removeLabel', { item_id: 'i1', label_id: 'l1' }],
      ['removeLabel', { item_id: 'i2', label_id: 'l1' }],
    ]);
    // Undo puts the label back on both.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );
    await flush();
    expect(engine.pendingMutations.slice(3).map((m) => [m.name, m.args])).toEqual([
      ['addLabel', { item_id: 'i1', label_id: 'l1' }],
      ['addLabel', { item_id: 'i2', label_id: 'l1' }],
    ]);
    wrapper.unmount();
  });

  it('offers labels only in a project that has them', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    expect(wrapper.find('.bulk [data-bulk="labels"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('assigns and unassigns the selected items', async () => {
    const withActor = [
      ...records,
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Ada' } },
    ];
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withActor });
    await selectEverything(wrapper);
    expect((await options(wrapper, 'assignee')).map(([, label]) => label)).toEqual([
      'Unassigned',
      'Ada',
    ]);
    await pick(wrapper, 'assignee', 'Ada');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i1', assignee_actor_id: 'a1' }],
      ['assign', { item_id: 'i2', assignee_actor_id: 'a1' }],
      ['assign', { item_id: 'i3', assignee_actor_id: 'a1' }],
    ]);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await pick(wrapper, 'assignee', 'Unassigned');
    expect(engine.pendingMutations.at(-1)!.args).toEqual({
      item_id: 'i2',
      assignee_actor_id: null,
    });
    wrapper.unmount();
  });

  it('offers cycle and release only in a project that has them', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await selectEverything(wrapper);
    expect(wrapper.find('.bulk [data-bulk="cycle"]').exists()).toBe(false);
    expect(wrapper.find('.bulk [data-bulk="release"]').exists()).toBe(false);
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
    await selectEverything(wrapper);
    expect((await options(wrapper, 'cycle')).map(([, label]) => label)).toEqual([
      'No cycle',
      'Sprint 1',
    ]);
    await pick(wrapper, 'cycle', 'Sprint 1');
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
    await pick(wrapper, 'cycle', 'No cycle');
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
    expect(await options(wrapper, 'release')).toEqual([
      ['', 'No release'],
      ['Unreleased', '1.1'],
      ['Released', '1.0'],
    ]);
    await pick(wrapper, 'release', '1.1');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i2', fields: { release_id: 'r2' } }],
    ]);
    expect(wrapper.get('section[aria-label="Notifications"]').text()).toContain(
      'Added 1 item to 1.1.',
    );
    wrapper.unmount();
  });

  it('moves the selected items to another open project, with Undo', async () => {
    const withProjects = [
      ...records,
      { kind: 'project', record: { id: 'p2', key: 'OPS', name: 'Operations', archived_at: null } },
      {
        kind: 'project',
        record: { id: 'p3', key: 'OLD', name: 'Old site', archived_at: '2026-01-01T00:00:00Z' },
      },
    ];
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withProjects });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    expect(await options(wrapper, 'move')).toEqual([['', 'Operations']]);
    await pick(wrapper, 'move', 'Operations');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['moveItem', { item_id: 'i1', project_id: 'p2' }],
      ['moveItem', { item_id: 'i2', project_id: 'p2' }],
    ]);
    const toasts = wrapper.get('section[aria-label="Notifications"]');
    expect(toasts.text()).toContain('Moved 2 items to Operations.');
    await toasts.get('button').trigger('click');
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['moveItem', { item_id: 'i1', project_id: 'p1' }],
      ['moveItem', { item_id: 'i2', project_id: 'p1' }],
    ]);
    wrapper.unmount();
  });

  it('offers no Move when there is no other open project', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    expect(wrapper.find('.bulk [data-bulk="move"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('appears with the first selection, announces it, and goes with the last', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(bar(wrapper).exists()).toBe(false);
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    expect(bar(wrapper).attributes('role')).toBe('toolbar');
    expect(bar(wrapper).attributes('aria-label')).toBe('Change several items');
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
    await vi.waitFor(() => expect(live()).toBe('1 item selected. Press F6 for bulk actions.'));
    await box(wrapper, 'WEB-2 Pick font').setValue(false);
    expect(bar(wrapper).exists()).toBe(false);
    wrapper.unmount();
  });

  it('gives each group header a checkbox with the first selection, which selects the group', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const groupBox = (name: string) =>
      wrapper.find(`.group-header input[type="checkbox"][aria-label="${name}"]`);
    expect(wrapper.find('.group-header input').exists()).toBe(false);

    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    const todo = groupBox('Select all 2 items in To do');
    expect((todo.element as HTMLInputElement).indeterminate).toBe(true);
    expect((todo.element as HTMLInputElement).checked).toBe(false);
    // The folded Done group can be selected whole too.
    expect(groupBox('Select all 1 item in Done').exists()).toBe(true);

    await todo.setValue(true);
    expect(wrapper.get('.bulk .count').text()).toBe('2 selected');
    expect((todo.element as HTMLInputElement).indeterminate).toBe(false);
    expect((todo.element as HTMLInputElement).checked).toBe(true);

    // Clearing the last selected group takes the checkboxes away; focus goes to the group.
    (todo.element as HTMLElement).focus();
    await todo.setValue(false);
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
    expect(wrapper.find('.group-header input').exists()).toBe(false);
    expect(document.activeElement?.classList.contains('group-toggle')).toBe(true);
    expect(document.activeElement?.textContent).toContain('To do');
    wrapper.unmount();
  });

  it('moves to the bar with F6 and back with Shift+F6, and Escape clears the selection', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const row = box(wrapper, 'WEB-2 Pick font');
    await row.setValue(true);
    (row.element as HTMLElement).focus();
    const key = (key: string, shiftKey = false) =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
      );
    key('F6');
    await flush();
    expect(document.activeElement).toBe(selectAll(wrapper).element);
    key('F6', true);
    await flush();
    expect(document.activeElement).toBe(row.element);
    key('F6');
    await flush();
    key('Escape');
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
    expect(document.activeElement).toBe(row.element);
    wrapper.unmount();
  });

  it('X selects the focused row, and Shift+arrows extend the selection', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const title = (name: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === name)!;
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
    const checked = () =>
      wrapper
        .findAll('.item-list li.row input.select')
        .filter((b) => (b.element as HTMLInputElement).checked)
        .map((b) => b.attributes('aria-label'));

    (title('Write copy').element as HTMLElement).focus();
    await title('Write copy').trigger('keydown', { key: 'x' });
    await flush();
    expect(checked()).toEqual(['Select WEB-1 Write copy']);
    expect(bar(wrapper).exists()).toBe(true);

    await title('Write copy').trigger('keydown', { key: 'ArrowDown', shiftKey: true });
    await flush();
    expect(document.activeElement).toBe(title('Pick font').element);
    expect(checked()).toEqual(['Select WEB-1 Write copy', 'Select WEB-2 Pick font']);
    await vi.waitFor(() => expect(live()).toBe('2 selected'));

    await title('Pick font').trigger('keydown', { key: 'x' });
    await flush();
    expect(checked()).toEqual(['Select WEB-1 Write copy']);
    await title('Write copy').trigger('keydown', { key: 'x' });
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
    wrapper.unmount();
  });

  it('S, A, P and Shift+M on a row open the picker for the selection, or for that row alone', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const title = (name: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === name)!;
    const expanded = (field: string) =>
      wrapper.get(`.bulk [data-bulk="${field}"] .mb-picker__trigger`).attributes('aria-expanded');
    const checked = () =>
      wrapper
        .findAll('.item-list li.row input.select')
        .filter((b) => (b.element as HTMLInputElement).checked)
        .map((b) => b.attributes('aria-label'));

    // Nothing selected: the focused row is selected, and the status picker opens for it.
    (title('Pick font').element as HTMLElement).focus();
    await title('Pick font').trigger('keydown', { key: 's' });
    await flush();
    expect(checked()).toEqual(['Select WEB-2 Pick font']);
    expect(expanded('status')).toBe('true');
    const done = wrapper
      .get('.bulk [data-bulk="status"]')
      .findAll('[role="option"]')
      .find((o) => o.get('.mb-picker__label').text() === 'Done')!;
    await done.trigger('click');
    await flush();
    expect(engine.pendingMutations).toMatchObject([
      { name: 'setStatus', args: { item_id: 'i2', status_id: 's2' } },
    ]);
    // As with the bar, the change clears the selection.
    expect(checked()).toEqual([]);

    // With a selection, the key acts on it, from any row; the selection stays as it is.
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await title('Write tests').trigger('keydown', { key: 'p' });
    await flush();
    expect(expanded('priority')).toBe('true');
    expect(checked()).toEqual(['Select WEB-1 Write copy']);
    await wrapper
      .get('.bulk [data-bulk="priority"] .mb-picker__trigger')
      .trigger('keydown', { key: 'Escape' });
    await flush();

    await title('Write copy').trigger('keydown', { key: 'a' });
    await flush();
    expect(expanded('assignee')).toBe('true');

    // Nothing to move to (no other project): the key does nothing.
    await title('Write copy').trigger('keydown', { key: 'M', shiftKey: true });
    await flush();
    expect(wrapper.find('.bulk [data-bulk="move"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('I assigns the focused row, or the selection, to the person signed in', async () => {
    const withActor = [
      ...records,
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Ada' } },
    ];
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB',
      records: withActor,
      account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'x' } as never,
    });
    const title = (name: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === name)!;
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

    (title('Pick font').element as HTMLElement).focus();
    await title('Pick font').trigger('keydown', { key: 'i' });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i2', assignee_actor_id: 'a1' }],
    ]);
    await vi.waitFor(() => expect(live()).toBe('Assigned 1 item to Ada.'));
    expect(bar(wrapper).exists()).toBe(false);

    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await title('Write copy').trigger('keydown', { key: 'i' });
    await flush();
    expect(engine.pendingMutations.slice(1).map((m) => m.args)).toEqual([
      { item_id: 'i1', assignee_actor_id: 'a1' },
      { item_id: 'i3', assignee_actor_id: 'a1' },
    ]);
    wrapper.unmount();
  });

  it('Backspace archives the focused row, or the selection, and Undo restores it', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const titles = () => wrapper.findAll('.item-list a.title').map((a) => a.text());
    const title = (name: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === name)!;
    const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;
    const before = titles();
    const at = before.indexOf('Pick font');

    (title('Pick font').element as HTMLElement).focus();
    await title('Pick font').trigger('keydown', { key: 'Backspace' });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['archiveItem', { item_id: 'i2' }],
    ]);
    expect(titles()).toEqual(before.filter((name) => name !== 'Pick font'));
    await vi.waitFor(() => expect(live()).toBe('Archived 1 item.'));
    // Focus moves on to the row that took its place.
    expect(document.activeElement?.closest('[data-item-id]')?.textContent).toContain(
      before[at + 1] ?? before[at - 1],
    );

    await wrapper.vm.$nextTick();
    const undoButton = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.trim().startsWith('Undo'),
    );
    undoButton!.click();
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'unarchiveItem',
      args: { item_id: 'i2' },
    });
    expect(titles()).toEqual(before);

    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await title('Write copy').trigger('keydown', { key: 'Backspace' });
    await flush();
    expect(engine.pendingMutations.slice(2).map((m) => [m.name, m.args])).toEqual([
      ['archiveItem', { item_id: 'i1' }],
      ['archiveItem', { item_id: 'i3' }],
    ]);
    expect(titles()).toEqual(['Pick font']);
    wrapper.unmount();
  });

  it('E renames the focused row in a dialog, and Undo puts the title back', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const title = (name: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === name);
    (title('Pick font')!.element as HTMLElement).focus();
    await title('Pick font')!.trigger('keydown', { key: 'e' });
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Rename WEB-2');
    const field = dialog.get('input');
    expect((field.element as HTMLInputElement).value).toBe('Pick font');

    await field.setValue('  ');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(dialog.text()).toContain('Enter a title.');
    expect(engine.pendingMutations).toEqual([]);

    await field.setValue('Pick a font');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['updateItemFields', { item_id: 'i2', fields: { title: 'Pick a font' } }],
    ]);
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    expect(title('Pick a font')).toBeDefined();

    [...document.querySelectorAll('button')]
      .find((b) => b.textContent?.trim().startsWith('Undo'))!
      .click();
    await flush();
    expect(engine.pendingMutations.at(-1)?.args).toEqual({
      item_id: 'i2',
      fields: { title: 'Pick font' },
    });
    wrapper.unmount();
  });

  it('D sets or removes the due date of the focused row, and checks it against the start', async () => {
    const withStart = records.map((r) =>
      r.kind === 'item' && r.record.id === 'i2'
        ? { ...r, record: { ...r.record, start_on: '2027-01-10', due_on: '2027-01-20' } }
        : r,
    );
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records: withStart });
    const title = (name: string) =>
      wrapper.findAll('.item-list a.title').find((a) => a.text() === name)!;
    const openDialog = async () => {
      (title('Pick font').element as HTMLElement).focus();
      await title('Pick font').trigger('keydown', { key: 'd' });
      await flush();
      return wrapper.get('dialog[open]');
    };
    let dialog = await openDialog();
    expect(dialog.get('h2').text()).toBe('Due date of WEB-2');
    const field = dialog.get('input[type="date"]');
    expect((field.element as HTMLInputElement).value).toBe('2027-01-20');

    await field.setValue('2027-01-05');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(dialog.text()).toContain("The due date can't be before the start date.");
    expect(engine.pendingMutations).toEqual([]);

    await field.setValue('2027-01-15');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(wrapper.find('dialog[open]').exists()).toBe(false);

    dialog = await openDialog();
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Remove due date')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { item_id: 'i2', fields: { due_on: '2027-01-15' } },
      { item_id: 'i2', fields: { due_on: null } },
    ]);
    wrapper.unmount();
  });

  it('leaves I alone without a signed-in account', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    const link = wrapper.findAll('.item-list a.title')[0]!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 'i' });
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    expect(bar(wrapper).exists()).toBe(false);
    wrapper.unmount();
  });

  it('leaves S alone with single-key shortcuts off', async () => {
    singleKeyShortcuts.value = false;
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const link = wrapper.findAll('.item-list a.title')[0]!;
    (link.element as HTMLElement).focus();
    await link.trigger('keydown', { key: 's' });
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
    wrapper.unmount();
    singleKeyShortcuts.value = true;
  });

  it('leaves Ctrl+A alone in a text field', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const input = document.createElement('input');
    wrapper.element.appendChild(input);
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await flush();
    expect(bar(wrapper).exists()).toBe(false);
    input.remove();
    wrapper.unmount();
  });
});
