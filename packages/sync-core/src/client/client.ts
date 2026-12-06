import type { SyncEngine } from '../engine.ts';
import { isDeferred, type Mutation } from '../protocol.ts';
import { CursorTooOldError, type SyncTransport } from './transport.ts';

export type SyncStatus = 'idle' | 'syncing' | 'offline';

export interface SyncClientOptions {
  engine: SyncEngine;
  transport: SyncTransport;
  /** Project ids to sync. */
  scopes: readonly string[];
  /** Events per request. The server allows at most 1000. */
  pageSize?: number;
  /** Delay before the first retry after a failure; doubles up to `maxRetryMs`. */
  retryMs?: number;
  maxRetryMs?: number;
  /** How often to pull while idle, for transports without push. 0 turns polling off. */
  pollMs?: number;
  /** Random number in [0, 1), for retry jitter. */
  random?: () => number;
  /** Current time in milliseconds, for deferrals. */
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

/**
 * Keeps a {@link SyncEngine} in step with the server: bootstraps from a snapshot,
 * sends queued mutations in order, pulls events, and retries with backoff while
 * offline. Mutations are idempotent by `client_mutation_id`, so resending after a
 * failure is safe.
 */
export class SyncClient {
  private readonly engine: SyncEngine;
  private readonly transport: SyncTransport;
  private readonly options: SyncClientOptions;
  private running: Promise<void> | undefined;
  private again = false;
  private timer: unknown;
  private failures = 0;
  private started = false;
  private after: number | null = null;
  /** After a deferred result, nothing is sent before this time. */
  private deferredUntil = 0;
  private currentStatus: SyncStatus = 'idle';
  private readonly listeners = new Set<(status: SyncStatus) => void>();

  constructor(options: SyncClientOptions) {
    this.options = options;
    this.engine = options.engine;
    this.transport = options.transport;
  }

  get status(): SyncStatus {
    return this.currentStatus;
  }

  /** Calls `listener` whenever the status changes. Returns an unsubscribe function. */
  onStatus(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Starts syncing now and keeps going (polling and retrying) until {@link stop}. */
  start(): Promise<void> {
    this.started = true;
    return this.sync();
  }

  stop(): void {
    this.started = false;
    this.cancelTimer();
  }

  /** Queues a mutation locally and starts sending it. */
  async mutate(
    name: string,
    args: Record<string, unknown>,
    options?: { version?: number; base?: Record<string, unknown> },
  ): Promise<Mutation> {
    const mutation = await this.engine.mutate(name, args, options);
    void this.sync();
    return mutation;
  }

  /**
   * Runs one sync cycle. Calls made while a cycle runs are coalesced into one more
   * cycle afterwards. Never rejects: failures switch to `offline` and schedule a retry.
   */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.cancelTimer();
    this.running = this.loop().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      this.setStatus('syncing');
      try {
        if (this.engine.lastSeq === null) await this.bootstrap();
        await this.push();
        await this.pull();
        this.failures = 0;
        this.setStatus('idle');
      } catch (error) {
        this.failures += 1;
        this.setStatus('offline');
        // A transport error may say how long to wait (HttpError's `Retry-After`).
        const retryAfter = (error as { retryAfterMs?: unknown } | null)?.retryAfterMs;
        this.schedule(Math.max(this.retryDelay(), typeof retryAfter === 'number' ? retryAfter : 0));
        return;
      }
    } while (this.again);
    // Come back for a deferred mutation, or to poll, whichever is sooner.
    const deferred = this.deferredUntil - this.now();
    const next = Math.min(deferred > 0 ? deferred : Infinity, this.options.pollMs || Infinity);
    if (next < Infinity) this.schedule(next);
  }

  private async bootstrap(): Promise<void> {
    const snapshot = await this.transport.snapshot(this.options.scopes);
    await this.engine.applySnapshot(snapshot);
    this.after = snapshot.seq;
  }

  private async push(): Promise<void> {
    // Answered mutations drop out of `unanswered`, so nothing is sent twice in one connection;
    // after a failure, everything still unanswered is resent in order.
    if (this.now() < this.deferredUntil) return;
    for (const mutation of this.engine.unanswered) {
      const result = await this.transport.submit(mutation);
      await this.engine.settle(mutation.client_mutation_id, result);
      if (isDeferred(result)) {
        // It stays queued; stop there so nothing overtakes it, and resend it later.
        this.deferredUntil = this.now() + Math.max(1, result.retry_after_seconds ?? 1) * 1000;
        return;
      }
    }
  }

  private async pull(): Promise<void> {
    const limit = this.options.pageSize ?? 500;
    for (;;) {
      const after = Math.max(this.engine.lastSeq ?? 0, this.after ?? 0);
      let page;
      try {
        page = await this.transport.events(after, limit);
      } catch (error) {
        if (!(error instanceof CursorTooOldError)) throw error;
        await this.bootstrap();
        continue;
      }
      const caughtUp = page.events.length < limit;
      if (page.events.length > 0) await this.engine.applyEvents(page.events, { caughtUp });
      this.after = Math.max(page.next_after, this.engine.lastSeq ?? 0);
      if (caughtUp) return;
    }
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private retryDelay(): number {
    const base = this.options.retryMs ?? 1000;
    const max = this.options.maxRetryMs ?? 60_000;
    const delay = Math.min(max, base * 2 ** (this.failures - 1));
    // Full jitter on the upper half, so many clients don't retry in lockstep.
    return Math.round(delay / 2 + (this.options.random ?? Math.random)() * (delay / 2));
  }

  private schedule(ms: number): void {
    if (!this.started) return;
    this.cancelTimer();
    const set = this.options.setTimer ?? ((run, delay) => setTimeout(run, delay));
    this.timer = set(() => {
      this.timer = undefined;
      void this.sync();
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timer === undefined) return;
    (this.options.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(
      this.timer,
    );
    this.timer = undefined;
  }

  private setStatus(status: SyncStatus): void {
    if (status === this.currentStatus) return;
    this.currentStatus = status;
    for (const listener of this.listeners) listener(status);
  }
}
