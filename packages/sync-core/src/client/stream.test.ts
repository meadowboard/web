import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { itemEffects } from '../effects/items.ts';
import { SyncEngine } from '../engine.ts';
import type { SyncEvent } from '../protocol.ts';
import { MemoryStorage } from '../storage/memory.ts';
import { itemSnapshot } from '../test-helpers.ts';
import {
  MAX_IN_FLIGHT,
  SYNC_SUBPROTOCOL,
  SyncStream,
  type SocketLike,
  type StreamStatus,
} from './stream.ts';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closedWith: number | undefined;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  constructor(
    readonly url: string,
    readonly protocol: string,
  ) {}
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code = 1000) {
    this.closedWith = code;
  }
  // Test controls:
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

class Timers {
  queue: { run: () => void; ms: number }[] = [];
  set = (run: () => void, ms: number) => {
    const t = { run, ms };
    this.queue.push(t);
    return t;
  };
  clear = (t: unknown) => {
    this.queue = this.queue.filter((x) => x !== t);
  };
}

const event = (seq: number, title: string, clientMutationId?: string): SyncEvent => ({
  seq,
  id: `e${seq}`,
  type: 'item.updated',
  schema_version: 1,
  workspace_id: 'w',
  occurred_at: '2026-12-02T20:00:00Z',
  actor: { id: 'a', kind: 'human' },
  subject: { kind: 'item', id: 'i1', project_id: 'p1' },
  ...(clientMutationId
    ? { mutation: { name: 'updateItemFields', client_mutation_id: clientMutationId } }
    : {}),
  payload: { changes: { title: { from: 'x', to: title } }, version: seq },
});

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('SyncStream', () => {
  let engine: SyncEngine;
  let sockets: FakeSocket[];
  let timers: Timers;
  let statuses: StreamStatus[];
  let snapshots: number;
  let stream: SyncStream;
  let ids: number;
  let clock: number;

  beforeEach(async () => {
    ids = 0;
    clock = 0;
    engine = new SyncEngine({
      storage: new MemoryStorage(),
      effects: itemEffects,
      newId: () => `m${++ids}`,
    });
    await engine.load();
    sockets = [];
    timers = new Timers();
    statuses = [];
    snapshots = 0;
    stream = new SyncStream({
      engine,
      scopes: ['p1', 'p2'],
      url: 'wss://example.test/v1/sync/stream',
      loadSnapshot: async () => {
        snapshots += 1;
        return itemSnapshot(
          [{ id: 'i1', project_id: 'p1', title: 'Draft', version: 1 }],
          10 * snapshots,
        );
      },
      connect: (url, protocol) => {
        const socket = new FakeSocket(url, protocol);
        sockets.push(socket);
        return socket;
      },
      onStatus: (s) => statuses.push(s),
      random: () => 0.5,
      now: () => clock,
      setTimer: timers.set,
      clearTimer: timers.clear,
    });
  });

  const socket = () => sockets.at(-1)!;
  const title = () => engine.get('item', 'i1')?.title;

  async function connect() {
    await stream.start();
    socket().open();
    socket().receive({ type: 'ready', head_seq: engine.lastSeq, heartbeat_seconds: 30 });
    await settle();
  }

  it('bootstraps, then connects with the cursor, scope and subprotocol', async () => {
    await connect();
    expect(snapshots).toBe(1);
    expect(socket().url).toBe('wss://example.test/v1/sync/stream?after=10&scope=p1%2Cp2');
    expect(socket().protocol).toBe(SYNC_SUBPROTOCOL);
    expect(statuses).toEqual(['connecting', 'online']);
  });

  it('applies events in order and confirms a mutation by its event', async () => {
    await connect();
    const mutation = await stream.mutate('updateItemFields', {
      item_id: 'i1',
      fields: { title: 'Mine' },
    });
    expect(socket().sent).toEqual([{ type: 'mutation', mutation }]);
    expect(title()).toBe('Mine');
    socket().receive({ type: 'event', event: event(11, 'Theirs') });
    socket().receive({ type: 'event', event: event(12, 'Mine', 'm1') });
    socket().receive({
      type: 'result',
      client_mutation_id: 'm1',
      result: { status: 'applied', seq: 12 },
    });
    await settle();
    expect(engine.lastSeq).toBe(12);
    expect(engine.pendingMutations).toEqual([]);
    expect(title()).toBe('Mine');
  });

  it('flush() sends a mutation queued on the engine directly, once', async () => {
    await connect();
    const mutation = await engine.mutate('updateItemFields', {
      item_id: 'i1',
      fields: { title: 'Direct' },
    });
    expect(socket().sent).toEqual([]);
    stream.flush();
    stream.flush();
    expect(socket().sent).toEqual([{ type: 'mutation', mutation }]);
  });

  it('rolls back a rejected mutation from its result', async () => {
    await connect();
    await stream.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Nope' } });
    socket().receive({
      type: 'result',
      client_mutation_id: 'm1',
      result: { status: 'rejected', reason_key: 'permission.denied' },
    });
    await settle();
    expect(title()).toBe('Draft');
  });

  it('sends the queue in order when the socket opens, and resends unanswered ones after reconnecting', async () => {
    await stream.start();
    await engine.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'One' } });
    await engine.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Two' } });
    socket().open();
    expect(
      socket().sent.map((m) => (m.mutation as { client_mutation_id: string }).client_mutation_id),
    ).toEqual(['m1', 'm2']);
    socket().receive({
      type: 'result',
      client_mutation_id: 'm1',
      result: { status: 'applied', seq: 11 },
    });
    socket().drop(1006);
    await settle();
    expect(statuses.at(-1)).toBe('offline');
    expect(timers.queue.map((t) => t.ms)).toEqual([1000]);
    timers.queue.shift()!.run();
    await settle();
    expect(socket().url).toContain('after=10');
    socket().open();
    expect(
      socket().sent.map((m) => (m.mutation as { client_mutation_id: string }).client_mutation_id),
    ).toEqual(['m2']);
  });

  it('backs off from 1 s doubling to 60 s', async () => {
    await connect();
    const delays: number[] = [];
    for (let i = 0; i < 8; i++) {
      socket().drop(1006);
      await settle();
      const timer = timers.queue.shift()!;
      delays.push(timer.ms);
      timer.run();
      await settle();
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  });

  it('keeps at most 100 mutations without a result in flight', async () => {
    await connect();
    for (let i = 0; i < MAX_IN_FLIGHT + 5; i++) {
      await stream.mutate('updateItemFields', { item_id: 'i1', fields: { title: `T${i}` } });
    }
    expect(socket().sent).toHaveLength(MAX_IN_FLIGHT);
    socket().receive({
      type: 'result',
      client_mutation_id: 'm1',
      result: { status: 'applied', seq: 10 },
    });
    await settle();
    expect(socket().sent).toHaveLength(MAX_IN_FLIGHT + 1);
  });

  it.each([
    [4000, 'online', 2],
    [4001, 'unauthorized', 1],
    [4003, 'forbidden', 1],
    [4009, 'failed', 1],
  ] as const)(
    'close code %i: status %s, %i snapshot(s)',
    async (code, status, expectedSnapshots) => {
      await connect();
      socket().drop(code);
      await settle();
      if (code === 4000) {
        socket().open();
        socket().receive({ type: 'ready', head_seq: 20, heartbeat_seconds: 30 });
        await settle();
        expect(socket().url).toContain('after=20');
      }
      expect(statuses.at(-1)).toBe(status);
      expect(snapshots).toBe(expectedSnapshots);
      if (code !== 4000) expect(timers.queue).toEqual([]);
    },
  );

  it('holds back rate-limited mutations and resends them in order after retry_after_seconds', async () => {
    await connect();
    await stream.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'One' } });
    await stream.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Two' } });
    const sentIds = () =>
      socket().sent.map((m) => (m.mutation as { client_mutation_id: string }).client_mutation_id);
    expect(sentIds()).toEqual(['m1', 'm2']);
    for (const [id, seconds] of [
      ['m1', 2],
      ['m2', 3],
    ] as const) {
      socket().receive({
        type: 'result',
        client_mutation_id: id,
        result: {
          status: 'rejected',
          reason_key: 'problem.rate_limited',
          retry_after_seconds: seconds,
        },
      });
    }
    await settle();
    expect(sentIds()).toEqual(['m1', 'm2']);
    expect(title()).toBe('Two');
    expect(engine.pendingMutations.map((m) => m.client_mutation_id)).toEqual(['m1', 'm2']);
    await stream.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Three' } });
    expect(sentIds()).toEqual(['m1', 'm2']);

    const resend = timers.queue.find((t) => t.ms === 3000)!;
    clock = 3000;
    resend.run();
    expect(sentIds()).toEqual(['m1', 'm2', 'm1', 'm2', 'm3']);
  });

  it('waits at least 60 s after being rate limited', async () => {
    await connect();
    socket().drop(4008);
    await settle();
    expect(timers.queue.map((t) => t.ms)).toEqual([60000]);
  });

  it('closes and reconnects when nothing arrives for twice the heartbeat', async () => {
    await connect();
    const first = socket();
    clock = 30_000;
    timers.queue.shift()!.run();
    expect(first.closedWith).toBeUndefined();
    clock = 60_000;
    timers.queue.shift()!.run();
    expect(first.closedWith).toBe(4100);
  });

  it('passes presence on and sends its own', async () => {
    const seen: unknown[] = [];
    stream = new SyncStream({
      engine,
      scopes: ['p1'],
      url: 'wss://x/v1/sync/stream',
      loadSnapshot: async () => itemSnapshot([], 1),
      connect: (url, protocol) => {
        const s = new FakeSocket(url, protocol);
        sockets.push(s);
        return s;
      },
      onPresence: (p) => seen.push(p),
      setTimer: timers.set,
      clearTimer: timers.clear,
    });
    await stream.start();
    socket().open();
    const presence = {
      actor_id: 'a2',
      item_id: 'i1',
      state: 'editing',
      field: 'title',
      expires_at: '2026-12-02T20:00:30Z',
    };
    socket().receive({ type: 'presence', presence });
    socket().receive({ type: 'something-new' });
    await settle();
    stream.sendPresence('i1', 'viewing');
    expect(seen).toEqual([presence]);
    expect(socket().sent).toEqual([{ type: 'presence', item_id: 'i1', state: 'viewing' }]);
  });

  it('stop() closes normally and does not reconnect', async () => {
    await connect();
    const first = socket();
    stream.stop();
    expect(first.closedWith).toBe(1000);
    expect(statuses.at(-1)).toBe('stopped');
    expect(timers.queue).toEqual([]);
  });
});
