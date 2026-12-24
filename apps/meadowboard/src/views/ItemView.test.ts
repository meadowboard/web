import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

// Pages left mounted by a test would still take the next test's keys.
enableAutoUnmount(afterEach);

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', null, 'todo', 0],
      ['s2', null, 'Doing', 'in_progress', 1],
    ] as const
  ).map(([id, name_key, name, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name, category, position },
  })),
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Alex' } },
  { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Bot' } },
  {
    kind: 'comment',
    record: {
      id: 'c2',
      item_id: 'i1',
      author_actor_id: 'a2',
      body_md: 'Later',
      created_at: '2026-11-30T10:00:00Z',
    },
  },
  {
    kind: 'comment',
    record: {
      id: 'c1',
      item_id: 'i1',
      author_actor_id: 'a1',
      body_md: 'Earlier',
      created_at: '2026-11-30T09:00:00Z',
    },
  },
  { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Zebra', color: 'gray' } },
  {
    kind: 'label',
    record: { id: 'l2', project_id: 'p1', name: 'Apple', color: 'red', description: 'Fruit' },
  },
  { kind: 'label', record: { id: 'l3', project_id: 'p2', name: 'Other', color: 'blue' } },
  {
    kind: 'item',
    record: {
      id: 'i1',
      label_ids: ['l1'],
      project_id: 'p1',
      number: 7,
      title: 'Write copy',
      body_md: 'First draft',
      status_id: 's1',
      rank: 'a',
      priority: 2,
      version: 4,
    },
  },
];

const open = (path = '/projects/WEB/items/i1') => mountApp({ path, records });

type Wrapper = Awaited<ReturnType<typeof open>>['wrapper'];

/** Chooses an entry from the item's More menu. */
async function more(wrapper: Wrapper, label: string) {
  await wrapper.get('.top-bar [aria-haspopup="menu"]').trigger('click');
  await flush();
  const entry = wrapper
    .get('.top-bar')
    .findAll('[role="menuitem"]')
    .find((o) => o.find('.mb-menu-button__label').text() === label);
  if (!entry) throw new Error(`No menu item ${label}`);
  await entry.trigger('click');
  await flush();
}

const pickerOf = (wrapper: Wrapper, name: string) => {
  const picker = wrapper
    .findAll('.properties .mb-picker')
    .find((p) => p.get('.mb-picker__trigger .mb-visually-hidden').text() === name);
  if (!picker) throw new Error(`No picker ${name}`);
  return picker;
};

/** Opens a property picker and returns its options as [group, label, description]. */
async function openPicker(wrapper: Wrapper, name: string) {
  const picker = pickerOf(wrapper, name);
  if (picker.get('.mb-picker__trigger').attributes('aria-expanded') !== 'true')
    await picker.get('.mb-picker__trigger').trigger('click');
  await flush();
  return pickerOf(wrapper, name)
    .findAll('[role="option"]')
    .map((o) => [
      o.element.closest('[role="group"]')?.querySelector('.mb-picker__group-label')?.textContent ??
        '',
      o.get('.mb-picker__label').text(),
      o.find('.mb-picker__description').exists() ? o.get('.mb-picker__description').text() : '',
    ]);
}

/** Opens a property picker and clicks an option by its label. */
async function choose(wrapper: Wrapper, name: string, label: string) {
  await openPicker(wrapper, name);
  const option = pickerOf(wrapper, name)
    .findAll('[role="option"]')
    .find((o) => o.get('.mb-picker__label').text() === label);
  if (!option) throw new Error(`No option ${label} in ${name}`);
  await option.trigger('click');
  await flush();
}

/** The value a property's button shows, without its hidden name. */
const shown = (wrapper: Wrapper, name: string) =>
  pickerOf(wrapper, name)
    .get('.mb-picker__trigger')
    .text()
    .replace(name, '')
    .replace(/\s+/g, ' ')
    .trim();

const menuLabels = async (wrapper: Wrapper) => {
  await wrapper.get('.top-bar [aria-haspopup="menu"]').trigger('click');
  await flush();
  return wrapper
    .get('.top-bar')
    .findAll('[role="menuitem"]')
    .map((o) => o.text());
};

describe('ItemView', () => {
  it('says under the title which open items block it', async () => {
    const blocker = (id: string, number: number, status_id: string) => ({
      kind: 'item',
      record: { id, project_id: 'p1', number, title: id, status_id, rank: id, version: 1 },
    });
    const done = {
      kind: 'status',
      record: {
        id: 's9',
        project_id: 'p1',
        name_key: 'status.done',
        category: 'done',
        position: 9,
      },
    };
    const blocks = (from: string) => ({
      kind: 'item_link',
      record: { id: `${from}|i1|blocks`, from_item_id: from, to_item_id: 'i1', kind: 'blocks' },
    });
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [
        ...records,
        done,
        blocker('b1', 9, 's1'),
        blocker('b2', 3, 's2'),
        blocker('b3', 4, 's9'),
        blocks('b1'),
        blocks('b2'),
        blocks('b3'),
      ],
    });
    expect(wrapper.get('.top-bar + .blocked').text()).toBe('Blocked by WEB-3 and WEB-9');
    wrapper.unmount();
  });

  it('shows the item with its id, status and priority', async () => {
    const { wrapper } = await open();
    expect(wrapper.get('h1').text()).toBe('Write copy');
    expect(wrapper.get('[aria-current="page"]').text()).toBe('WEB-7');
    // The heading is the title, and a button in it starts editing.
    expect(wrapper.get('h1 button').text()).toBe('Write copy');
    expect(wrapper.find('h1 textarea').exists()).toBe(false);
    // The description is read as rendered Markdown until someone edits it.
    expect(wrapper.get('.item-description .prose').text()).toBe('First draft');
    expect(wrapper.find('.item-description textarea').exists()).toBe(false);
    expect(shown(wrapper, 'Status')).toBe('To do');
    expect(shown(wrapper, 'Priority')).toBe('High');
    expect((await openPicker(wrapper, 'Status')).map(([, label]) => label)).toEqual([
      'To do',
      'Doing',
    ]);
    expect(document.title).toBe('Write copy · Meadowboard');
  });

  it('edits the title in place and saves it on Enter, with the confirmed version as base', async () => {
    const { wrapper, engine } = await open();
    await wrapper.get('h1 button').trigger('click');
    await flush();
    const field = wrapper.get('h1 textarea');
    expect(document.activeElement).toBe(field.element);
    await field.setValue('  Write the copy ');
    await field.trigger('keydown', { key: 'Enter' });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      [
        'updateItemFields',
        { item_id: 'i1', fields: { title: 'Write the copy' } },
        { item_version: 4 },
      ],
    ]);
    expect(wrapper.find('h1 textarea').exists()).toBe(false);
    expect(wrapper.get('h1').text()).toBe('Write the copy');
    expect(document.activeElement).toBe(wrapper.get('h1 button').element);
  });

  it('saves the title when the field is left, and puts it back on Escape', async () => {
    const { wrapper, engine } = await open();
    await wrapper.get('h1 button').trigger('click');
    await flush();
    await wrapper.get('h1 textarea').setValue('Draft');
    await wrapper.get('h1 textarea').trigger('keydown', { key: 'Escape' });
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    expect(wrapper.get('h1').text()).toBe('Write copy');
    await wrapper.get('h1 button').trigger('click');
    await flush();
    await wrapper.get('h1 textarea').setValue('Left behind');
    await wrapper.get('h1 textarea').trigger('blur');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { item_id: 'i1', fields: { title: 'Left behind' } },
    ]);
  });

  it('refuses an empty title', async () => {
    const { wrapper, engine } = await open();
    await wrapper.get('h1 button').trigger('click');
    await flush();
    await wrapper.get('h1 textarea').setValue(' ');
    await wrapper.get('h1 textarea').trigger('keydown', { key: 'Enter' });
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    const field = wrapper.get('h1 textarea');
    expect(field.attributes('aria-invalid')).toBe('true');
    expect(wrapper.get(`#${field.attributes('aria-describedby')}`).text()).toBe('Enter a title.');
  });

  it('edits the description in place and saves it', async () => {
    const { wrapper, engine } = await open();
    const button = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!;
    await button('Edit description').trigger('click');
    await flush();
    const field = wrapper.get('.item-description textarea');
    expect(document.activeElement).toBe(field.element);
    expect((field.element as HTMLTextAreaElement).value).toBe('First draft');
    await field.setValue('Second draft');
    await field.trigger('keydown', { key: 'Enter', ctrlKey: true });
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      [
        'updateItemFields',
        { item_id: 'i1', fields: { body_md: 'Second draft' } },
        { item_version: 4 },
      ],
    ]);
    expect(wrapper.find('.item-description textarea').exists()).toBe(false);
    expect(document.activeElement).toBe(button('Edit description').element);
  });

  it('cancels a description edit, and Escape leaves typed text alone', async () => {
    const { wrapper, engine } = await open();
    const button = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!;
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    await flush();
    const field = wrapper.get('.item-description textarea');
    expect(document.activeElement).toBe(field.element);
    await field.setValue('Typed');
    await field.trigger('keydown', { key: 'Escape' });
    await flush();
    expect(wrapper.find('.item-description textarea').exists()).toBe(true);
    await button('Cancel').trigger('click');
    await flush();
    expect(wrapper.find('.item-description textarea').exists()).toBe(false);
    expect(wrapper.get('.item-description .prose').text()).toBe('First draft');
    expect(engine.pendingMutations).toEqual([]);
  });

  it('says who changed the description while it was being edited, and shows their version', async () => {
    const { wrapper, engine } = await open();
    const button = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!;
    await button('Edit description').trigger('click');
    await flush();
    const field = wrapper.get('.item-description textarea');
    await field.setValue('My draft');
    expect(wrapper.find('.meanwhile').exists()).toBe(false);
    await engine.applyEvents([
      {
        seq: 50,
        id: 'e50',
        type: 'item.updated',
        schema_version: 1,
        workspace_id: 'w',
        occurred_at: '2026-12-19T10:00:00Z',
        actor: { id: 'a2', kind: 'agent' },
        subject: { kind: 'item', id: 'i1', project_id: 'p1' },
        payload: { changes: { body_md: { from: 'First draft', to: 'Their draft' } } },
      },
    ]);
    await flush();
    expect(wrapper.get('.meanwhile p').text()).toBe(
      'Bot edited this description while you were typing.',
    );
    // What was typed stays.
    expect((field.element as HTMLTextAreaElement).value).toBe('My draft');
    const show = button('Show their version');
    expect(show.attributes('aria-expanded')).toBe('false');
    expect(wrapper.get('.theirs').isVisible()).toBe(false);
    await show.trigger('click');
    expect(show.attributes('aria-expanded')).toBe('true');
    expect(wrapper.get(`#${show.attributes('aria-controls')}`).text()).toBe('Their draft');
    await button('Cancel').trigger('click');
    await flush();
    await button('Edit description').trigger('click');
    await flush();
    expect(wrapper.find('.meanwhile').exists()).toBe(false);
  });

  it('offers to add a description when there is none', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records.map((r) =>
        r.kind === 'item' ? { ...r, record: { ...r.record, body_md: '' } } : r,
      ),
    });
    expect(wrapper.find('.item-description .prose').exists()).toBe(false);
    expect(wrapper.get('.item-description button').text()).toBe('Add a description');
    wrapper.unmount();
  });

  it('puts the cursor at the end of the title on E', async () => {
    const { wrapper } = await open();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    await flush();
    const field = wrapper.get('h1 textarea').element as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(field.value.length);
    // In the field, E is just a letter.
    const typed = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
    field.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
  });

  it('changes status and priority with their pickers', async () => {
    const { wrapper, engine } = await open();
    await choose(wrapper, 'Status', 'Doing');
    await choose(wrapper, 'Priority', 'Low');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setStatus', { item_id: 'i1', status_id: 's2' }],
      ['updateItemFields', { item_id: 'i1', fields: { priority: 4 } }],
    ]);
    expect(shown(wrapper, 'Status')).toBe('Doing');
    expect(shown(wrapper, 'Priority')).toBe('Low');
  });

  it('opens the status, assignee, priority and label pickers with S, A, P and L', async () => {
    const { wrapper } = await open();
    for (const [key, name] of [
      ['s', 'Status'],
      ['a', 'Assignee'],
      ['p', 'Priority'],
      ['l', 'Labels'],
    ] as const) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await flush();
      const picker = pickerOf(wrapper, name);
      expect(picker.get('.mb-picker__trigger').attributes('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(picker.get('[role="combobox"]').element);
      picker
        .get('[role="combobox"]')
        .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await flush();
    }
  });

  it("offers the project's labels sorted by name and toggles them", async () => {
    const { wrapper, engine } = await open();
    expect(shown(wrapper, 'Labels')).toBe('Zebra');
    // A label's description shows under its name, so people pick the right one.
    expect((await openPicker(wrapper, 'Labels')).map(([, label, about]) => [label, about])).toEqual(
      [
        ['Apple', 'Fruit'],
        ['Zebra', ''],
      ],
    );
    await choose(wrapper, 'Labels', 'Apple');
    await choose(wrapper, 'Labels', 'Zebra');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['addLabel', { item_id: 'i1', label_id: 'l2' }],
      ['removeLabel', { item_id: 'i1', label_id: 'l1' }],
    ]);
    expect(shown(wrapper, 'Labels')).toBe('Apple');
  });

  it('lists the labels of a group under its name, never the group, and keeps one per group', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [
        ...records,
        { kind: 'label', record: { id: 'g1', project_id: 'p1', name: 'Platform', color: 'blue' } },
        {
          kind: 'label',
          record: { id: 'l4', project_id: 'p1', name: 'iOS', color: 'gray', parent_label_id: 'g1' },
        },
        {
          kind: 'label',
          record: {
            id: 'l5',
            project_id: 'p1',
            name: 'Android',
            color: 'gray',
            parent_label_id: 'g1',
          },
        },
      ],
    });
    expect((await openPicker(wrapper, 'Labels')).map(([group, label]) => [group, label])).toEqual([
      ['', 'Apple'],
      ['', 'Zebra'],
      ['Platform', 'Android'],
      ['Platform', 'iOS'],
    ]);
    await choose(wrapper, 'Labels', 'iOS');
    await choose(wrapper, 'Labels', 'Android');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['addLabel', { item_id: 'i1', label_id: 'l4' }],
      ['addLabel', { item_id: 'i1', label_id: 'l5' }],
    ]);
    expect(shown(wrapper, 'Labels')).toBe('Android Zebra');
  });

  it('lists comments oldest first, marks agents, and adds one', async () => {
    const { wrapper, engine } = await open();
    const meta = () => wrapper.findAll('.comment header').map((h) => h.text().replace(/\s+/g, ' '));
    expect(wrapper.findAll('.comment .body').map((b) => b.text())).toEqual(['Earlier', 'Later']);
    expect(meta()[1]).toMatch(/^Bot Agent /);
    await wrapper.get('.new textarea').setValue('Looks good');
    await wrapper.get('.new').trigger('submit');
    await flush();
    const [mutation] = engine.pendingMutations;
    expect(mutation).toMatchObject({
      name: 'addComment',
      args: { item_id: 'i1', body_md: 'Looks good' },
    });
    expect(wrapper.findAll('.comment .body').map((b) => b.text())).toEqual([
      'Earlier',
      'Later',
      'Looks good',
    ]);
    expect(meta()[2]).toBe('You Sending…');
    expect((wrapper.get('.new textarea').element as HTMLTextAreaElement).value).toBe('');
  });

  it('refuses an empty comment', async () => {
    const { wrapper, engine } = await open();
    await wrapper.get('.new textarea').setValue('   ');
    await wrapper.get('.new').trigger('submit');
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    expect(wrapper.get('.new textarea').attributes('aria-invalid')).toBe('true');
  });

  it('assigns people and agents, grouped and sorted, and unassigns', async () => {
    const { wrapper, engine } = await open();
    expect(shown(wrapper, 'Assignee')).toBe('Unassigned');
    expect(await openPicker(wrapper, 'Assignee')).toEqual([
      ['', 'Unassigned', ''],
      ['People', 'Alex', ''],
      ['Agents', 'Bot', ''],
    ]);
    await choose(wrapper, 'Assignee', 'Bot');
    expect(shown(wrapper, 'Assignee')).toBe('Bot');
    await choose(wrapper, 'Assignee', 'Unassigned');
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['assign', { item_id: 'i1', assignee_actor_id: 'a2' }, { item_version: 4 }],
      ['assign', { item_id: 'i1', assignee_actor_id: null }, { item_version: 4 }],
    ]);
  });

  it('deletes the item after confirmation and returns to the list', async () => {
    const { wrapper, engine, router } = await open();
    await more(wrapper, 'Delete item');
    expect(wrapper.get('dialog[open] h2').text()).toBe('Delete “Write copy”?');
    expect(engine.pendingMutations).toEqual([]);
    await wrapper
      .findAll('dialog[open] button')
      .find((b) => b.text() === 'Delete item')!
      .trigger('click');
    await flush();
    await vi.waitUntil(() => router.currentRoute.value.name === 'project');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['deleteItem', { item_id: 'i1' }, { item_version: 4 }],
    ]);
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB');
    expect(wrapper.text()).not.toContain('Write copy');
  });

  it('archives the item, keeps the page with a note, and restores it', async () => {
    const { wrapper, engine } = await open();
    await more(wrapper, 'Archive item');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['archiveItem', { item_id: 'i1' }, { item_version: 4 }],
    ]);
    expect(wrapper.get('.archived-note').text()).toContain(
      'This item is archived, so lists leave it out.',
    );
    // Restore from the More menu, archive again, then restore from the note's button.
    await more(wrapper, 'Restore item');
    expect(wrapper.find('.archived-note').exists()).toBe(false);
    await more(wrapper, 'Archive item');
    await wrapper.get('.archived-note button').trigger('click');
    await flush();
    expect(engine.pendingMutations.map((m) => m.name)).toEqual([
      'archiveItem',
      'unarchiveItem',
      'archiveItem',
      'unarchiveItem',
    ]);
    expect(wrapper.find('.archived-note').exists()).toBe(false);
  });

  it('shows labels in the list', async () => {
    const { wrapper } = await open('/projects/WEB');
    expect(wrapper.get('.item-list .labels ul').attributes('aria-label')).toBe('Labels');
    expect(wrapper.findAll('.item-list .labels li').map((li) => li.text())).toEqual(['Zebra']);
  });

  it.each([['/projects/WEB/items/missing'], ['/projects/API/items/i1']])(
    'shows not found for %s',
    async (path) => {
      const { wrapper } = await open(path);
      expect(wrapper.get('h1').text()).toBe('Page not found');
    },
  );

  it('is linked from the list', async () => {
    const { wrapper, router } = await open('/projects/WEB');
    await wrapper.get('.item-list a.title').trigger('click');
    await flush();
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/items/i1');
  });
});

