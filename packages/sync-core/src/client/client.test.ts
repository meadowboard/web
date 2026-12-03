import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { SyncEngine, type OptimisticEffect } from '../engine.ts';
import type { Mutation, MutationResult, Snapshot, SyncEvent } from '../protocol.ts';
import { itemSnapshot } from '../test-helpers.ts';
import { MemoryStorage } from '../storage/memory.ts';
import { getRecord, putRecord } from '../tables.ts';
import { SyncClient, type SyncStatus } from './client.ts';
import { CursorTooOldError, type EventPage, type SyncTransport } from './transport.ts';

const effects: Record<string, OptimisticEffect> = {
  setTitle(view, args) {
    const item = getRecord(view, 'item', String(args.item_id));
    if (item) putRecord(view, 'item', { ...item, title: args.title });
  },
};

/** A tiny in-memory server: one item, an event log, and switches for failures. */
class FakeServer implements SyncTransport {
  title = 'Draft';
  log: SyncEvent[] = [];
  seq = 10;
  compactedBefore = 0;
  online = true;
  reject = new Set<string>();
  /** Answered with problem.rate_limited: nothing is stored, so a resend can apply. */
  defer = new Set<string>();
  failWith: Error | undefined;
  submitted: string[] = [];
  results = new Map<string, MutationResult>();
  calls: string[] = [];

  private check(call: string) {
    this.calls.push(call);
    if (!this.online) throw new TypeError('Failed to fetch');
    if (this.failWith) throw this.failWith;
  }

  edit(title: string, clientMutationId?: string): SyncEvent {
    this.title = title;
    const event: SyncEvent = {
      seq: ++this.seq,
      id: `e${this.seq}`,
      type: 'item.updated',
      schema_version: 1,
      workspace_id: 'w',
      occurred_at: '2026-12-02T20:00:00Z',
      actor: { id: 'a', kind: 'human' },
      subject: { kind: 'item', id: 'i1', project_id: 'p1' },
      ...(clientMutationId
        ? { mutation: { name: 'setTitle', client_mutation_id: clientMutationId } }
        : {}),
      payload: { changes: { title: { from: null, to: title } } },
    };
    this.log.push(event);
    return event;
  }

  async snapshot(): Promise<Snapshot> {
    this.check('snapshot');
    return itemSnapshot([{ id: 'i1', project_id: 'p1', title: this.title }], this.seq);
  }

  async events(after: number, limit: number): Promise<EventPage> {
    this.check(`events>${after}`);
    if (after < this.compactedBefore) throw new CursorTooOldError();
    const events = this.log.filter((e) => e.seq > after).slice(0, limit);
    return { events, next_after: events.at(-1)?.seq ?? after };
  }

  async submit(mutation: Mutation): Promise<MutationResult> {
    this.check(`submit ${mutation.client_mutation_id}`);
    const id = mutation.client_mutation_id;
    this.submitted.push(id);
    if (this.defer.has(id)) {
      return { status: 'rejected', reason_key: 'problem.rate_limited', retry_after_seconds: 1 };
    }
    const known = this.results.get(id);
    if (known) return known;
    const result: MutationResult = this.reject.has(id)
      ? { status: 'rejected', reason_key: 'errors.forbidden' }
      : { status: 'applied', seq: this.edit(String(mutation.args.title), id).seq };
    this.results.set(id, result);
    return result;
  }
}

/** Timers that only fire when the test says so. */
class ManualTimers {
  queue: { run: () => void; ms: number }[] = [];
  setTimer = (run: () => void, ms: number) => {
    const timer = { run, ms };
    this.queue.push(timer);
    return timer;
  };
  clearTimer = (timer: unknown) => {
    this.queue = this.queue.filter((t) => t !== timer);
  };
  async fire() {
    const timer = this.queue.shift();
    timer?.run();
    return timer?.ms;
  }
}

