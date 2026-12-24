import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 12,
      title: 'Ship',
      status_id: 's1',
      rank: 'a',
      version: 1,
    },
  },
];

describe('ItemReference', () => {
  it.each(['/items/WEB-12', '/items/web-12'])('opens the item page from %s', async (path) => {
    const { wrapper, router } = await mountApp({ path: `${path}?tab=activity#c1`, records });
    await flush();
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/items/i1?tab=activity#c1'),
    );
    await flush();
    expect(wrapper.get('h1').text()).toBe('Ship');
    wrapper.unmount();
  });

  it.each(['/items/WEB-13', '/items/APP-12', '/items/12'])(
    'shows not found for %s',
    async (path) => {
      const { wrapper, router } = await mountApp({ path, records });
      await flush();
      expect(router.currentRoute.value.fullPath).toBe(path);
      expect(wrapper.get('h1').text()).toBe('Page not found');
      wrapper.unmount();
    },
  );
});
