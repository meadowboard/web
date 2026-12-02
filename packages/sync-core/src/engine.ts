import { uuidv7 } from './id/uuidv7.ts';
import type { LocalRecord, Mutation, MutationResult, SyncEvent } from './protocol.ts';
import type { StorageBatch, SyncStorage } from './storage/storage.ts';
import {
  applyEvent,
  cloneTables,
  getRecord,
  putRecord,
  type RecordKey,
  type Tables,
} from './tables.ts';

/** Applies a mutation's optimistic effect to the local view. Must match the mutation spec. */
export type OptimisticEffect = (view: Tables, args: Record<string, unknown>) => void;

export interface SyncEngineOptions {
  storage: SyncStorage;
  /** Optimistic effects by mutation name. Mutations without one only change state once confirmed. */
  effects?: Record<string, OptimisticEffect>;
  /** Creates `client_mutation_id`s. Defaults to UUIDv7. */
  newId?: () => string;
  /** Current time, for `issued_at`. Defaults to the system clock. */
  now?: () => Date;
}

export interface RejectedMutation {
  mutation: Mutation;
  result: MutationResult;
}

export type SyncChange =
  | { type: 'view' }
  | { type: 'rejected'; rejected: RejectedMutation }
  | { type: 'reset' };

/**
 * The client side of the sync protocol, independent of transport and UI.
 *
 * It keeps two layers: the **confirmed** state, built only from server snapshots and events,
 * and the **pending** queue of local mutations. The visible **view** is the confirmed state
 * with every pending mutation's optimistic effect replayed on top. Confirming a mutation
 * removes it from the queue once its event has been applied; rejecting it just removes it,
 * which rolls the view back without any undo logic.
 */
export class SyncEngine {
  private confirmed: Tables = new Map();
  private pending: Mutation[] = [];
  private cursor: number | null = null;
  private view: Tables = new Map();
  private listeners = new Set<(change: SyncChange) => void>();

  constructor(private readonly options: SyncEngineOptions) {}

  /** Loads the stored state. Call once before anything else. */
  async load(): Promise<void> {
    const state = await this.options.storage.load();
    this.confirmed = new Map();
    for (const { kind, record } of state.records) putRecord(this.confirmed, kind, record);
    this.pending = state.pending;
    this.cursor = state.cursor;
    this.rebuildView();
  }

  /** The `seq` to resume the event stream after, or null when a snapshot is needed. */
  get lastSeq(): number | null {
    return this.cursor;
  }

  /** Mutations waiting for the server, oldest first. Send them in this order. */
  get pendingMutations(): readonly Mutation[] {
    return this.pending;
  }

  get(kind: string, id: string): LocalRecord | undefined {
    return getRecord(this.view, kind, id);
  }

  list(kind: string): LocalRecord[] {
    return [...(this.view.get(kind)?.values() ?? [])];
  }

  subscribe(listener: (change: SyncChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Replaces the confirmed state with a server snapshot. Pending mutations are kept. */
  async applySnapshot(
    records: { kind: string; record: LocalRecord }[],
    seq: number,
  ): Promise<void> {
    const before = this.confirmed;
    this.confirmed = new Map();
    for (const { kind, record } of records) putRecord(this.confirmed, kind, record);
    const removed: RecordKey[] = [];
    for (const [kind, map] of before) {
      for (const id of map.keys())
        if (!getRecord(this.confirmed, kind, id)) removed.push({ kind, id });
    }
    this.cursor = seq;
    await this.options.storage.write({ put: records, delete: removed, cursor: seq });
    this.rebuildView();
    this.emit({ type: 'view' });
  }

  /**
   * Applies server events in `seq` order. Events at or below the cursor were applied already
   * and are skipped, so replays after a reconnect are harmless. An event that carries one of
   * our `client_mutation_id`s confirms that mutation.
   */
  async applyEvents(events: SyncEvent[]): Promise<void> {
    const batch: Required<Pick<StorageBatch, 'put' | 'delete' | 'deletePending'>> & StorageBatch = {
      put: [],
      delete: [],
      deletePending: [],
    };
    const touched = new Map<string, RecordKey>();
    const removed = new Map<string, RecordKey>();

    for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
      if (this.cursor !== null && event.seq <= this.cursor) continue;
      const result = applyEvent(this.confirmed, event);
      for (const key of result.put) {
        touched.set(`${key.kind}/${key.id}`, key);
        removed.delete(`${key.kind}/${key.id}`);
      }
      for (const key of result.removed) {
        removed.set(`${key.kind}/${key.id}`, key);
        touched.delete(`${key.kind}/${key.id}`);
      }
      const own = event.mutation?.client_mutation_id;
      if (own && this.pending.some((m) => m.client_mutation_id === own)) {
        this.pending = this.pending.filter((m) => m.client_mutation_id !== own);
        batch.deletePending.push(own);
      }
      this.cursor = event.seq;
    }

    for (const key of touched.values()) {
      const record = getRecord(this.confirmed, key.kind, key.id);
      if (record) batch.put.push({ kind: key.kind, record });
    }
    batch.delete.push(...removed.values());
    batch.cursor = this.cursor;
    await this.options.storage.write(batch);
    this.rebuildView();
    this.emit({ type: 'view' });
  }

  /** Queues a mutation, applies its optimistic effect and returns it for sending. */
  async mutate(
    name: string,
    args: Record<string, unknown>,
    options: { version?: number; base?: Record<string, unknown> } = {},
  ): Promise<Mutation> {
    const mutation: Mutation = {
      client_mutation_id: (this.options.newId ?? uuidv7)(),
      name,
      version: options.version ?? 1,
      args,
      ...(options.base ? { base: options.base } : {}),
      issued_at: (this.options.now?.() ?? new Date()).toISOString(),
    };
    this.pending = [...this.pending, mutation];
    await this.options.storage.write({ putPending: [mutation] });
    this.rebuildView();
    this.emit({ type: 'view' });
    return mutation;
  }

  /**
   * Records the server's answer to a sent mutation. `applied` and `proposed` wait for the
   * confirming event (a proposal never changes the item itself, so it is dropped from the
   * queue). `rejected` and `conflict` drop it at once, which rolls the view back.
   */
  async settle(clientMutationId: string, result: MutationResult): Promise<void> {
    const mutation = this.pending.find((m) => m.client_mutation_id === clientMutationId);
    if (!mutation || result.status === 'applied') return;
    this.pending = this.pending.filter((m) => m !== mutation);
    await this.options.storage.write({ deletePending: [clientMutationId] });
    this.rebuildView();
    this.emit({ type: 'view' });
    if (result.status === 'rejected' || result.status === 'conflict') {
      this.emit({ type: 'rejected', rejected: { mutation, result } });
    }
  }

  /** Deletes all local data, for sign-out or when the server says the cursor is too old. */
  async reset(): Promise<void> {
    await this.options.storage.clear();
    this.confirmed = new Map();
    this.pending = [];
    this.cursor = null;
    this.rebuildView();
    this.emit({ type: 'reset' });
  }

  private rebuildView(): void {
    const view = cloneTables(this.confirmed);
    for (const mutation of this.pending) {
      this.options.effects?.[mutation.name]?.(view, mutation.args);
    }
    this.view = view;
  }

  private emit(change: SyncChange): void {
    for (const listener of this.listeners) listener(change);
  }
}
