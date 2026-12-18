import type { SyncEvent } from '@meadowboard/sync-core';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';
import { motionReduced, REMOTE_BAR_MS, REMOTE_FADE_MS } from './remote-changes.ts';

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

let seq = 10;
const renamed = (itemId: string, title: string, actor: SyncEvent['actor']): SyncEvent => ({
  seq: ++seq,
  id: `e${seq}`,
  type: 'item.updated',
  schema_version: 1,
  workspace_id: 'w',
  occurred_at: '2026-12-19T10:00:00Z',
  actor,
  subject: { kind: 'item', id: itemId, project_id: 'p1' },
  payload: { changes: { title: { from: null, to: title } } },
});

/** Lets Vue render while the clock is fake, without moving it. */
async function settle() {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
}

afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.motion;
});

const VIEWS = [
  ['list', '/projects/WEB', '.item-list li.row'],
  ['board', '/projects/WEB/board', 'li.card'],
  ['table', '/projects/WEB/table', 'tbody tr'],
] as const;

describe.each(VIEWS)('Remote changes on the %s', (_view, path, rows) => {
  it('marks a row someone else changed with their kind, until the fade ends', async () => {
    const { wrapper, engine } = await mountApp({ path, records, actorId: 'me' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await engine.applyEvents([renamed('i2', 'Renamed by an agent', { id: 'bot', kind: 'agent' })]);
    await settle();
    const marked = () =>
      wrapper
        .findAll(rows)
        .filter((row) => row.attributes('data-remote-change'))
        .map((row) => [row.attributes('data-item-id'), row.attributes('data-remote-change')]);
    expect(marked()).toEqual([['i2', 'agent']]);
    await vi.advanceTimersByTimeAsync(REMOTE_FADE_MS - 1);
    expect(marked()).toEqual([['i2', 'agent']]);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(marked()).toEqual([]);
    wrapper.unmount();
  });
});

describe('Remote changes', () => {
  it('leaves changes by the person signed in unmarked, from any device', async () => {
    const { wrapper, engine } = await mountApp({ records, path: '/projects/WEB', actorId: 'me' });
    await engine.applyEvents([renamed('i1', 'From my phone', { id: 'me', kind: 'human' })]);
    await engine.mutate('updateItemFields', { item_id: 'i2', fields: { title: 'Here' } });
    const [mine] = engine.pendingMutations;
    await engine.applyEvents([
      {
        ...renamed('i2', 'Here', { id: 'me', kind: 'human' }),
        mutation: { name: 'updateItemFields', client_mutation_id: mine!.client_mutation_id },
      },
    ]);
    await vi.waitFor(() => expect(wrapper.text()).toContain('From my phone'));
    expect(wrapper.findAll('[data-remote-change]')).toHaveLength(0);
    wrapper.unmount();
  });

  it('keeps the mark from the latest change on the same row', async () => {
    const { wrapper, engine } = await mountApp({ records, path: '/projects/WEB', actorId: 'me' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const aiko = { id: 'aiko', kind: 'human' } as const;
    await engine.applyEvents([renamed('i1', 'One', aiko)]);
    await vi.advanceTimersByTimeAsync(1000);
    await engine.applyEvents([renamed('i1', 'Two', { id: 'sync', kind: 'app' })]);
    await vi.advanceTimersByTimeAsync(REMOTE_FADE_MS - 1000);
    await settle();
    expect(wrapper.get('[data-item-id="i1"]').attributes('data-remote-change')).toBe('app');
    await vi.advanceTimersByTimeAsync(1000);
    await settle();
    expect(wrapper.find('[data-remote-change]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('keeps the mark for 3 s, as a bar, with reduced motion', async () => {
    document.documentElement.dataset.motion = 'reduced';
    expect(motionReduced()).toBe(true);
    const { wrapper, engine } = await mountApp({ records, path: '/projects/WEB', actorId: 'me' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await engine.applyEvents([renamed('i1', 'Slow', { id: 'aiko', kind: 'human' })]);
    await vi.advanceTimersByTimeAsync(REMOTE_BAR_MS - 1);
    await settle();
    expect(wrapper.find('[data-remote-change="human"]').exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await settle();
    expect(wrapper.find('[data-remote-change]').exists()).toBe(false);
    wrapper.unmount();
  });
});
