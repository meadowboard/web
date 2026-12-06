import { expect, it } from 'vite-plus/test';
import { SyncEngine } from './engine.ts';
import { MemoryStorage } from './storage/memory.ts';
import { itemSnapshot } from './test-helpers.ts';

async function engineWith(storage = new MemoryStorage()) {
  const engine = new SyncEngine({ storage, effects: {} });
  await engine.load();
  await engine.applySnapshot(itemSnapshot([{ id: 'i1', project_id: 'p1', title: 'A' }], 5));
  return engine;
}

it('seeds listed records, keeping ones already known, and persists them', async () => {
  const storage = new MemoryStorage();
  const engine = await engineWith(storage);
  let changes = 0;
  engine.subscribe((change) => {
    if (change.type === 'view') changes += 1;
  });
  await engine.applyEvents([
    {
      seq: 6,
      id: 'e6',
      type: 'notification.created',
      schema_version: 1,
      workspace_id: 'w',
      occurred_at: '2026-12-04T18:00:00Z',
      actor: { id: 'a', kind: 'human' },
      subject: { kind: 'notification', id: 'n1' },
      payload: { notification: { id: 'n1', read_at: '2026-12-04T18:00:00Z' } },
    },
  ]);
  await engine.seed('notification', [
    { id: 'n1', read_at: null },
    { id: 'n2', read_at: null },
  ]);
  expect(engine.get('notification', 'n1')?.read_at).toBe('2026-12-04T18:00:00Z');
  expect(engine.get('notification', 'n2')).toBeDefined();
  expect(changes).toBe(2);
  await engine.seed('notification', [{ id: 'n2', read_at: null }]);
  expect(changes).toBe(2);

  const reopened = new SyncEngine({ storage, effects: {} });
  await reopened.load();
  expect(
    reopened
      .list('notification')
      .map((n) => n.id)
      .sort(),
  ).toEqual(['n1', 'n2']);
});

it('keeps notifications and proposals when a new snapshot loads', async () => {
  const engine = await engineWith();
  await engine.seed('proposal', [{ id: 'pr1', item_id: null, status: 'open' }]);
  await engine.applySnapshot(itemSnapshot([{ id: 'i1', project_id: 'p1', title: 'B' }], 9));
  expect(engine.get('proposal', 'pr1')).toBeDefined();
  expect(engine.get('item', 'i1')?.title).toBe('B');
});
