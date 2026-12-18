import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { SyncEngine, type OptimisticEffect, type SyncChange } from './engine.ts';
import type { SyncEvent } from './protocol.ts';
import { MemoryStorage } from './storage/memory.ts';
import { itemSnapshot } from './test-helpers.ts';
import { getRecord, putRecord } from './tables.ts';

const effects: Record<string, OptimisticEffect> = {
  setTitle(view, args) {
    const item = getRecord(view, 'item', String(args.item_id));
    if (item) putRecord(view, 'item', { ...item, title: args.title });
  },
};

function updated(seq: number, id: string, title: string, clientMutationId?: string): SyncEvent {
  return {
    seq,
    id: `e${seq}`,
    type: 'item.updated',
    schema_version: 1,
    workspace_id: 'w',
    occurred_at: '2026-12-02T20:00:00Z',
    actor: { id: 'a', kind: 'human' },
    subject: { kind: 'item', id, project_id: 'p1' },
    ...(clientMutationId
      ? { mutation: { name: 'setTitle', client_mutation_id: clientMutationId } }
      : {}),
    payload: { changes: { title: { from: null, to: title } } },
  };
}

describe('SyncEngine', () => {
  let storage: MemoryStorage;
  let engine: SyncEngine;
  let ids: number;
  let changes: SyncChange[];

  async function makeEngine() {
    const next = new SyncEngine({
      storage,
      effects,
      newId: () => `m${++ids}`,
      now: () => new Date('2026-12-02T20:00:00Z'),
    });
    await next.load();
    next.subscribe((change) => changes.push(change));
    return next;
  }

  beforeEach(async () => {
    storage = new MemoryStorage();
    ids = 0;
    changes = [];
    engine = await makeEngine();
    await engine.applySnapshot(itemSnapshot([{ id: 'i1', project_id: 'p1', title: 'Draft' }], 10));
  });

  it('exposes the signed-in actor, if any', async () => {
    expect(engine.actorId).toBeUndefined();
    const signedIn = new SyncEngine({ storage: new MemoryStorage(), actorId: 'a1' });
    expect(signedIn.actorId).toBe('a1');
  });

  it('starts from a snapshot and its cursor', () => {
    expect(engine.lastSeq).toBe(10);
    expect(engine.list('item')).toEqual([{ id: 'i1', project_id: 'p1', title: 'Draft' }]);
  });

  it('shows a mutation optimistically and queues it with an id and timestamp', async () => {
    const mutation = await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });

    expect(mutation).toEqual({
      client_mutation_id: 'm1',
      name: 'setTitle',
      version: 1,
      args: { item_id: 'i1', title: 'Final' },
      issued_at: '2026-12-02T20:00:00.000Z',
    });
    expect(engine.get('item', 'i1')?.title).toBe('Final');
    expect(engine.pendingMutations).toEqual([mutation]);
  });

  it('confirms a mutation when its own event arrives', async () => {
    const mutation = await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });
    await engine.settle(mutation.client_mutation_id, { status: 'applied', seq: 11 });
    expect(engine.pendingMutations).toHaveLength(1);

    await engine.applyEvents([updated(11, 'i1', 'Final', mutation.client_mutation_id)]);
    expect(engine.pendingMutations).toEqual([]);
    expect(engine.get('item', 'i1')?.title).toBe('Final');
    expect(engine.lastSeq).toBe(11);
  });

  it.each(['rejected', 'conflict'] as const)(
    'rolls back and reports a %s mutation',
    async (status) => {
      const mutation = await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });
      await engine.settle(mutation.client_mutation_id, {
        status,
        reason_key: 'errors.item.archived',
      });

      expect(engine.get('item', 'i1')?.title).toBe('Draft');
      expect(engine.pendingMutations).toEqual([]);
      expect(changes).toContainEqual({
        type: 'outcome',
        outcome: { mutation, status, reason_key: 'errors.item.archived' },
      });
    },
  );

  it('keeps a rate-limited mutation queued with its effect, to be resent', async () => {
    const mutation = await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });
    changes = [];
    await engine.settle(mutation.client_mutation_id, {
      status: 'rejected',
      reason_key: 'problem.rate_limited',
      retry_after_seconds: 2,
    });

    expect(engine.get('item', 'i1')?.title).toBe('Final');
    expect(engine.pendingMutations).toEqual([mutation]);
    expect(engine.unanswered).toEqual([mutation]);
    expect(changes).toEqual([]);
  });

  it.each(['proposal.created', 'proposal.superseded', 'proposal.conflict'])(
    'is not confirmed by %s, only settled by its result',
    async (type) => {
      const mutation = await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });
      await engine.applyEvents([
        {
          seq: 11,
          id: 'e11',
          type,
          schema_version: 1,
          workspace_id: 'w',
          occurred_at: '2026-12-02T20:00:00Z',
          actor: { id: 'a', kind: 'agent' },
          subject: { kind: 'proposal', id: 'pr1', project_id: 'p1' },
          mutation: { name: 'setTitle', client_mutation_id: mutation.client_mutation_id },
          payload: { proposal: { id: 'pr1', item_id: 'i1', status: 'open' } },
        },
      ]);
      expect(engine.lastSeq).toBe(11);
      expect(engine.pendingMutations).toEqual([mutation]);
      expect(engine.get('item', 'i1')?.title).toBe('Final');
      // The proposal itself is kept for review; the other events update a known one only.
      expect(engine.list('proposal').map((p) => p.id)).toEqual(
        type === 'proposal.created' ? ['pr1'] : [],
      );

      await engine.settle(mutation.client_mutation_id, { status: 'proposed', seq: 11 });
      expect(engine.pendingMutations).toEqual([]);
      expect(engine.get('item', 'i1')?.title).toBe('Draft');
      expect(changes).toContainEqual({
        type: 'outcome',
        outcome: { mutation, status: 'proposed' },
      });
    },
  );

  it('only moves the cursor for events about things it does not sync', async () => {
    await engine.applyEvents([
      {
        seq: 11,
        id: 'e11',
        type: 'agent.updated',
        schema_version: 1,
        workspace_id: 'w',
        occurred_at: '2026-12-02T20:00:00Z',
        actor: { id: 'a', kind: 'human' },
        subject: { kind: 'agent', id: 'ag1' },
        payload: { changes: { display_name: { from: 'Bot', to: 'Triage bot' } } },
      },
    ]);
    expect(engine.lastSeq).toBe(11);
    expect(engine.list('agent')).toEqual([]);
    expect(engine.list('item')).toEqual([{ id: 'i1', project_id: 'p1', title: 'Draft' }]);
  });

  it('keeps optimistic changes on top of other actors’ events', async () => {
    await engine.mutate('setTitle', { item_id: 'i1', title: 'Mine' });
    await engine.applyEvents([updated(11, 'i1', 'Theirs')]);
    expect(engine.get('item', 'i1')?.title).toBe('Mine');
  });

  it('skips events it has already applied, so replays are harmless', async () => {
    await engine.applyEvents([updated(11, 'i1', 'Eleven')]);
    await engine.applyEvents([updated(11, 'i1', 'Replayed'), updated(12, 'i1', 'Twelve')]);
    expect(engine.get('item', 'i1')?.title).toBe('Twelve');
    expect(engine.lastSeq).toBe(12);
  });

  it('applies events in seq order regardless of arrival order', async () => {
    await engine.applyEvents([updated(13, 'i1', 'Last'), updated(12, 'i1', 'First')]);
    expect(engine.get('item', 'i1')?.title).toBe('Last');
  });

  it('survives a restart with its records, cursor and pending queue', async () => {
    const mutation = await engine.mutate('setTitle', { item_id: 'i1', title: 'Offline edit' });
    await engine.applyEvents([updated(11, 'i1', 'Server')]);

    const restarted = await makeEngine();
    expect(restarted.lastSeq).toBe(11);
    expect(restarted.pendingMutations).toEqual([mutation]);
    expect(restarted.get('item', 'i1')?.title).toBe('Offline edit');
  });

  it('removes records missing from a new snapshot but keeps pending mutations', async () => {
    await engine.mutate('setTitle', { item_id: 'i2', title: 'Ghost' });
    await engine.applySnapshot(itemSnapshot([{ id: 'i2', title: 'Two' }], 20));

    expect(engine.get('item', 'i1')).toBeUndefined();
    expect(engine.get('item', 'i2')?.title).toBe('Ghost');
    const restarted = await makeEngine();
    expect(restarted.get('item', 'i1')).toBeUndefined();
  });

  it('purges revoked data from the view and from storage', async () => {
    await engine.applyEvents([
      {
        ...updated(11, 'p1', ''),
        type: 'access.revoked',
        subject: { kind: 'project', id: 'p1' },
        payload: {},
      },
    ]);
    expect(engine.get('item', 'i1')).toBeUndefined();
    expect((await storage.load()).records).toEqual([]);
  });

  it('resets everything', async () => {
    await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });
    await engine.reset();

    expect(engine.lastSeq).toBeNull();
    expect(engine.list('item')).toEqual([]);
    expect(engine.pendingMutations).toEqual([]);
    expect(await storage.load()).toEqual({ records: [], pending: [], cursor: null });
    expect(changes.at(-1)).toEqual({ type: 'reset' });
  });

  it('reports the events it applied once per batch, after the view', async () => {
    changes.length = 0;
    await engine.applyEvents([updated(12, 'i1', 'B'), updated(11, 'i1', 'A')]);
    expect(changes.map((c) => c.type)).toEqual(['view', 'events']);
    expect(changes[1]).toEqual({
      type: 'events',
      events: [
        {
          type: 'item.updated',
          subject: { kind: 'item', id: 'i1', project_id: 'p1' },
          actor: { id: 'a', kind: 'human' },
          own: false,
        },
        {
          type: 'item.updated',
          subject: { kind: 'item', id: 'i1', project_id: 'p1' },
          actor: { id: 'a', kind: 'human' },
          own: false,
        },
      ],
    });
  });

  it('says which applied events confirm a change made on this device', async () => {
    await engine.mutate('setTitle', { item_id: 'i1', title: 'Mine' });
    const [mine] = engine.pendingMutations;
    changes.length = 0;
    await engine.applyEvents([
      updated(11, 'i1', 'Mine', mine!.client_mutation_id),
      updated(12, 'i1', 'Theirs'),
    ]);
    const events = changes.find((c) => c.type === 'events');
    expect(events?.type === 'events' && events.events.map((e) => e.own)).toEqual([true, false]);
  });

  it('reports no events when every event was applied already', async () => {
    await engine.applyEvents([updated(11, 'i1', 'A')]);
    changes.length = 0;
    await engine.applyEvents([updated(11, 'i1', 'A')]);
    expect(changes.map((c) => c.type)).toEqual(['view']);
  });

  describe('a mutation with events about other subjects', () => {
    // Its events about other subjects come first; the one about its own subject comes last.
    beforeEach(async () => {
      await engine.applySnapshot(
        itemSnapshot(
          [
            { id: 'i1', project_id: 'p1', title: 'Draft' },
            { id: 'i2', project_id: 'p1', title: 'Child' },
          ],
          10,
        ),
      );
      await engine.mutate('setTitle', { item_id: 'i1', title: 'Final' });
    });

    it('stays pending after an event about another subject', async () => {
      await engine.applyEvents([updated(11, 'i2', 'Child')], {});
      expect(engine.pendingMutations.map((m) => m.client_mutation_id)).toEqual(['m1']);
      expect(engine.get('item', 'i1')?.title).toBe('Final');
    });

    it('is confirmed by its event about its own subject', async () => {
      await engine.applyEvents([updated(11, 'i2', 'Child', 'm1')]);
      expect(engine.pendingMutations).toHaveLength(1);
      await engine.applyEvents([updated(12, 'i1', 'Final', 'm1')]);
      expect(engine.pendingMutations).toEqual([]);
    });

    it('is confirmed when an event that is not its own follows', async () => {
      await engine.applyEvents([updated(11, 'i2', 'Child', 'm1')]);
      await engine.applyEvents([updated(12, 'i2', 'Other')]);
      expect(engine.pendingMutations).toEqual([]);
    });

    it('is confirmed at the end of a page that caught up', async () => {
      await engine.applyEvents([updated(11, 'i2', 'Child', 'm1')], { caughtUp: false });
      expect(engine.pendingMutations).toHaveLength(1);
      await engine.applyEvents([], { caughtUp: true });
      expect(engine.pendingMutations).toEqual([]);
    });

    it('is confirmed by a snapshot, which holds all of its events', async () => {
      await engine.applyEvents([updated(11, 'i2', 'Child', 'm1')]);
      await engine.applySnapshot(
        itemSnapshot([{ id: 'i1', project_id: 'p1', title: 'Final' }], 12),
      );
      expect(engine.pendingMutations).toEqual([]);
    });
  });
});