describe('ItemView cycles', () => {
  const cycle = (id: string, project_id: string, name: string, starts_on: string) => ({
    kind: 'cycle',
    record: { id, project_id, name, starts_on, ends_on: starts_on, version: 1 },
  });

  it("offers the project's cycles by date, sets one and clears it", async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [
        ...records,
        cycle('c2', 'p1', 'Later', '2026-12-20'),
        cycle('c1', 'p1', 'Sooner', '2026-12-01'),
        cycle('c3', 'p2', 'Other project', '2026-12-01'),
      ],
    });
    expect(shown(wrapper, 'Cycle')).toBe('No cycle');
    expect(await openPicker(wrapper, 'Cycle')).toEqual([
      ['', 'No cycle', ''],
      ['', 'Sooner', 'Dec 1, 2026'],
      ['', 'Later', 'Dec 20, 2026'],
    ]);
    await choose(wrapper, 'Cycle', 'Later');
    expect(shown(wrapper, 'Cycle')).toBe('Later');
    await choose(wrapper, 'Cycle', 'No cycle');
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['updateItemFields', { item_id: 'i1', fields: { cycle_id: 'c2' } }, { item_version: 4 }],
      ['updateItemFields', { item_id: 'i1', fields: { cycle_id: null } }, { item_version: 4 }],
    ]);
    wrapper.unmount();
  });

  it('opens the cycle picker on Shift+C', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [...records, cycle('c1', 'p1', 'Sooner', '2026-12-01')],
    });
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'C', shiftKey: true, bubbles: true, cancelable: true }),
    );
    await flush();
    expect(pickerOf(wrapper, 'Cycle').get('.mb-picker__trigger').attributes('aria-expanded')).toBe(
      'true',
    );
    wrapper.unmount();
  });
});

