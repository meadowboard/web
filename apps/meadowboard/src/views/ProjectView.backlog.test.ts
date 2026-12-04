import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const status = (id: string, category: string, position: number) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key: `status.${category}`, name: null, category, position },
});
const item = (id: string, number: number, title: string, status_id: string, cycle_id?: string) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id,
    rank: `a${number}`,
    priority: 0,
    cycle_id: cycle_id ?? null,
    version: 3,
  },
});
const cycle = (id: string, name: string, starts_on: string, ends_on: string) => ({
  kind: 'cycle',
  record: { id, project_id: 'p1', name, starts_on, ends_on, version: 1 },
});

const BASE = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  status('s1', 'backlog', 0),
  status('s2', 'todo', 1),
  status('s3', 'in_progress', 2),
  status('s4', 'done', 3),
  item('i1', 1, 'Plan the launch', 's2', 'c1'),
  item('i2', 2, 'Write copy', 's1'),
  item('i3', 3, 'Pick a font', 's2'),
  item('i4', 4, 'Already started', 's3'),
  item('i5', 5, 'Finished', 's4'),
  item('i6', 6, 'Left in a past cycle', 's2', 'c0'),
];
const CYCLES = [
  cycle('c0', 'Sprint 0', '2026-11-16', '2026-11-30'),
  cycle('c1', 'Sprint 1', '2026-12-01', '2026-12-14'),
  cycle('c2', 'Sprint 2', '2026-12-15', '2026-12-28'),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const sections = (wrapper: Wrapper) =>
  wrapper.findAll('.item-list section').map((section) => ({
    name: section.get('.group-name').text(),
    rows: section.findAll('a.title').map((link) => link.text()),
    empty: section.find('.group-empty').exists(),
  }));

describe('Backlog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('shows unstarted work in one section per open cycle, even empty, then No cycle', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/backlog',
      records: [...BASE, ...CYCLES],
    });
    expect(wrapper.get('nav[aria-label="Views"] a.current').text()).toBe('Backlog');
    expect(wrapper.get('.item-list').attributes('aria-label')).toBe('Backlog of Website, 3 items');
    expect(sections(wrapper)).toEqual([
      { name: 'Sprint 1', rows: ['Plan the launch'], empty: false },
      { name: 'Sprint 2', rows: [], empty: true },
      { name: 'No cycle', rows: ['Write copy', 'Pick a font'], empty: false },
    ]);
    expect(wrapper.get('.item-list section .group-dates').text()).toMatch(/Dec 1/);
    // The Backlog is always in manual order: there is no Display menu.
    expect(wrapper.find('.display-menu').exists()).toBe(false);
    wrapper.unmount();
  });

  it('moves an item into the section above with Alt+ArrowUp, setting its cycle', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/backlog',
      records: [...BASE, ...CYCLES],
    });
    const link = (title: string) =>
      wrapper.findAll('a.title').find((candidate) => candidate.text() === title)!;
    (link('Write copy').element as HTMLElement).focus();
    await link('Write copy').trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();

    expect(sections(wrapper)[1]).toEqual({ name: 'Sprint 2', rows: ['Write copy'], empty: false });
    expect(engine.pendingMutations).toMatchObject([
      {
        name: 'updateItemFields',
        args: { item_id: 'i2', fields: { cycle_id: 'c2' } },
        base: { item_version: 3 },
      },
      { name: 'moveItem', args: { item_id: 'i2', after_item_id: null } },
    ]);
    expect(document.activeElement).toBe(link('Write copy').element);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Moved WEB-2 to the top of Sprint 2.',
      ),
    );

    // Up again: to the end of Sprint 1, after its last item.
    await link('Write copy').trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(sections(wrapper)[0]!.rows).toEqual(['Plan the launch', 'Write copy']);
    expect(engine.pendingMutations.slice(2)).toMatchObject([
      { name: 'updateItemFields', args: { item_id: 'i2', fields: { cycle_id: 'c1' } } },
      { name: 'moveItem', args: { item_id: 'i2', after_item_id: 'i1' } },
    ]);
    wrapper.unmount();
  });

  it('moves within a section without touching the cycle', async () => {
    const { wrapper, engine } = await mountApp({
      path: '/projects/WEB/backlog',
      records: [...BASE, ...CYCLES],
    });
    const link = wrapper
      .findAll('a.title')
      .find((candidate) => candidate.text() === 'Pick a font')!;
    await link.trigger('keydown', { key: 'ArrowUp', altKey: true });
    await flush();
    expect(sections(wrapper)[2]!.rows).toEqual(['Pick a font', 'Write copy']);
    expect(engine.pendingMutations).toMatchObject([
      { name: 'moveItem', args: { item_id: 'i3', after_item_id: null } },
    ]);
    wrapper.unmount();
  });

  it('without cycles, lists unstarted work by status', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB/backlog', records: BASE });
    expect(sections(wrapper)).toEqual([
      { name: 'Backlog', rows: ['Write copy'], empty: false },
      {
        name: 'To do',
        rows: ['Plan the launch', 'Pick a font', 'Left in a past cycle'],
        empty: false,
      },
    ]);
    wrapper.unmount();
  });

  it('says when nothing is waiting', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/backlog',
      records: BASE.filter((row) => row.kind !== 'item' || row.record.id === 'i5'),
    });
    expect(wrapper.get('main p.empty').text()).toBe(
      'Nothing in the backlog. Work that hasn’t started shows up here.',
    );
    wrapper.unmount();
  });
});
