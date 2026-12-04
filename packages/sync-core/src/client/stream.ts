import type { SyncEngine } from '../engine.ts';
import {
  isDeferred,
  type Mutation,
  type MutationResult,
  type Snapshot,
  type SyncEvent,
} from '../protocol.ts';

/** The subprotocol from `specs/sync/stream.md`. */
export const SYNC_SUBPROTOCOL = 'meadowboard.sync.v1';

/** Another viewer's presence on an item (the `Presence` schema). */
export interface Presence {
  actor_id: string;
  item_id: string;
  state: 'viewing' | 'editing' | 'idle';
  field?: string | null;
  expires_at: string;
}

type ServerMessage =
  | { type: 'ready'; head_seq: number; heartbeat_seconds: number }
  | { type: 'event'; event: SyncEvent }
  | { type: 'result'; client_mutation_id: string; result: MutationResult }
  | { type: 'presence'; presence: Presence }
  | { type: 'pong'; nonce: string }
  | { type: 'error'; reason_key: string; detail?: string };

/** The part of the browser `WebSocket` the stream uses, so tests can provide a fake. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

const OPEN = 1;

export type StreamStatus =
  /** Opening the socket or waiting for `ready`. */
  | 'connecting'
  /** Live: events arrive as they happen. */
  | 'online'
  /** Not connected; a reconnect is scheduled. */
  | 'offline'
  /** The server rejected the credentials (close 4001). Sign in again, then `start()`. */
  | 'unauthorized'
  /** The caller may no longer see a project in scope (close 4003). Change the scopes, then `start()`. */
  | 'forbidden'
  /** The server reported a protocol error (close 4009). A bug; not retried. */
  | 'failed'
  | 'stopped';

export interface SyncStreamOptions {
  engine: SyncEngine;
  /** Project ids to sync. */
  scopes: readonly string[];
  /** Absolute `ws:`/`wss:` URL of `/v1/sync/stream`, without a query. */
  url: string;
  /** Loads a snapshot, for the first start and after `cursor_too_old` or `scope_forbidden`. */
  loadSnapshot: (scopes: readonly string[]) => Promise<Snapshot>;
  /** Opens a socket. Defaults to the global `WebSocket`. */
  connect?: (url: string, protocol: string) => SocketLike;
  /** Called for each presence message. */
  onPresence?: (presence: Presence) => void;
  /** Called with the status, for the UI. */
  onStatus?: (status: StreamStatus) => void;
  random?: () => number;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

/** A connection may have at most this many mutations without a result. */
export const MAX_IN_FLIGHT = 100;
const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60_000;
const RATE_LIMIT_WAIT_MS = 60_000;

/**
 * Keeps a {@link SyncEngine} live over the WebSocket stream (`specs/sync/stream.md`):
 * connects with the cursor and scope, applies events and results strictly in the order
 * they arrive, sends queued mutations (at most {@link MAX_IN_FLIGHT} without a result),
 * and reconnects with backoff, handling each close code as the spec says.
 */
export class SyncStream {
  private socket: SocketLike | undefined;
  private currentStatus: StreamStatus = 'stopped';
  private failures = 0;
  private timer: unknown;
  private watchdog: unknown;
  private heartbeatMs = 30_000;
  private lastMessageAt = 0;
  private inFlight = new Set<string>();
  /** While the server defers mutations (`problem.rate_limited`), nothing is sent until then. */
  private deferredUntil = 0;
  private resendTimer: unknown;
  /** Messages are applied one after another, in arrival order. */
  private chain: Promise<void> = Promise.resolve();
  private scopes: readonly string[];

  constructor(private readonly options: SyncStreamOptions) {
    this.scopes = options.scopes;
  }

  get status(): StreamStatus {
    return this.currentStatus;
  }

  /**
   * Replaces the synced projects. The next `start()` loads a snapshot for them, as the spec
   * requires when the scope changes.
   */
  async setScopes(scopes: readonly string[]): Promise<void> {
    this.stop();
    this.scopes = [...scopes];
    await this.options.engine.applySnapshot(await this.options.loadSnapshot(this.scopes));
  }

  /** Loads a snapshot if there is no cursor yet, then connects. */
  async start(): Promise<void> {
    this.failures = 0;
    await this.connectOrRetry();
  }

  private async connectOrRetry(): Promise<void> {
    this.cancelTimers();
    if (this.options.engine.lastSeq === null) {
      try {
        await this.options.engine.applySnapshot(await this.options.loadSnapshot(this.scopes));
      } catch {
        this.setStatus('offline');
        this.scheduleReconnect(this.backoff());
        return;
      }
    }
    this.open();
  }

  stop(): void {
    this.cancelTimers();
    const socket = this.socket;
    this.socket = undefined;
    this.setStatus('stopped');
    if (socket) {
      socket.onclose = null;
      socket.close(1000);
    }
  }

  /** Queues a mutation locally and sends it if connected. */
  async mutate(
    name: string,
    args: Record<string, unknown>,
    options?: { version?: number; base?: Record<string, unknown> },
  ): Promise<Mutation> {
    const mutation = await this.options.engine.mutate(name, args, options);
    this.flush();
    return mutation;
  }

  /** Sends the user's presence on an item. */
  sendPresence(itemId: string, state: Presence['state'], field?: string): void {
    this.send({ type: 'presence', item_id: itemId, state, ...(field ? { field } : {}) });
  }