describe('ItemView releases', () => {
  const release = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    kind: 'release',
    record: {
      id,
      project_id: 'p1',
      name,
      description_md: '',
      starts_on: null,
      target_on: null,
      released_at: null,
      version: 1,
      ...extra,
    },
  });

  it("offers the project's releases, unreleased first, sets one and clears it", async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: [
        ...records,
        release('r2', '1.1', { target_on: '2027-02-01' }),
        release('r1', '1.0', { target_on: '2026-12-20' }),
        release('r0', '0.9', { released_at: '2026-11-02T10:00:00Z' }),
        {
          ...release('rx', 'Other'),
          record: { ...release('rx', 'Other').record, project_id: 'p2' },
        },
      ],
    });
    expect(await openPicker(wrapper, 'Release')).toEqual([
      ['', 'No release', ''],
      ['Unreleased', '1.0', ''],
      ['Unreleased', '1.1', ''],
      ['Released', '0.9', ''],
    ]);
    await choose(wrapper, 'Release', '1.1');
    expect(shown(wrapper, 'Release')).toBe('1.1');
    await choose(wrapper, 'Release', 'No release');
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['updateItemFields', { item_id: 'i1', fields: { release_id: 'r2' } }, { item_version: 4 }],
      ['updateItemFields', { item_id: 'i1', fields: { release_id: null } }, { item_version: 4 }],
    ]);
    wrapper.unmount();
  });
});

