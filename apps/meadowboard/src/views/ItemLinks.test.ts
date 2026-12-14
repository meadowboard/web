import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const item = (id: string, project_id: string, number: number | null, title: string) => ({
  kind: 'item',
  record: { id, project_id, number, title, status_id: 's1', version: 2 },
});
const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
  item('i1', 'p1', 1, 'Launch site'),
  item('i2', 'p1', 2, 'Buy domain'),
  item('i3', 'p2', 5, 'Contact endpoint'),
  item('i4', 'p1', 4, 'Old launch ticket'),
  ...[
    ['i2', 'i1', 'blocks'],
    ['i1', 'i3', 'relates'],
    ['i4', 'i1', 'duplicates'],
    ['i1', 'gone', 'relates'],
  ].map(([from_item_id, to_item_id, kind]) => ({
    kind: 'item_link',
    record: { id: `${from_item_id}|${to_item_id}|${kind}`, from_item_id, to_item_id, kind },
  })),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const open = () => mountApp({ path: '/projects/WEB/items/i1', records });
const section = (wrapper: Wrapper) => wrapper.get('section.links');
const groups = (wrapper: Wrapper) =>
  section(wrapper)
    .findAll('h3')
    .map((h) => ({
      heading: h.text(),
      items: (h.element.nextElementSibling as HTMLElement).querySelectorAll('.target').length,
    }));

async function addLink(wrapper: Wrapper, relation: string, reference: string) {
  const start = section(wrapper).find('[data-link-start]');
  if (start.exists()) {
    await start.trigger('click');
    await flush();
  }
  const form = section(wrapper).get('form');
  await form.get('select').setValue(relation);
  await form.get('input').setValue(reference);
  await form.trigger('submit');
  await flush();
}

describe('Item links', () => {
  it('keeps the add form folded behind Add link, and Cancel folds it again', async () => {
    const { wrapper } = await open();
    expect(section(wrapper).find('form').exists()).toBe(false);
    const start = section(wrapper).get('[data-link-start]');
    expect(start.text()).toBe('Add link');
    await start.trigger('click');
    await flush();
    expect(document.activeElement).toBe(section(wrapper).get('form select').element);
    const cancel = section(wrapper)
      .findAll('form button')
      .find((b) => b.text() === 'Cancel')!;
    await cancel.trigger('click');
    await flush();
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(document.activeElement).toBe(section(wrapper).get('[data-link-start]').element);
    wrapper.unmount();
  });

  it('groups links by how they read from this item, across projects, skipping unknown items', async () => {
    const { wrapper } = await open();
    expect(groups(wrapper)).toEqual([
      { heading: 'Blocked by', items: 1 },
      { heading: 'Related to', items: 1 },
      { heading: 'Duplicated by', items: 1 },
    ]);
    const targets = section(wrapper)
      .findAll('.target')
      .map((t) => t.text().replace(/\s+/g, ' '));
    expect(targets).toEqual([
      'WEB-2 Buy domain',
      'API-5 Contact endpoint',
      'WEB-4 Old launch ticket',
    ]);
    expect(section(wrapper).get('.target a[href="/projects/API/items/i3"]').text()).toBe(
      'Contact endpoint',
    );
    wrapper.unmount();
  });

  it('adds an outgoing link by reference, ignoring case', async () => {
    const { wrapper, engine } = await open();
    await addLink(wrapper, 'blocks', ' api-5 ');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'linkItems',
      args: { from_item_id: 'i1', to_item_id: 'i3', kind: 'blocks' },
    });
    expect(groups(wrapper)[0]).toEqual({ heading: 'Blocks', items: 1 });
    expect((section(wrapper).get('form input').element as HTMLInputElement).value).toBe('');
    wrapper.unmount();
  });

  it('adds a reversed link with the other item as the from item', async () => {
    const { wrapper, engine } = await open();
    await addLink(wrapper, 'duplicated_by', 'WEB-2');
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'linkItems',
      args: { from_item_id: 'i2', to_item_id: 'i1', kind: 'duplicates' },
    });
    wrapper.unmount();
  });

  it.each([
    ['', "Enter an item's reference."],
    ['WEB-99', "There's no item WEB-99."],
    ['WEB-1', "An item can't be linked to itself."],
  ])('rejects %j with an error on the field', async (reference, message) => {
    const { wrapper, engine } = await open();
    await addLink(wrapper, 'relates', reference);
    expect(section(wrapper).text()).toContain(message);
    expect(document.activeElement).toBe(section(wrapper).get('form input').element);
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('removes a link and moves focus to the next Remove button', async () => {
    const { wrapper, engine } = await open();
    const remove = section(wrapper).findAll('[data-link-remove]');
    expect(remove[0]!.text().replace(/\s+/g, ' ')).toBe('Remove link Buy domain');
    await remove[0]!.trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'unlinkItems',
      args: { from_item_id: 'i2', to_item_id: 'i1', kind: 'blocks' },
    });
    expect(groups(wrapper).map((g) => g.heading)).toEqual(['Related to', 'Duplicated by']);
    expect(document.activeElement?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Remove link Contact endpoint',
    );
    wrapper.unmount();
  });

  it('moves focus to Add link when the last link is removed', async () => {
    const { wrapper } = await open();
    while (section(wrapper).find('[data-link-remove]').exists()) {
      await section(wrapper).get('[data-link-remove]').trigger('click');
      await flush();
    }
    // With no links left the section folds to its Add link button.
    expect(section(wrapper).classes()).toContain('compact');
    expect(section(wrapper).text()).toBe('Add link');
    expect(document.activeElement).toBe(section(wrapper).get('[data-link-start]').element);
    wrapper.unmount();
  });

  it('shows links without controls when the project is archived', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: records.map((r) =>
        r.kind === 'project' && r.record.id === 'p1'
          ? { ...r, record: { ...r.record, archived_at: '2026-01-01T00:00:00Z' } }
          : r,
      ),
    });
    expect(groups(wrapper)).toHaveLength(3);
    expect(section(wrapper).find('form').exists()).toBe(false);
    expect(section(wrapper).find('[data-link-remove]').exists()).toBe(false);
    wrapper.unmount();
  });
});
