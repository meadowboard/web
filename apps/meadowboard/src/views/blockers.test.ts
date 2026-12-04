import { describe, expect, it } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';

const status = (id: string, project_id: string, category: string, position: number) => ({
  kind: 'status',
  record: { id, project_id, name_key: `status.${category}`, name: null, category, position },
});
const item = (
  id: string,
  project_id: string,
  number: number,
  title: string,
  status_id: string,
) => ({
  kind: 'item',
  record: { id, project_id, number, title, status_id, rank: id, priority: 0, version: 1 },
});
const blocks = (from: string, to: string) => ({
  kind: 'item_link',
  record: { id: `${from}|${to}|blocks`, from_item_id: from, to_item_id: to, kind: 'blocks' },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
  status('s1', 'p1', 'todo', 0),
  status('s2', 'p1', 'done', 1),
  status('s3', 'p2', 'todo', 0),
  item('i1', 'p1', 1, 'Launch', 's1'),
  item('i2', 'p1', 2, 'Write copy', 's1'),
  item('i3', 'p1', 3, 'Register domain', 's2'),
  item('x1', 'p2', 1, 'Ship endpoint', 's3'),
  blocks('i2', 'i1'),
  blocks('x1', 'i1'),
  blocks('i3', 'i2'),
  { kind: 'item_link', record: { id: 'r', from_item_id: 'i2', to_item_id: 'i1', kind: 'relates' } },
];

describe('blocked items', () => {
  it('names the open items that block a card, across projects, sorted', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/board', records });
    const card = (id: string) => wrapper.get(`.card[data-item-id="${id}"]`);
    expect(card('i1').get('.blocked').text()).toBe('Blocked by API-1 and WEB-2');
    // Done blockers no longer block.
    expect(card('i2').find('.blocked').exists()).toBe(false);
    expect(card('i3').find('.blocked').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says the same in the rows of the list', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const row = (title: string) =>
      wrapper.findAll('.item-list li.row').find((li) => li.get('a.title').text() === title)!;
    expect(row('Launch').get('.blocked').text()).toBe('Blocked by API-1 and WEB-2');
    expect(row('Write copy').find('.blocked').exists()).toBe(false);
    wrapper.unmount();
  });
});