describe('ItemView dates and estimate', () => {
  it('sets and clears the start and due days and the estimate', async () => {
    const { wrapper, engine } = await open();
    const start = wrapper.get('input[id$="-start_on"]');
    const due = wrapper.get('input[id$="-due_on"]');
    const estimate = wrapper.get('input[id$="-estimate"]');
    expect(wrapper.get(`label[for="${start.attributes('id')}"]`).text()).toBe('Start');
    expect(wrapper.get(`label[for="${due.attributes('id')}"]`).text()).toBe('Due');
    await start.setValue('2026-12-07');
    await start.trigger('blur');
    await flush();
    expect(due.attributes('min')).toBe('2026-12-07');
    await due.setValue('2026-12-18');
    await due.trigger('keydown', { key: 'Enter' });
    await flush();
    expect(start.attributes('max')).toBe('2026-12-18');
    await estimate.setValue('5');
    await flush();
    await estimate.setValue('');
    await flush();
    vi.useFakeTimers();
    await due.setValue('');
    await vi.advanceTimersByTimeAsync(800);
    vi.useRealTimers();
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { item_id: 'i1', fields: { start_on: '2026-12-07' } },
      { item_id: 'i1', fields: { due_on: '2026-12-18' } },
      { item_id: 'i1', fields: { estimate: 5 } },
      { item_id: 'i1', fields: { estimate: null } },
      { item_id: 'i1', fields: { due_on: null } },
    ]);
    wrapper.unmount();
  });

  it('refuses a due day before the start day and an estimate out of range', async () => {
    const { wrapper, engine } = await open();
    const start = wrapper.get('input[id$="-start_on"]');
    await start.setValue('2026-12-10');
    await start.trigger('blur');
    await flush();
    const due = wrapper.get('input[id$="-due_on"]');
    // Steps on the way while typing a year are not saved.
    await due.setValue('0002-12-01');
    await due.trigger('blur');
    await flush();
    expect(due.attributes('aria-invalid')).toBeUndefined();
    await due.setValue('2026-12-01');
    await due.trigger('blur');
    await flush();
    expect(due.attributes('aria-invalid')).toBe('true');
    const error = wrapper.get(`#${due.attributes('aria-describedby')}`);
    expect(error.text()).toBe("The due date can't be before the start date.");
    const estimate = wrapper.get('input[id$="-estimate"]');
    await estimate.setValue('1001');
    await flush();
    expect(estimate.attributes('aria-invalid')).toBe('true');
    expect(due.attributes('aria-invalid')).toBeUndefined();
    expect(engine.pendingMutations).toHaveLength(1);
    wrapper.unmount();
  });
});

