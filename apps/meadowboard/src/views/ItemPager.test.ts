import { describe, expect, it } from 'vite-plus/test';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { flush, mountApp } from '../test-utils.ts';

const item = (
  id: string,
  number: number | null,
  title: string,
  rank: string,
  project_id = 'p1',
) => ({
  kind: 'item',
  record: { id, project_id, number, title, rank, status_id: 's1', priority: 0, version: 1 },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
  item('i2', 2, 'Second', 'b'),
  item('i1', 1, 'First', 'a'),
  item('i3', 3, 'Third', 'c'),
  item('x1', 1, 'Elsewhere', 'ab', 'p2'),
];

const pager = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.get('nav[aria-label="Previous and next item"]');

describe('Item pager', () => {
  it('links to the items before and after in the project order', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/items/i2', records });
    const links = pager(wrapper).findAll('a');
    expect(links.map((a) => [a.attributes('href'), a.attributes('aria-label')])).toEqual([
      ['/projects/WEB/items/i1', 'Previous item: WEB-1 First'],
      ['/projects/WEB/items/i3', 'Next item: WEB-3 Third'],
    ]);
    expect(pager(wrapper).get('.position').text()).toBe('2 of 3');
    wrapper.unmount();
  });

  it('leaves out the missing side at either end', async () => {
    const first = await mountApp({ path: '/projects/WEB/items/i1', records });
    expect(
      pager(first.wrapper)
        .findAll('a')
        .map((a) => a.attributes('aria-label')),
    ).toEqual([expect.stringContaining('Next')]);
    first.wrapper.unmount();
    const last = await mountApp({ path: '/projects/WEB/items/i3', records });
    expect(
      pager(last.wrapper)
        .findAll('a')
        .map((a) => a.attributes('aria-label')),
    ).toEqual([expect.stringContaining('Previous')]);
    last.wrapper.unmount();
  });

  it('moves to the next item and shows it', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/items/i1', records });
    await pager(wrapper).get('a').trigger('click');
    await flush();
    expect(router.currentRoute.value.params.itemId).toBe('i2');
    expect(wrapper.get('h1').text()).toBe('Second');
    wrapper.unmount();
  });

  it('goes to the next item with J and the previous one with K', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/items/i2', records });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    await flush();
    expect(router.currentRoute.value.params.itemId).toBe('i3');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
    await flush();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
    await flush();
    expect(router.currentRoute.value.params.itemId).toBe('i1');
    wrapper.unmount();
  });

  it('leaves J and K to fields and to people who turned single keys off', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/items/i2', records });
    const field = wrapper.get('textarea').element;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    await flush();
    expect(router.currentRoute.value.params.itemId).toBe('i2');
    singleKeyShortcuts.value = false;
    try {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      await flush();
      expect(router.currentRoute.value.params.itemId).toBe('i2');
    } finally {
      singleKeyShortcuts.value = true;
    }
    wrapper.unmount();
  });
});
