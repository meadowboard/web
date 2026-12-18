import { uuidv7 } from './id/uuidv7.ts';
import type { LocalRecord, Mutation, MutationResult, Snapshot, SyncEvent } from './protocol.ts';
import { isDeferred } from './protocol.ts';
import type { StorageBatch, StoredRecord, SyncStorage } from './storage/storage.ts';
import {
  applyEvent,
  cloneTables,
  FAVORITES,
  LISTED_KINDS,
  listRecords,
  getRecord,
  PREFERENCES,
  itemLinkId,
  putRecord,
  SNAPSHOT_TABLES,
  type RecordKey,
  type Tables,
} from './tables.ts';

/** What an optimistic effect may know besides the view and the args. */
export interface EffectContext {
  /** The actor the client is signed in as, for effects that record an author. */
  actorId: string | undefined;
  mutation: Mutation;
}

/**
 * Applies a mutation's optimistic effect to the local view. Must match the mutation spec,
 * must do nothing when its target is missing, and must never change `version`.
 */
export type OptimisticEffect = (
  view: Tables,
  args: Record<string, unknown>,
  context: EffectContext,
) => void;

export interface SyncEngineOptions {
  storage: SyncStorage;
  /** Optimistic effects by mutation name. Mutations without one only change state once confirmed. */
  effects?: Record<string, OptimisticEffect>;
  /** The signed-in actor, passed to effects. */
  actorId?: string;
  /** Creates `client_mutation_id`s. Defaults to UUIDv7. */
  newId?: () => string;
  /** Current time, for `issued_at`. Defaults to the system clock. */
  now?: () => Date;
}

/** A mutation that left the queue without being applied. Show these to the user. */
export interface MutationOutcome {
  mutation: Mutation;
  status: 'rejected' | 'conflict' | 'proposed' | 'discarded';
  reason_key?: string;
}

export type SyncChange =
  | { type: 'view' }
  | { type: 'outcome'; outcome: MutationOutcome }
  | { type: 'reset' }
  /**
   * The events one `applyEvents` call applied, in `seq` order, after their `view` change.
   * Use it as a hint to refetch what isn't synced, such as change sets or automations.
   */
  | { type: 'events'; events: readonly AppliedEvent[] };

/** An applied event, as `SyncChange` `events` reports it. */
export interface AppliedEvent {
  type: string;
  subject: SyncEvent['subject'];
  /** Who made the change. */
  actor: SyncEvent['actor'];
  /** Whether the change came from a mutation made on this device. */
  own: boolean;
}

/** Turns a `Snapshot` into stored records, one per row. */
export function snapshotRecords(snapshot: Snapshot): StoredRecord[] {
  const records: StoredRecord[] = [];
  for (const [table, kind] of Object.entries(SNAPSHOT_TABLES)) {
    for (const row of (snapshot[table as keyof typeof SNAPSHOT_TABLES] ?? []) as LocalRecord[]) {
      const record = kind === 'item_link' ? { ...row, id: itemLinkId(row as never) } : row;
      records.push({ kind, record });
    }
  }
  if (snapshot.favorites)
    records.push({ kind: FAVORITES.kind, record: { id: FAVORITES.id, list: snapshot.favorites } });
  if (snapshot.preferences)
    records.push({
      kind: PREFERENCES.kind,
      record: { id: PREFERENCES.id, values: snapshot.preferences },
    });
  return records;
}

/** Every string inside a value, for finding the ids a mutation's args refer to. */
function stringsIn(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, into);
  else if (value && typeof value === 'object')
    for (const v of Object.values(value)) stringsIn(v, into);
  return into;
}

/**
 * The client side of the sync protocol (`specs/mutations-and-sync.md`, "Client sync"),
 * independent of transport and UI.
 *
 * It keeps two layers: the **confirmed** state, built only from server snapshots and events,
 * and the **queue** of local mutations. The visible **view** is the confirmed state with every
 * queued mutation's optimistic effect replayed on top, in order. A mutation leaves the queue
 * once the last of its own events is applied, when its `applied` result's `seq` has been
 * reached, or with
 * an outcome (rejected, conflict, proposed, or discarded after a purge); leaving the queue
 * removes its effect from the view without any undo logic.
 */
export class SyncEngine {
  private confirmed: Tables = new Map();
  private pending: Mutation[] = [];
  /** `applied` results whose `seq` the cursor has not reached yet, by client_mutation_id. */
  private appliedAt = new Map<string, number>();
  /**
   * The queued mutation whose events are being applied. A mutation's events are consecutive,
   * so it is confirmed once something that is not one of its events follows.
   */
  private open: string | null = null;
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