describe('ItemView repeat', () => {
  const withDue = (due_on: string | null) =>
    records.map((r) =>
      r.kind === 'item' && r.record.id === 'i1' ? { ...r, record: { ...r.record, due_on } } : r,
    );
  const frequency = (wrapper: Wrapper) =>
    wrapper.get<HTMLSelectElement>('select[id$="-frequency"]');

  it('stays off until the item has a due date, and says why', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records: withDue(null) });
    const select = frequency(wrapper);
    expect(wrapper.get(`label[for="${select.attributes('id')}"]`).text()).toBe('Repeat');
    expect(select.attributes('disabled')).toBeDefined();
    expect(wrapper.get(`#${select.attributes('aria-describedby')}`).text()).toBe(
      'Set a due date first: the item repeats from it.',
    );
  });

  it('sets a schedule, changes how often, and stops it', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: withDue('2026-12-28'),
    });
    const select = frequency(wrapper);
    expect(select.attributes('disabled')).toBeUndefined();
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      "Doesn't repeat",
      'Daily',
      'Weekly',
      'Monthly',
      'Yearly',
    ]);
    expect(wrapper.find('.interval').exists()).toBe(false);
    await select.setValue('weekly');
    await flush();
    const interval = wrapper.get('.interval');
    expect(interval.attributes('aria-label')).toBe('Weeks between repeats');
    expect((interval.element as HTMLInputElement).value).toBe('1');
    await interval.setValue('2');
    await flush();
    // A value that isn't a whole number of weeks puts the current one back.
    await interval.setValue('0');
    await flush();
    expect((interval.element as HTMLInputElement).value).toBe('2');
    await select.setValue('');
    await flush();
    expect(wrapper.find('.interval').exists()).toBe(false);
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setItemRecurrence', { item_id: 'i1', recurrence: { frequency: 'weekly', interval: 1 } }],
      ['setItemRecurrence', { item_id: 'i1', recurrence: { frequency: 'weekly', interval: 2 } }],
      ['setItemRecurrence', { item_id: 'i1', recurrence: null }],
    ]);
  });
});

