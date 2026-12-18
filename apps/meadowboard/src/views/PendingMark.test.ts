import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', name: null, category: 'todo' },
  },
  ...[1, 2].map((number) => ({
    kind: 'item',
    record: {
      id: `i${number}`,
      project_id: 'p1',
      number,
      title: `Item ${number}`,
      status_id: 's1',
      rank: `a${number}`,
      priority: 0,
      version: 1,
    },
  })),
];

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

/** Lets Vue render while the clock is fake, without moving it. */
async function settle() {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const VIEWS = [
  ['list', '/projects/WEB', 'a.title'],
  ['board', '/projects/WEB/board', '.card-title a'],
  ['table', '/projects/WEB/table', 'th.col-title a'],
] as const;

describe.each(VIEWS)('Pending mark on the %s', (_view, path, links) => {
  it('marks a changed item only once its change waited 2 s, and says why', async () => {
    const { wrapper, engine } = await mountApp({ path, records });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    await engine.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Renamed' } });
    await settle();
    expect(wrapper.findAll('.pending-mark')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1999);
    await settle();
    expect(wrapper.findAll('.pending-mark')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    await settle();
    const marks = wrapper.findAll('.pending-mark');
    expect(marks).toHaveLength(1);
    expect(marks[0]!.text()).toBe('Waiting to sync');
    const link = wrapper.findAll(links).find((a) => a.text() === 'Renamed')!;
    expect(link.attributes('aria-describedby')).toBe(marks[0]!.attributes('id'));
    expect(
      wrapper
        .findAll(links)
        .find((a) => a.text() === 'Item 2')!
        .attributes(),
    ).not.toHaveProperty('aria-describedby');
    wrapper.unmount();
  });

  it('marks a changed item at once while offline', async () => {
    const { wrapper, engine } = await mountApp({ path, records });
    setOnline(false);
    await engine.mutate('updateItemFields', { item_id: 'i2', fields: { title: 'Offline edit' } });
    await flush();
    expect(wrapper.findAll('.pending-mark')).toHaveLength(1);
    wrapper.unmount();
  });
});