  /** The signed-in actor, if any (see `SyncEngineOptions.actorId`). */
  get actorId(): string | undefined {
    return this.options.actorId;
  }

  /** Mutations in the queue, oldest first. */
  get pendingMutations(): readonly Mutation[] {
    return this.pending;
  }

  /** Queued mutations the server has not answered yet. Send (or resend) these in order. */
  get unanswered(): readonly Mutation[] {
    return this.pending.filter((m) => !this.appliedAt.has(m.client_mutation_id));
  }

  get(kind: string, id: string): LocalRecord | undefined {
    return getRecord(this.view, kind, id);
  }

  list(kind: string): LocalRecord[] {
    return [...(this.view.get(kind)?.values() ?? [])];
  }

  /** The confirmed version of a record, without optimistic effects. Send it as `base`. */
  getConfirmed(kind: string, id: string): LocalRecord | undefined {
    return getRecord(this.confirmed, kind, id);
  }

  subscribe(listener: (change: SyncChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Replaces the confirmed state with a server snapshot. The queue is kept and re-applied. */
  async applySnapshot(snapshot: Snapshot): Promise<void> {
    const records = snapshotRecords(snapshot);
    const before = this.confirmed;
    this.confirmed = new Map();
    for (const { kind, record } of records) putRecord(this.confirmed, kind, record);
    // Notifications and proposals are not in snapshots; keep the ones already here.
    for (const kind of LISTED_KINDS) {
      for (const record of listRecords(before, kind)) putRecord(this.confirmed, kind, record);
    }
    const removed: RecordKey[] = [];
    for (const [kind, map] of before) {
      for (const id of map.keys())
        if (!getRecord(this.confirmed, kind, id)) removed.push({ kind, id });
    }
    this.cursor = snapshot.seq;
    // A snapshot holds all of a mutation's events or none, and it holds the open one's.
    const confirmedIds = [...this.closeOpen(), ...this.confirmReached()];
    await this.options.storage.write({
      put: records,
      delete: removed,
      deletePending: confirmedIds,
      cursor: snapshot.seq,
    });
    this.rebuildView();
    this.emit({ type: 'view' });
  }

  /**
   * Applies server events in `seq` order. Events at or below the cursor were applied already
   * and are skipped, so replays are harmless. A mutation's events are consecutive and may be
   * several (a move also detaches the item's children), with the event about its own subject
   * last. So one of our mutations is confirmed by its event about a subject its args name,
   * when an event that isn't one of its own follows its events, when its result's `seq` is reached,
   * or, with `caughtUp` (a pull-feed page that reached the head of the log), at the end of the
   * batch. Until then its optimistic effect stays, so the item doesn't flicker back between
   * its events. `proposal.*` events never confirm: they carry the id of the mutation behind
   * the proposal, but only the mutation's result settles it.
   * `access.revoked` also discards queued mutations that refer to anything it purged, so
   * nothing is sent about data the user can no longer see.
   */
  async applyEvents(events: SyncEvent[], options: { caughtUp?: boolean } = {}): Promise<void> {
    const touched = new Map<string, RecordKey>();
    const removed = new Map<string, RecordKey>();
    const deletePending: string[] = [];
    const discarded: Mutation[] = [];
    const applied: AppliedEvent[] = [];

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
      const id = event.mutation?.client_mutation_id;
      if (this.open !== null && id !== this.open) deletePending.push(...this.closeOpen());
      const own = id !== undefined && this.pending.some((m) => m.client_mutation_id === id);
      const mutation = event.type.startsWith('proposal.')
        ? undefined
        : this.pending.find((m) => m.client_mutation_id === id);
      // The event about the mutation's own subject, one its args name, is its last.
      if (mutation && stringsIn(mutation.args).has(event.subject.id)) {
        deletePending.push(...this.leaveQueue((m) => m === mutation));
      } else if (mutation) {
        this.open = mutation.client_mutation_id;
      }
      if (event.type === 'access.revoked' && result.removed.length > 0) {
        const gone = new Set(result.removed.map((key) => key.id));
        const refersToGone = (m: Mutation) => [...stringsIn(m.args)].some((id) => gone.has(id));
        discarded.push(...this.pending.filter(refersToGone));
        deletePending.push(...this.leaveQueue(refersToGone));
      }
      this.cursor = event.seq;
      applied.push({ type: event.type, subject: event.subject, actor: event.actor, own });
    }
    if (options.caughtUp) deletePending.push(...this.closeOpen());
    deletePending.push(...this.confirmReached());

    const batch: StorageBatch = {
      put: [],
      delete: [...removed.values()],
      deletePending,
      cursor: this.cursor,
    };
    for (const key of touched.values()) {
      const record = getRecord(this.confirmed, key.kind, key.id);
      if (record) batch.put!.push({ kind: key.kind, record });
    }
    await this.options.storage.write(batch);
    this.rebuildView();
    this.emit({ type: 'view' });
    for (const mutation of discarded) {
      this.emit({ type: 'outcome', outcome: { mutation, status: 'discarded' } });
    }
    if (applied.length > 0) this.emit({ type: 'events', events: applied });
  }

  /**
   * Adds records of a kind that snapshots leave out (`LISTED_KINDS`), as read from their own
   * list endpoint. A record already known locally is kept: it came from an event, which is at
   * least as new as the list. Records the list no longer has are left for events to remove.
   */
  async seed(kind: (typeof LISTED_KINDS)[number], records: LocalRecord[]): Promise<void> {
    const added = records.filter((record) => !getRecord(this.confirmed, kind, record.id));
    if (added.length === 0) return;
    for (const record of added) putRecord(this.confirmed, kind, record);
    await this.options.storage.write({ put: added.map((record) => ({ kind, record })) });
    this.rebuildView();
    this.emit({ type: 'view' });
  }

  /** Builds a mutation, queues it and applies its optimistic effect. Returns it for sending. */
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
    await this.enqueue(mutation);
    return mutation;
  }