describe('SyncClient', () => {
  let server: FakeServer;
  let timers: ManualTimers;
  let engine: SyncEngine;
  let client: SyncClient;
  let statuses: SyncStatus[];
  let ids: number;
  let clock: number;

  async function makeClient(storage = new MemoryStorage(), pageSize = 2) {
    engine = new SyncEngine({ storage, effects, newId: () => `m${++ids}` });
    await engine.load();
    client = new SyncClient({
      engine,
      transport: server,
      scopes: ['p1'],
      pageSize,
      retryMs: 1000,
      maxRetryMs: 8000,
      pollMs: 30_000,
      random: () => 1,
      now: () => clock,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    client.onStatus((s) => statuses.push(s));
  }

  const title = () => engine.get('item', 'i1')?.title;

  beforeEach(async () => {
    server = new FakeServer();
    timers = new ManualTimers();
    statuses = [];
    ids = 0;
    clock = 0;
    await makeClient();
  });

  it('bootstraps from a snapshot, then pulls only newer events', async () => {
    await client.start();
    expect(title()).toBe('Draft');
    expect(engine.lastSeq).toBe(10);
    server.edit('One');
    server.edit('Two');
    server.edit('Three');
    await client.sync();
    expect(title()).toBe('Three');
    expect(engine.lastSeq).toBe(13);
    expect(server.calls).toEqual(['snapshot', 'events>10', 'events>10', 'events>12']);
    expect(statuses).toEqual(['syncing', 'idle', 'syncing', 'idle']);
  });

  it('polls while idle and stops polling after stop()', async () => {
    await client.start();
    expect(timers.queue.map((t) => t.ms)).toEqual([30_000]);
    client.stop();
    expect(timers.queue).toEqual([]);
  });

  it('shows a mutation at once and confirms it from its own event', async () => {
    await client.start();
    const mutation = await client.mutate('setTitle', { item_id: 'i1', title: 'Mine' });
    expect(title()).toBe('Mine');
    await client.sync();
    expect(server.submitted).toEqual([mutation.client_mutation_id]);
    expect(engine.pendingMutations).toEqual([]);
    expect(title()).toBe('Mine');
  });

  it('rolls back a rejected mutation', async () => {
    await client.start();
    server.reject.add('m1');
    await client.mutate('setTitle', { item_id: 'i1', title: 'Nope' });
    await client.sync();
    expect(title()).toBe('Draft');
    expect(engine.pendingMutations).toEqual([]);
  });

  it('keeps mutations while offline, backs off, and sends them in order when back', async () => {
    await client.start();
    server.online = false;
    await client.mutate('setTitle', { item_id: 'i1', title: 'First' });
    await client.mutate('setTitle', { item_id: 'i1', title: 'Second' });
    await client.sync();
    expect(client.status).toBe('offline');
    expect(title()).toBe('Second');

    const delays: number[] = [timers.queue[0]!.ms];
    for (let i = 0; i < 4; i++) {
      await timers.fire();
      await client.sync();
      delays.push(timers.queue[0]!.ms);
    }
    expect(delays.slice(-3)).toEqual([8000, 8000, 8000]);
    for (let i = 1; i < delays.length; i++) {
      expect(delays[i]).toBe(Math.min(8000, delays[i - 1]! * 2));
    }

    server.online = true;
    await timers.fire();
    await client.sync();
    expect(client.status).toBe('idle');
    expect(server.submitted).toEqual(['m1', 'm2']);
    expect(engine.pendingMutations).toEqual([]);
    expect(title()).toBe('Second');
    expect(timers.queue.map((t) => t.ms)).toEqual([30_000]);
  });

  it('waits at least as long as Retry-After before trying again', async () => {
    await client.start();
    server.failWith = Object.assign(new Error('rate limited'), { retryAfterMs: 45_000 });
    await client.mutate('setTitle', { item_id: 'i1', title: 'Later' });
    await client.sync();
    expect(client.status).toBe('offline');
    expect(timers.queue.map((t) => t.ms)).toEqual([45_000]);
    expect(title()).toBe('Later');
  });

  it('stops at a deferred mutation, keeping it and those after it queued in order', async () => {
    await client.start();
    server.defer.add('m1');
    await client.mutate('setTitle', { item_id: 'i1', title: 'One' });
    await client.mutate('setTitle', { item_id: 'i1', title: 'Two' });
    await client.sync();
    expect(server.submitted).toEqual(['m1']);
    expect(engine.pendingMutations.map((m) => m.client_mutation_id)).toEqual(['m1', 'm2']);
    expect(title()).toBe('Two');
    expect(timers.queue.map((t) => t.ms)).toEqual([1000]);

    server.defer.clear();
    clock = 1000;
    await timers.fire();
    await client.sync();
    expect(server.submitted).toEqual(['m1', 'm1', 'm2']);
    expect(engine.pendingMutations).toEqual([]);
    expect(title()).toBe('Two');
  });

  it('resends a mutation whose answer was lost, and the server answers it once', async () => {
    await client.start();
    const original = server.submit.bind(server);
    let drop = true;
    server.submit = async (mutation) => {
      const result = await original(mutation);
      if (drop) {
        drop = false;
        throw new TypeError('Network lost');
      }
      return result;
    };
    await client.mutate('setTitle', { item_id: 'i1', title: 'Once' });
    await client.sync();
    await timers.fire();
    await client.sync();
    expect(server.submitted).toEqual(['m1', 'm1']);
    expect(server.log.filter((e) => e.mutation)).toHaveLength(1);
    expect(engine.pendingMutations).toEqual([]);
  });

  it('re-bootstraps when the cursor is too old and keeps pending mutations', async () => {
    await client.start();
    server.online = false;
    await client.mutate('setTitle', { item_id: 'i1', title: 'Local' });
    await client.sync();
    for (let i = 0; i < 5; i++) server.edit(`Remote ${i}`);
    server.compactedBefore = server.seq;
    server.online = true;
    server.reject.add('m1');
    await timers.fire();
    await client.sync();
    expect(server.calls.filter((c) => c === 'snapshot')).toHaveLength(2);
    expect(engine.lastSeq).toBe(15);
    expect(title()).toBe('Remote 4');
  });

  it('resumes from storage without a new snapshot', async () => {
    const storage = new MemoryStorage();
    await makeClient(storage);
    await client.start();
    server.edit('Later');
    await makeClient(storage);
    await client.start();
    expect(server.calls.filter((c) => c === 'snapshot')).toHaveLength(1);
    expect(title()).toBe('Later');
  });

  it('coalesces sync calls made while a cycle runs', async () => {
    await client.start();
    server.calls = [];
    await Promise.all([client.sync(), client.sync(), client.sync()]);
    expect(server.calls).toEqual(['events>10', 'events>10']);
  });
});
