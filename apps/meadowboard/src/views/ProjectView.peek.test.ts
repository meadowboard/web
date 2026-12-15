import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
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
  ...(
    [
      ['i1', 1, 'Write copy', 'a1'],
      ['i2', 2, 'Pick font', 'a2'],
    ] as const
  ).map(([id, number, title, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id: 's1', rank, version: 1 },
  })),
];

/** A window wide enough for the panel (64rem and up), or a narrow one. */
function screen(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query.includes('64rem'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const link = (wrapper: Wrapper, title: string) =>
  wrapper.findAll('.item-list a.title').find((a) => a.text() === title)!;

describe('peek panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Space on a row shows the item beside the list, and Escape closes it', async () => {
    screen(true);
    const { wrapper, router } = await mountApp({ path: '/projects/WEB', records });
    const row = link(wrapper, 'Write copy');
    (row.element as HTMLElement).focus();
    await row.trigger('keydown', { key: ' ' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBe('i1');
    const panel = wrapper.get('aside');
    expect(panel.attributes('aria-label')).toBe('Item WEB-1');
    expect(panel.get('h2').text()).toBe('Write copy');
    expect(panel.text()).toContain('1 of 2');
    expect(row.attributes('aria-current')).toBe('true');

    // Moving the cursor in the list takes the panel along.
    const next = link(wrapper, 'Pick font');
    await next.trigger('focus');
    await flush();
    expect(router.currentRoute.value.query.peek).toBe('i2');

    await next.trigger('keydown', { key: 'Escape' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBeUndefined();
    expect(wrapper.find('aside').exists()).toBe(false);
    wrapper.unmount();
  });

  it('is not offered on a narrow screen, where rows open the full page', async () => {
    screen(false);
    const { wrapper, router } = await mountApp({ path: '/projects/WEB?peek=i1', records });
    expect(wrapper.find('aside').exists()).toBe(false);
    const row = link(wrapper, 'Write copy');
    await row.trigger('keydown', { key: ' ' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBe('i1');
    expect(wrapper.find('aside').exists()).toBe(false);
    wrapper.unmount();
  });
});