  /** Queues a mutation that is already built, and applies its optimistic effect. */
  async enqueue(mutation: Mutation): Promise<void> {
    this.pending = [...this.pending, mutation];
    await this.options.storage.write({ putPending: [mutation] });
    this.rebuildView();
    this.emit({ type: 'view' });
  }

  /**
   * Records the server's answer to a sent mutation. `applied` confirms it once the cursor
   * reaches the result's `seq` (at once if it already has: a no-op emits no event).
   * `rejected`, `conflict` and `proposed` take it out of the queue, which rolls the view back,
   * and are reported as outcomes. A deferred result (`problem.rate_limited`) changes nothing:
   * the mutation stays queued with its effect, and stays in `unanswered` to be resent.
   */
  async settle(clientMutationId: string, result: MutationResult): Promise<void> {
    const mutation = this.pending.find((m) => m.client_mutation_id === clientMutationId);
    if (!mutation || isDeferred(result)) return;
    if (result.status === 'applied') {
      // Without a seq there is nothing to wait for.
      this.appliedAt.set(clientMutationId, result.seq ?? this.cursor ?? 0);
      const confirmedIds = this.confirmReached();
      if (confirmedIds.length === 0) return;
      await this.options.storage.write({ deletePending: confirmedIds });
      this.rebuildView();
      this.emit({ type: 'view' });
      return;
    }
    this.leaveQueue((m) => m === mutation);
    await this.options.storage.write({ deletePending: [clientMutationId] });
    this.rebuildView();
    this.emit({ type: 'view' });
    this.emit({
      type: 'outcome',
      outcome: {
        mutation,
        status: result.status,
        ...(result.reason_key ? { reason_key: result.reason_key } : {}),
      },
    });
  }

  /** Deletes all local data, for sign-out. */
  async reset(): Promise<void> {
    await this.options.storage.clear();
    this.confirmed = new Map();
    this.pending = [];
    this.appliedAt.clear();
    this.open = null;
    this.cursor = null;
    this.rebuildView();
    this.emit({ type: 'reset' });
  }

  /** Removes matching mutations from the queue and returns their ids. */
  private leaveQueue(match: (m: Mutation) => boolean): string[] {
    const leaving = this.pending.filter(match).map((m) => m.client_mutation_id);
    if (leaving.length === 0) return leaving;
    this.pending = this.pending.filter((m) => !match(m));
    for (const id of leaving) {
      this.appliedAt.delete(id);
      if (id === this.open) this.open = null;
    }
    return leaving;
  }

  /** Confirms the mutation whose events were being applied, now that they are all in. */
  private closeOpen(): string[] {
    const open = this.open;
    if (open === null) return [];
    this.open = null;
    return this.leaveQueue((m) => m.client_mutation_id === open);
  }

  /** Confirms `applied` mutations whose result `seq` the cursor has reached. */
  private confirmReached(): string[] {
    const cursor = this.cursor;
    if (cursor === null) return [];
    return this.leaveQueue((m) => {
      const seq = this.appliedAt.get(m.client_mutation_id);
      return seq !== undefined && seq <= cursor;
    });
  }

  private rebuildView(): void {
    const view = cloneTables(this.confirmed);
    for (const mutation of this.pending) {
      this.options.effects?.[mutation.name]?.(view, mutation.args, {
        actorId: this.options.actorId,
        mutation,
      });
    }
    this.view = view;
  }

  private emit(change: SyncChange): void {
    for (const listener of this.listeners) listener(change);
  }
}