describe('ItemView estimate scales', () => {
  const onScale = (scale: string, estimate: number | null) =>
    records.map((r) =>
      r.kind === 'project' && r.record.id === 'p1'
        ? { ...r, record: { ...r.record, estimate_scale: scale } }
        : r.kind === 'item' && r.record.id === 'i1'
          ? { ...r, record: { ...r.record, estimate } }
          : r,
    );

  it('picks t-shirt sizes from a list and keeps an estimate set before the scale changed', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: onScale('tshirt', 40),
    });
    const select = wrapper.get('select[id$="-estimate"]');
    expect(wrapper.get(`label[for="${select.attributes('id')}"]`).text()).toBe('Estimate');
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'Not estimated',
      '40',
      'XS',
      'S',
      'M',
      'L',
      'XL',
      'XXL',
    ]);
    expect((select.element as HTMLSelectElement).value).toBe('40');
    await select.setValue('3');
    await flush();
    await select.setValue('');
    await flush();
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { item_id: 'i1', fields: { estimate: 3 } },
      { item_id: 'i1', fields: { estimate: null } },
    ]);
    wrapper.unmount();
  });

  it('offers Fibonacci numbers and labels hours', async () => {
    const fib = await mountApp({
      path: '/projects/WEB/items/i1',
      records: onScale('fibonacci', 8),
    });
    const select = fib.wrapper.get('select[id$="-estimate"]');
    expect(select.findAll('option').map((o) => o.text())).toEqual([
      'Not estimated',
      '0',
      '1',
      '2',
      '3',
      '5',
      '8',
      '13',
      '21',
      '34',
      '55',
      '89',
    ]);
    expect((select.element as HTMLSelectElement).value).toBe('8');
    fib.wrapper.unmount();

    const hours = await mountApp({
      path: '/projects/WEB/items/i1',
      records: onScale('hours', null),
    });
    const input = hours.wrapper.get('input[id$="-estimate"]');
    expect(hours.wrapper.get(`label[for="${input.attributes('id')}"]`).text()).toBe(
      'Estimate (hours)',
    );
    await input.setValue('12');
    await flush();
    expect(hours.engine.pendingMutations.map((m) => m.args)).toEqual([
      { item_id: 'i1', fields: { estimate: 12 } },
    ]);
    hours.wrapper.unmount();
  });
});

