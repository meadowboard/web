import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', 'todo', 0],
      ['s2', 'status.done', 'done', 1],
    ] as const
  ).map(([id, name_key, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name: null, category, position },
  })),
  ...(
    [
      ['i1', 1, 'Write copy', 's1', 'a1'],
      ['i2', 2, 'Pick font', 's1', 'a2'],
      ['i3', 3, 'Buy domain', 's2', 'a3'],
    ] as const
  ).map(([id, number, title, status_id, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id, rank, version: 1 },
  })),
];

/** A window wide enough for the panel (64rem and up). */
function wideScreen() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('64rem'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('board peek panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Space on a card shows it beside the board, the cursor takes it along, Escape closes it', async () => {
    wideScreen();
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/board', records });
    const title = (id: string) => wrapper.get(`[data-item-id="${id}"] .card-title a`);
    const card = (id: string) => wrapper.get(`li.card[data-item-id="${id}"]`);

    (title('i1').element as HTMLElement).focus();
    await title('i1').trigger('keydown', { key: ' ' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBe('i1');
    const panel = wrapper.get('aside');
    expect(panel.attributes('aria-label')).toBe('Item WEB-1');
    // The pager runs through the cards column by column.
    expect(panel.text()).toContain('1 of 3');
    expect(card('i1').attributes('aria-current')).toBe('true');

    await title('i1').trigger('keydown', { key: 'ArrowRight' });
    await flush();
    expect(document.activeElement).toBe(title('i3').element);
    expect(router.currentRoute.value.query.peek).toBe('i3');
    expect(wrapper.get('aside').text()).toContain('3 of 3');

    await title('i3').trigger('keydown', { key: 'Escape' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBeUndefined();
    expect(wrapper.find('aside').exists()).toBe(false);
    expect(document.activeElement).toBe(title('i3').element);
    wrapper.unmount();
  });

  it('closing from the panel puts focus back on the card', async () => {
    wideScreen();
    const { wrapper, router } = await mountApp({ path: '/projects/WEB/board?peek=i2', records });
    await wrapper.get('aside button[aria-label="Close"]').trigger('click');
    await flush();
    expect(router.currentRoute.value.query.peek).toBeUndefined();
    expect(document.activeElement).toBe(wrapper.get('[data-item-id="i2"] .card-title a').element);
    wrapper.unmount();
  });
});
