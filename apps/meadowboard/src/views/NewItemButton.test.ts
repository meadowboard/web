import { describe, expect, it } from 'vite-plus/test';
import { flush, listRows, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.backlog',
      name: null,
      category: 'backlog',
      position: 0,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Existing',
      status_id: 's1',
      rank: 'a',
      priority: 0,
      version: 1,
    },
  },
];

async function openDialog() {
  const mounted = await mountApp({ path: '/projects/WEB', records });
  const button = mounted.wrapper
    .findAll('button')
    .find((b) => b.attributes('aria-keyshortcuts') === 'C');
  await button!.trigger('click');
  await flush();
  return mounted;
}

describe('New item', () => {
  it('creates an item from a trimmed title and lists it as pending', async () => {
    const { wrapper, engine } = await openDialog();
    await wrapper.get('dialog input').setValue('  Write the launch post  ');
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    const [mutation] = engine.pendingMutations;
    expect(mutation).toMatchObject({
      name: 'createItem',
      args: { project_id: 'p1', title: 'Write the launch post' },
    });
    expect(String(mutation!.args.item_id)).toMatch(/^[0-9a-f-]{36}$/);
    const rows = listRows(wrapper).map((row) => Object.values(row));
    expect(rows).toEqual([
      ['WEB-1', 'Existing', 'Backlog', 'No priority', 'Unassigned'],
      ['Not yet numbered', 'Write the launch post', 'Backlog', 'No priority', 'Unassigned'],
    ]);
    expect(wrapper.find('dialog').attributes('open')).toBeUndefined();
  });

  it.each([
    ['   ', 'Enter a title.'],
    ['x'.repeat(501), 'Use at most 500 characters.'],
  ])('rejects %j without creating anything', async (value, message) => {
    const { wrapper, engine } = await openDialog();
    await wrapper.get('dialog input').setValue(value);
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    expect(wrapper.get('dialog').text()).toContain(message);
    expect(wrapper.get('dialog input').attributes('aria-invalid')).toBe('true');
  });

  it('sets priority and cycle, starting in the cycle the view is filtered by', async () => {
    const withCycles = [
      ...records,
      ...(
        [
          ['c1', 'Sprint 1', '2026-12-01'],
          ['c2', 'Sprint 2', '2026-12-15'],
        ] as const
      ).map(([id, name, starts_on]) => ({
        kind: 'cycle',
        record: { id, project_id: 'p1', name, starts_on, ends_on: starts_on, version: 1 },
      })),
    ];
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/board?cycle=c2',
      records: withCycles,
    });
    await wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
      .trigger('click');
    await flush();
    const cycle = wrapper.get('dialog[open] select[id$="-cycle"]');
    expect((cycle.element as HTMLSelectElement).value).toBe('c2');
    await wrapper.get('dialog[open] input').setValue('Plan the demo');
    await wrapper.get('dialog[open] select[id$="-priority"]').setValue('2');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createItem',
      args: { title: 'Plan the demo', priority: 2, cycle_id: 'c2' },
    });
    wrapper.unmount();
  });

  it('sends neither priority nor cycle when left at their defaults', async () => {
    const { wrapper, engine } = await openDialog();
    expect(wrapper.find('dialog select[id$="-cycle"]').exists()).toBe(false);
    await wrapper.get('dialog input').setValue('Plain');
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    expect(Object.keys(engine.pendingMutations[0]!.args).sort()).toEqual([
      'item_id',
      'project_id',
      'title',
    ]);
    wrapper.unmount();
  });
  it('starts in the default status, or the one the list is filtered by, and sends a change', async () => {
    const withTodo = [
      ...records,
      {
        kind: 'status',
        record: {
          id: 's2',
          project_id: 'p1',
          name_key: 'status.todo',
          name: null,
          category: 'todo',
          position: 1,
        },
      },
    ];
    const plain = await mountApp({ path: '/projects/WEB', records: withTodo });
    await plain.wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
      .trigger('click');
    await flush();
    const select = plain.wrapper.get('dialog[open] select[id$="-status"]');
    expect(select.findAll('option').map((o) => o.text())).toEqual(['Backlog', 'To do']);
    expect((select.element as HTMLSelectElement).value).toBe('s1');
    await select.setValue('s2');
    await plain.wrapper.get('dialog[open] input').setValue('Start now');
    await plain.wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(plain.engine.pendingMutations[0]!.args).toMatchObject({ status_id: 's2' });
    plain.wrapper.unmount();

    const filtered = await mountApp({ path: '/projects/WEB?status=s2', records: withTodo });
    await filtered.wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
      .trigger('click');
    await flush();
    const preset = filtered.wrapper.get('dialog[open] select[id$="-status"]');
    expect((preset.element as HTMLSelectElement).value).toBe('s2');
    filtered.wrapper.unmount();
  });

  it('assigns the item, starting with the person the view is filtered by', async () => {
    const withActors = [
      ...records,
      { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Ada' } },
      { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Triage bot' } },
    ];
    const plain = await mountApp({ path: '/projects/WEB', records: withActors });
    await plain.wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
      .trigger('click');
    await flush();
    const select = plain.wrapper.get('dialog[open] select[id$="-assignee"]');
    expect((select.element as HTMLSelectElement).value).toBe('');
    expect(select.findAll('optgroup').map((g) => g.attributes('label'))).toEqual([
      'People',
      'Agents',
    ]);
    await select.setValue('a2');
    await plain.wrapper.get('dialog[open] input').setValue('Sort the inbox');
    await plain.wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(plain.engine.pendingMutations[0]!.args).toMatchObject({ assignee_actor_id: 'a2' });
    plain.wrapper.unmount();

    for (const [query, expected] of [
      ['assignee=a1', 'a1'],
      ['assignee=none', ''],
      ['assignee=gone', ''],
    ]) {
      const filtered = await mountApp({ path: `/projects/WEB?${query}`, records: withActors });
      await filtered.wrapper
        .findAll('button')
        .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
        .trigger('click');
      await flush();
      const preset = filtered.wrapper.get('dialog[open] select[id$="-assignee"]');
      expect((preset.element as HTMLSelectElement).value).toBe(expected);
      filtered.wrapper.unmount();
    }
  });

  it('adds labels, starting with the label the view is filtered by', async () => {
    const withLabels = [
      ...records,
      { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Design', color: 'blue' } },
      { kind: 'label', record: { id: 'l2', project_id: 'p1', name: 'Bug', color: 'red' } },
      { kind: 'label', record: { id: 'l3', project_id: 'p2', name: 'Elsewhere', color: 'gray' } },
    ];
    const filtered = await mountApp({ path: '/projects/WEB?label=l1', records: withLabels });
    await filtered.wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
      .trigger('click');
    await flush();
    const fieldset = filtered.wrapper.get('dialog[open] fieldset');
    expect(fieldset.get('legend').text()).toBe('Labels');
    expect(fieldset.findAll('label').map((l) => l.text())).toEqual(['Bug', 'Design']);
    const boxes = fieldset.findAll('input[type="checkbox"]');
    expect(boxes.map((b) => (b.element as HTMLInputElement).checked)).toEqual([false, true]);
    await boxes[0]!.setValue(true);
    await filtered.wrapper
      .get('dialog[open] input[type="text"], dialog[open] input:not([type])')
      .setValue('Fix the logo');
    await filtered.wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(filtered.engine.pendingMutations[0]!.args.label_ids).toEqual(['l2', 'l1']);
    filtered.wrapper.unmount();
  });

  it('shows no labels when the project has none', async () => {
    const { wrapper } = await openDialog();
    expect(wrapper.find('dialog fieldset').exists()).toBe(false);
    wrapper.unmount();
  });

  it('opens on C outside fields, in the project on screen', async () => {
    // Earlier tests leave their open dialogs behind, and C does nothing while one is open.
    document.body.replaceChildren();
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain('New item in Website');
    expect(wrapper.find('dialog[open] select[id$="-project"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('leaves C alone while typing', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const field = document.createElement('input');
    document.body.append(field);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
    await flush();
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    field.remove();
    wrapper.unmount();
  });

  it('asks for the project outside one, and adds the item to the chosen project', async () => {
    const twoProjects = [
      ...records,
      { kind: 'project', record: { id: 'p2', key: 'API', name: 'API gateway', archived_at: null } },
    ];
    const { wrapper, engine } = await mountApp({ path: '/', records: twoProjects });
    const button = wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-keyshortcuts') === 'C')!;
    expect(button.classes()).toContain('mb-button--highlight');
    await button.trigger('click');
    await flush();
    const project = wrapper.get('dialog[open] select[id$="-project"]');
    expect(project.findAll('option').map((o) => o.text())).toEqual(['API gateway', 'Website']);
    expect((project.element as HTMLSelectElement).value).toBe('p2');
    await project.setValue('p1');
    await wrapper
      .get('dialog[open] input[type="text"], dialog[open] input:not([type])')
      .setValue('Plan');
    await wrapper.get('dialog[open] form').trigger('submit');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'createItem',
      args: { project_id: 'p1', title: 'Plan' },
    });
    wrapper.unmount();
  });

  it.each(['/projects', '/teams', '/projects/WEB/cycles', '/projects/WEB/releases'])(
    'steps down to secondary where the page has its own main action (%s)',
    async (path) => {
      const { wrapper } = await mountApp({ path, records });
      const button = wrapper
        .findAll('button')
        .find((b) => b.attributes('aria-keyshortcuts') === 'C')!;
      expect(button.classes()).toContain('mb-button--secondary');
      // One lime action per screen: the page's own.
      expect(wrapper.findAll('.mb-button--highlight')).toHaveLength(1);
      wrapper.unmount();
    },
  );
});