describe('ItemView move to project', () => {
  const withProjects = [
    ...records,
    { kind: 'project', record: { id: 'p3', key: 'OLD', name: 'Old', archived_at: '2026-01-01' } },
    {
      kind: 'status',
      record: {
        id: 's9',
        project_id: 'p2',
        name_key: 'status.todo',
        name: null,
        category: 'todo',
        position: 0,
      },
    },
  ];

  it('duplicates the item through the new item dialog, keeping what it does not show', async () => {
    const copied = records.map((r) =>
      r.record.id === 'i1'
        ? {
            ...r,
            record: {
              ...r.record,
              status_id: 's2',
              assignee_actor_id: 'a1',
              due_on: '2026-12-31',
              confidential: true,
            },
          }
        : r,
    );
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB/items/i1', records: copied });
    await more(wrapper, 'Duplicate…');
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Copy of Write copy');
    expect(dialog.text()).toContain("The copy also keeps the original's parent, release, dates");
    expect((dialog.get('input').element as HTMLInputElement).value).toBe('Write copy');
    expect((dialog.get('textarea').element as HTMLTextAreaElement).value).toBe('First draft');
    await dialog.get('input').setValue('Write copy for the blog');
    await dialog.get('form').trigger('submit');
    await flush();
    const created = engine.pendingMutations.at(-1)!;
    expect(created.name).toBe('createItem');
    expect(created.args).toMatchObject({
      project_id: 'p1',
      title: 'Write copy for the blog',
      body_md: 'First draft',
      status_id: 's2',
      priority: 2,
      assignee_actor_id: 'a1',
      label_ids: ['l1'],
      due_on: '2026-12-31',
      confidential: true,
    });
    expect(created.args.item_id).not.toBe('i1');
    wrapper.unmount();
  });

  it('moves the item to another project and follows it there', async () => {
    const { wrapper, engine, router } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: withProjects,
    });
    await more(wrapper, 'Move to project');
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.get('h2').text()).toBe('Move “Write copy” to another project');
    // Archived projects and the current one are not offered.
    expect(dialog.findAll('option').map((o) => o.text())).toEqual(['API']);
    await dialog.get('form').trigger('submit');
    await flush();
    await vi.waitUntil(() => router.currentRoute.value.fullPath === '/projects/API/items/i1');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args, m.base])).toEqual([
      ['moveItem', { item_id: 'i1', project_id: 'p2' }, { item_version: 4 }],
    ]);
    expect(wrapper.get('h1').text()).toBe('Write copy');
    expect(wrapper.get('[aria-current="page"]').text()).toBe('Not yet numbered');
    expect(engine.get('item', 'i1')).toMatchObject({ status_id: 's9', label_ids: [] });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Moved Write copy to API.',
      ),
    );
    wrapper.unmount();
  });

  it('opens the move on Shift+M, which its menu entry shows', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: withProjects,
    });
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'M', shiftKey: true, bubbles: true, cancelable: true }),
    );
    await flush();
    expect(wrapper.get('dialog[open] h2').text()).toBe('Move “Write copy” to another project');
    wrapper.unmount();

    const again = await mountApp({ path: '/projects/WEB/items/i1', records: withProjects });
    await again.wrapper.get('.top-bar [aria-haspopup="menu"]').trigger('click');
    await flush();
    const entry = again.wrapper
      .findAll('.top-bar [role="menuitem"]')
      .find((o) => o.find('.mb-menu-button__label').text() === 'Move to project')!;
    expect(entry.attributes('aria-keyshortcuts')).toBe('Shift+M');
    again.wrapper.unmount();
  });

  it('offers no move when there is no other open project', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records.filter((r) => !(r.kind === 'project' && r.record.id === 'p2')),
    });
    expect(await menuLabels(wrapper)).toEqual([
      'Copy reference',
      'Copy branch name',
      'Copy link',
      'Duplicate…',
      'Archive item',
      'Delete item',
    ]);
    wrapper.unmount();
  });
});

