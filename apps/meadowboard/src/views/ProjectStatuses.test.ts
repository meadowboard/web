import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', null, 'todo', 0],
      ['s2', null, 'Ready', 'todo', 1],
      ['s3', null, 'Doing', 'in_progress', 2],
      ['s4', 'status.done', null, 'done', 3],
    ] as const
  ).map(([id, name_key, name, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name, category, position, version: 1 },
  })),
  {
    kind: 'item',
    record: { id: 'i1', project_id: 'p1', title: 'Fix', status_id: 's1', version: 3 },
  },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const open = () => mountApp({ path: '/projects/WEB/settings', records });
const section = (wrapper: Wrapper) =>
  wrapper.findAll('section').find((s) => s.find('h2').text() === 'Statuses')!;
const rows = (wrapper: Wrapper) =>
  section(wrapper)
    .findAll('li[data-status-id]')
    .map((li) => li.get('.name').text().replace(/\s+/g, ' '));

async function menu(wrapper: Wrapper, statusId: string) {
  const row = section(wrapper).get(`[data-status-id="${statusId}"]`);
  await row.get('[aria-haspopup="menu"]').trigger('click');
  await flush();
  return row.findAll('[role="menuitem"]');
}

async function choose(wrapper: Wrapper, statusId: string, label: string) {
  const items = await menu(wrapper, statusId);
  await items.find((i) => i.text() === label)!.trigger('click');
  await flush();
}

describe('Project statuses', () => {
  it('lists statuses in order with their categories, without repeating a name', async () => {
    const { wrapper } = await open();
    // A default status is named after its category, so the category isn't written out twice.
    expect(rows(wrapper)).toEqual(['To do', 'Ready To do', 'Doing In progress', 'Done']);
    const glyphs = section(wrapper)
      .findAll('li[data-status-id] .status-glyph')
      .map((g) => g.classes().find((c) => c.startsWith('status-glyph--')));
    expect(glyphs).toEqual([
      'status-glyph--todo',
      'status-glyph--todo',
      'status-glyph--in_progress',
      'status-glyph--done',
    ]);
    wrapper.unmount();
  });

  it('offers moves that apply, and Delete only when the category keeps another status', async () => {
    const { wrapper } = await open();
    expect((await menu(wrapper, 's1')).map((i) => i.text())).toEqual([
      'Edit',
      'Move down',
      'Delete',
    ]);
    expect((await menu(wrapper, 's4')).map((i) => i.text())).toEqual(['Edit', 'Move up']);
    wrapper.unmount();
  });

  it('moves a status down with updateStatus and keeps focus on its actions', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 's1', 'Move down');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateStatus',
      args: { status_id: 's1', fields: { after_status_id: 's2' } },
    });
    expect(rows(wrapper)[0]).toBe('Ready To do');
    expect(document.activeElement).toBe(
      section(wrapper).get('[data-status-id="s1"] [aria-haspopup="menu"]').element,
    );
    wrapper.unmount();
  });

  it('creates a status with a category', async () => {
    const { wrapper, engine } = await open();
    await section(wrapper)
      .findAll('button')
      .find((b) => b.text() === 'New status')!
      .trigger('click');
    await flush();
    await wrapper.get('dialog[open] input').setValue(' Review ');
    await wrapper.get('dialog[open] select').setValue('in_progress');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createStatus',
      args: { project_id: 'p1', name: 'Review', category: 'in_progress' },
    });
    expect(rows(wrapper).at(-1)).toBe('Review In progress');
    wrapper.unmount();
  });

  it('creates a status with an item limit, and refuses a limit out of range', async () => {
    const { wrapper, engine } = await open();
    await section(wrapper)
      .findAll('button')
      .find((b) => b.text() === 'New status')!
      .trigger('click');
    await flush();
    const [name, limit] = wrapper.findAll('dialog[open] input');
    await name!.setValue('Review');
    await limit!.setValue('0');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain(
      'Enter a whole number from 1 to 999, or leave it empty.',
    );
    expect(document.activeElement).toBe(limit!.element);
    expect(engine.pendingMutations).toEqual([]);

    await limit!.setValue(' 3 ');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createStatus',
      args: { project_id: 'p1', name: 'Review', category: 'todo', wip_limit: 3 },
    });
    expect(rows(wrapper).at(-1)).toBe('Review To do Limit 3 items');
    wrapper.unmount();
  });

  it('changes and removes the item limit of a status', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 's3', 'Edit');
    const limit = wrapper.findAll('dialog[open] input')[1]!;
    expect((limit.element as HTMLInputElement).value).toBe('');
    await limit.setValue('2');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateStatus',
      args: { status_id: 's3', fields: { wip_limit: 2 } },
    });
    expect(rows(wrapper)[2]).toBe('Doing In progress Limit 2 items');

    await choose(wrapper, 's3', 'Edit');
    const again = wrapper.findAll('dialog[open] input')[1]!;
    expect((again.element as HTMLInputElement).value).toBe('2');
    await again.setValue('');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[1]).toMatchObject({
      name: 'updateStatus',
      args: { status_id: 's3', fields: { wip_limit: null } },
    });
    expect(rows(wrapper)[2]).toBe('Doing In progress');
    wrapper.unmount();
  });

  it("renames a default status, and refuses to change the last status of a category's category", async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 's4', 'Edit');
    const input = wrapper.get('dialog[open] input');
    expect((input.element as HTMLInputElement).value).toBe('Done');
    await wrapper.get('dialog[open] select').setValue('cancelled');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain(
      "This is the only Done status, so its category can't change.",
    );
    expect(engine.pendingMutations).toEqual([]);

    await wrapper.get('dialog[open] select').setValue('done');
    await input.setValue('Shipped');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'updateStatus',
      args: { status_id: 's4', fields: { name: 'Shipped' } },
    });
    expect(rows(wrapper).at(-1)).toBe('Shipped Done');
    wrapper.unmount();
  });

  it('rejects a name another status shows', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 's2', 'Edit');
    await wrapper.get('dialog[open] input').setValue('To do');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain(
      'This project already has a status called To do.',
    );
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('deletes a status, moving its items to the chosen replacement', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 's1', 'Delete');
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Delete the status To do?');
    const select = dialog.get('select');
    expect((select.element as HTMLSelectElement).value).toBe('s2');
    await select.setValue('s3');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Delete status')!
      .trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'deleteStatus',
      args: { status_id: 's1', replacement_status_id: 's3' },
    });
    expect(rows(wrapper)).toEqual(['Ready To do', 'Doing In progress', 'Done']);
    expect(engine.get('item', 'i1')).toMatchObject({ status_id: 's3', version: 3 });
    wrapper.unmount();
  });

  it('shows statuses without actions for an archived project', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/settings',
      records: records.map((r) =>
        r.kind === 'project'
          ? { ...r, record: { ...r.record, archived_at: '2026-01-01T00:00:00Z' } }
          : r,
      ),
    });
    expect(rows(wrapper)).toHaveLength(4);
    expect(section(wrapper).find('[aria-haspopup="menu"]').exists()).toBe(false);
    expect(section(wrapper).find('[data-status-new]').exists()).toBe(false);
    wrapper.unmount();
  });
});
