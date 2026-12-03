import { describe, expect, it } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';

const status = (id: string, project_id: string, category: string) => ({
  kind: 'status',
  record: { id, project_id, name_key: `status.${category}`, name: null, category, position: 0 },
});
const item = (id: string, project_id: string, status_id: string) => ({
  kind: 'item',
  record: { id, project_id, title: id, status_id, rank: id, version: 1 },
});

describe('ProjectsView', () => {
  it('shows how many items are open and done in each project', async () => {
    const { wrapper } = await mountApp({
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
        { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
        { kind: 'project', record: { id: 'p3', key: 'NEW', name: 'Zero', archived_at: null } },
        status('s1', 'p1', 'todo'),
        status('s2', 'p1', 'in_progress'),
        status('s3', 'p1', 'done'),
        status('s4', 'p1', 'cancelled'),
        status('s5', 'p2', 'done'),
        item('i1', 'p1', 's1'),
        item('i2', 'p1', 's2'),
        item('i3', 'p1', 's3'),
        item('i4', 'p1', 's4'),
        item('i5', 'p2', 's5'),
      ],
    });
    expect(wrapper.findAll('main .project-progress').map((p) => p.text())).toEqual([
      'Nothing open, 1 done',
      '2 open items, 1 done',
      'No items yet',
    ]);
    wrapper.unmount();
  });
});