describe('ItemView history', () => {
  it('shows when and by whom the item was created and last changed', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records.map((r) =>
        r.kind === 'item'
          ? {
              ...r,
              record: {
                ...r.record,
                created_at: '2026-11-30T09:00:00Z',
                updated_at: '2026-12-01T15:30:00Z',
                created_by_actor_id: 'a2',
              },
            }
          : r,
      ),
    });
    const rows = wrapper
      .findAll('.history > div')
      .map((row) => [row.get('dt').text(), row.get('dd').text()]);
    expect(rows).toHaveLength(2);
    expect(rows[0]![0]).toBe('Created');
    expect(rows[0]![1]).toMatch(/^Nov 30, 2026, .+ by Bot$/);
    expect(rows[1]![0]).toBe('Last changed');
    expect(rows[1]![1]).toMatch(/^Dec 1, 2026, /);
    // The byline under the title says the same in relative time.
    expect(wrapper.get('.byline').text()).toMatch(/^Created by Bot .+ ago\s*Updated .+ ago$/);
    wrapper.unmount();
  });

  it('shows nothing before the server has confirmed the item', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i1', records });
    expect(wrapper.find('.history').exists()).toBe(false);
    expect(wrapper.find('.byline').exists()).toBe(false);
    wrapper.unmount();
  });
});

describe('ItemView in an archived project', () => {
  it('shows the item read-only and offers no changes', async () => {
    const archivedRecords = records.map((r) =>
      r.kind === 'project' && r.record.id === 'p1'
        ? { ...r, record: { ...r.record, archived_at: '2026-01-01T00:00:00Z' } }
        : r,
    );
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: archivedRecords,
    });
    expect(wrapper.text()).toContain(
      "This item's project is archived, so the item can't be changed.",
    );
    const main = wrapper.get('main');
    // The title is plain heading text: nothing to click to edit it.
    expect(main.get('h1').text()).toBe('Write copy');
    expect(main.find('h1 button').exists()).toBe(false);
    expect(main.get('.item-description .prose').text()).toBe('First draft');
    expect(main.find('.item-description button').exists()).toBe(false);
    for (const trigger of main.findAll('.properties .mb-picker__trigger')) {
      expect((trigger.element as HTMLButtonElement).disabled).toBe(true);
    }
    for (const box of main.findAll('input[type="checkbox"]')) {
      expect((box.element as HTMLInputElement).disabled).toBe(true);
    }
    // Only buttons outside dialogs are on the page.
    const buttons = main
      .findAll('button')
      .filter((b) => !b.element.closest('dialog'))
      .map((b) => b.text());
    expect(buttons).not.toContain('Save description');
    expect(await menuLabels(wrapper)).toEqual(['Copy reference', 'Copy branch name', 'Copy link']);
    expect(buttons).not.toContain('Comment');
    expect(main.find('form.new').exists()).toBe(false);
    expect(main.text()).toContain('Earlier');
    wrapper.unmount();
  });
});
