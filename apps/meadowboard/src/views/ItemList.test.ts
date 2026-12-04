import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const statuses = (
  [
    ['s1', 'status.backlog', 'backlog', 0],
    ['s2', 'status.in_progress', 'in_progress', 1],
    ['s3', 'status.done', 'done', 2],
    ['s4', 'status.todo', 'todo', 3],
  ] as const
).map(([id, name_key, category, position]) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key, name: null, category, position },
}));

const item = (id: string, number: number, title: string, status_id: string, rank: string) => ({
  kind: 'item',
  record: { id, project_id: 'p1', number, title, status_id, rank, priority: 0, version: 1 },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...statuses,
  item('i1', 1, 'Write copy', 's2', 'a1'),
  item('i2', 2, 'Pick font', 's1', 'a2'),
  item('i3', 3, 'Ship it', 's3', 'a3'),
  item('i4', 12, 'Fix nav', 's2', 'a4'),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const groups = (wrapper: Wrapper) =>
  wrapper.findAll('.item-list section').map((section) => ({
    heading: section.get('h2').text(),
    expanded: section.get('h2 button').attributes('aria-expanded'),
    hidden: section.get('ul').attributes('hidden') !== undefined,
    titles: section.findAll('a.title').map((a) => a.text()),
  }));

describe('item list', () => {
  it('groups items by status in workflow order, hides empty groups and folds done work', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(groups(wrapper)).toEqual([
      { heading: 'Backlog1', expanded: 'true', hidden: false, titles: ['Pick font'] },
      {
        heading: 'In progress2',
        expanded: 'true',
        hidden: false,
        titles: ['Write copy', 'Fix nav'],
      },
      { heading: 'Done1', expanded: 'false', hidden: true, titles: ['Ship it'] },
    ]);
    // Each group is a section named by its heading, holding a list.
    const section = wrapper.get('.item-list section');
    expect(section.attributes('aria-labelledby')).toBe(section.get('h2').attributes('id'));
    expect(section.get('h2 button').attributes('aria-controls')).toBe(
      section.get('ul').attributes('id'),
    );
    wrapper.unmount();
  });

  it('folds and unfolds a group with its heading button', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const [backlog, , done] = wrapper.findAll('.item-list h2 button');
    await done!.trigger('click');
    await backlog!.trigger('click');
    expect(groups(wrapper).map((g) => [g.expanded, g.hidden])).toEqual([
      ['false', true],
      ['true', false],
      ['true', false],
    ]);
    wrapper.unmount();
  });

  it('opens every group while the list is filtered by status', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB?status=s3', records });
    expect(groups(wrapper)).toEqual([
      { heading: 'Done1', expanded: 'true', hidden: false, titles: ['Ship it'] },
    ]);
    wrapper.unmount();
  });

  it('gives every reference the width of the widest one, so titles line up', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    expect(wrapper.get('.item-list').attributes('style')).toContain('--ref-width: 6ch');
    wrapper.unmount();
  });

  it('moves between titles across groups with J, K and the arrow keys, skipping folded ones', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const links = () => wrapper.findAll('.item-list a.title');
    const focused = () => document.activeElement?.textContent;

    // With nothing focused, J puts the cursor on the first title.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    expect(focused()).toBe('Pick font');

    await links()[0]!.trigger('keydown', { key: 'j' });
    expect(focused()).toBe('Write copy');
    await links()[1]!.trigger('keydown', { key: 'ArrowDown' });
    expect(focused()).toBe('Fix nav');
    // The done group is folded, so the cursor stops at the last open row.
    await links()[2]!.trigger('keydown', { key: 'j' });
    expect(focused()).toBe('Fix nav');
    await links()[2]!.trigger('keydown', { key: 'k' });
    expect(focused()).toBe('Write copy');
    await links()[1]!.trigger('keydown', { key: 'Home' });
    expect(focused()).toBe('Pick font');
    await links()[0]!.trigger('keydown', { key: 'End' });
    expect(focused()).toBe('Fix nav');
    // Modified keys are left alone.
    await links()[2]!.trigger('keydown', { key: 'ArrowUp', altKey: true });
    expect(focused()).toBe('Fix nav');
    wrapper.unmount();
  });

  it('lets J and K work from a row checkbox, but leaves the arrow keys to it', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const box = wrapper.get('.item-list input[aria-label="Select WEB-1 Write copy"]');
    (box.element as HTMLInputElement).focus();
    await box.trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(box.element);
    await box.trigger('keydown', { key: 'j' });
    expect(document.activeElement?.textContent).toBe('Fix nav');
    wrapper.unmount();
  });

  it('does not take J while typing in the search field', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const search = wrapper.get('input[type="search"]');
    (search.element as HTMLInputElement).focus();
    await search.trigger('keydown', { key: 'j' });
    expect(document.activeElement).toBe(search.element);
    wrapper.unmount();
  });

  it('shows two labels and sums up the rest, while keeping every name in the text', async () => {
    const labelled = [
      ...records.map((r) =>
        r.record.id === 'i1' ? { ...r, record: { ...r.record, label_ids: ['l1', 'l2', 'l3'] } } : r,
      ),
      ...(['Bug', 'Docs', 'Web'] as const).map((name, index) => ({
        kind: 'label',
        record: { id: `l${index + 1}`, project_id: 'p1', name, color: 'teal' },
      })),
    ];
    const { wrapper } = await mountApp({ path: '/projects/WEB', records: labelled });
    await flush();
    const row = wrapper
      .findAll('.item-list li.row')
      .find((li) => li.text().includes('Write copy'))!;
    expect(row.findAll('.labels li').map((li) => li.text())).toEqual(['Bug', 'Docs', 'Web']);
    expect(row.get('.more-labels').text()).toBe('+1');
    expect(row.get('.more-labels').attributes('aria-hidden')).toBe('true');
    wrapper.unmount();
  });
});