  private open(): void {
    const { engine, url } = this.options;
    const query = new URLSearchParams({
      after: String(engine.lastSeq ?? 0),
      scope: this.scopes.join(','),
    });
    const connect =
      this.options.connect ??
      ((target: string, protocol: string) =>
        new WebSocket(target, protocol) as unknown as SocketLike);
    this.setStatus('connecting');
    this.inFlight.clear();
    const socket = connect(`${url}?${query}`, SYNC_SUBPROTOCOL);
    this.socket = socket;
    this.lastMessageAt = this.now();
    socket.onopen = () => this.flush();
    socket.onmessage = (message) => {
      this.lastMessageAt = this.now();
      if (typeof message.data !== 'string') return;
      let parsed: ServerMessage;
      try {
        parsed = JSON.parse(message.data) as ServerMessage;
      } catch {
        return;
      }
      this.chain = this.chain.then(() => this.handle(parsed)).catch(() => undefined);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.chain = this.chain.then(() => this.closed(event.code));
    };
    socket.onerror = () => undefined;
  }

  private async handle(message: ServerMessage): Promise<void> {
    const { engine } = this.options;
    switch (message.type) {
      case 'ready':
        this.heartbeatMs = message.heartbeat_seconds * 1000;
        this.failures = 0;
        this.setStatus('online');
        this.armWatchdog();
        break;
      case 'event':
        await engine.applyEvents([message.event]);
        break;
      case 'result':
        this.inFlight.delete(message.client_mutation_id);
        if (isDeferred(message.result)) this.defer(message.result.retry_after_seconds);
        await engine.settle(message.client_mutation_id, message.result);
        this.flush();
        break;
      case 'presence':
        this.options.onPresence?.(message.presence);
        break;
      default:
        // `pong`, `error` (the close that follows carries the meaning) and unknown types.
        break;
    }
  }

  private async closed(code: number): Promise<void> {
    this.cancelTimers();
    this.inFlight.clear();
    if (this.currentStatus === 'stopped') return;
    switch (code) {
      case 4001:
        this.setStatus('unauthorized');
        return;
      case 4009:
        this.setStatus('failed');
        return;
      case 4003:
        this.setStatus('forbidden');
        return;
      case 4000:
        this.setStatus('offline');
        try {
          await this.options.engine.applySnapshot(await this.options.loadSnapshot(this.scopes));
          this.open();
        } catch {
          this.scheduleReconnect(this.backoff());
        }
        return;
      case 4008:
        this.setStatus('offline');
        this.scheduleReconnect(Math.max(RATE_LIMIT_WAIT_MS, this.backoff()));
        return;
      default:
        this.setStatus('offline');
        this.scheduleReconnect(this.backoff());
    }
  }

  /**
   * Holds back sending until `seconds` from now. The server answers every later mutation on
   * the connection the same way until the deferred one is resent, so the queue keeps its order.
   */
  private defer(seconds: number | undefined): void {
    const until = this.now() + Math.max(1, seconds ?? 1) * 1000;
    if (until <= this.deferredUntil) return;
    this.deferredUntil = until;
    this.clear(this.resendTimer);
    this.resendTimer = undefined;
  }

  /**
   * Sends unanswered mutations in order, keeping at most MAX_IN_FLIGHT without a result.
   * While deferred, it waits and resends everything still unanswered afterwards. Call it after
   * queueing a mutation on the engine directly instead of through {@link mutate}.
   */
  flush(): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== OPEN) return;
    const wait = this.deferredUntil - this.now();
    if (wait > 0) {
      this.resendTimer ??= this.set(() => {
        this.resendTimer = undefined;
        this.flush();
      }, wait);
      return;
    }
    for (const mutation of this.options.engine.unanswered) {
      if (this.inFlight.size >= MAX_IN_FLIGHT) break;
      if (this.inFlight.has(mutation.client_mutation_id)) continue;
      this.inFlight.add(mutation.client_mutation_id);
      socket.send(JSON.stringify({ type: 'mutation', mutation }));
    }
  }

  private send(message: object): void {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(message));
  }

  /** 1 s doubling to 60 s, with ±20% jitter. */
  private backoff(): number {
    const base = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** this.failures);
    this.failures += 1;
    const jitter = 1 + ((this.options.random ?? Math.random)() * 0.4 - 0.2);
    return Math.round(base * jitter);
  }

  /** Closes and reconnects when nothing has arrived for twice the heartbeat. */
  private armWatchdog(): void {
    this.clear(this.watchdog);
    this.watchdog = this.set(() => {
      if (this.now() - this.lastMessageAt >= 2 * this.heartbeatMs) {
        this.socket?.close(4100, 'heartbeat timeout');
        return;
      }
      this.armWatchdog();
    }, this.heartbeatMs);
  }

  private scheduleReconnect(ms: number): void {
    this.clear(this.timer);
    this.timer = this.set(() => {
      this.timer = undefined;
      void this.connectOrRetry();
    }, ms);
  }

  private cancelTimers(): void {
    this.clear(this.timer);
    this.clear(this.watchdog);
    this.clear(this.resendTimer);
    this.timer = undefined;
    this.watchdog = undefined;
    this.resendTimer = undefined;
  }

  private set(run: () => void, ms: number): unknown {
    return (this.options.setTimer ?? ((fn, delay) => setTimeout(fn, delay)))(run, ms);
  }

  private clear(timer: unknown): void {
    if (timer === undefined) return;
    (this.options.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(timer);
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private setStatus(status: StreamStatus): void {
    if (status === this.currentStatus) return;
    this.currentStatus = status;
    this.options.onStatus?.(status);
  }
}
