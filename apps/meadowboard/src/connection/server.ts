import {
  HttpTransport,
  type LocalRecord,
  type SyncEngine,
  SyncStream,
  type StreamStatus,
} from '@meadowboard/sync-core';
import { presenceStatusChanged, receivePresence, setPresenceSender } from '../presence.ts';

/** The API base. The server serves the web client and `/v1` from the same origin. */
export const API_BASE = '/v1';

/** The signed-in caller, as `GET /v1/me` returns it (the `Me` schema). */
export interface Me {
  actor: { id: string; kind: string; display_name?: string };
  on_behalf_of?: { id: string; kind: string };
  scopes: string[];
  role: 'owner' | 'admin' | 'member' | 'guest';
}

/**
 * What the app found when it started:
 * - `signed-in`: a server answered with the caller.
 * - `signed-out`: a server answered that sign-in is needed.
 * - `unreachable`: no answer (offline, or the server is down).
 * - `no-server`: something answered that is not the Meadowboard API, such as a static file
 *   host or the development server. The app then keeps its data on this device only.
 */
export type ServerState =
  | { kind: 'signed-in'; me: Me }
  | { kind: 'signed-out' }
  | { kind: 'unreachable' }
  | { kind: 'no-server' };

const isJson = (response: Response) =>
  /^application\/(problem\+)?json\b/.test(response.headers.get('content-type') ?? '');

/** Asks the server who is signed in. Never rejects. */
export async function probeServer(fetchFn: typeof fetch = fetch): Promise<ServerState> {
  let response: Response;
  try {
    response = await fetchFn(`${API_BASE}/me`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
  } catch {
    return { kind: 'unreachable' };
  }
  if (!isJson(response))
    return { kind: response.ok || response.status === 404 ? 'no-server' : 'unreachable' };
  if (response.status === 401) return { kind: 'signed-out' };
  if (!response.ok) return { kind: 'unreachable' };
  try {
    return { kind: 'signed-in', me: (await response.json()) as Me };
  } catch {
    return { kind: 'unreachable' };
  }
}

/** The account the app last signed in with, so it can open that account's data offline. */
export interface Account {
  host: string;
  actorId: string;
}

const ACCOUNT_KEY = 'meadowboard.account';

export function rememberAccount(account: Account): void {
  try {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  } catch {
    // Storage can be unavailable (private browsing); the app then needs the server to start.
  }
}

export function rememberedAccount(host: string): Account | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as Account | null;
    return value && value.host === host && typeof value.actorId === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function forgetAccount(): void {
  try {
    localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    // Nothing was stored.
  }
}

/**
 * The local database of one account on one workspace host. Keeping them apart means signing in
 * as someone else, or on another workspace, never mixes data.
 */
export function accountDatabase(account: Account): string {
  return `meadowboard:${account.host}:${account.actorId}`;
}

/** The snapshot and the stream accept at most this many projects. */
export const MAX_SCOPE = 100;

/** The ids of the projects the caller can see, archived ones included, at most {@link MAX_SCOPE}. */
export async function visibleProjectIds(fetchFn: typeof fetch = fetch): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ archived: 'true', limit: '200' });
    if (cursor) query.set('cursor', cursor);
    const response = await fetchFn(`${API_BASE}/projects?${query}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Listing projects failed: HTTP ${response.status}`);
    const page = (await response.json()) as {
      projects: { id: string }[];
      next_cursor: string | null;
    };
    ids.push(...page.projects.map((project) => project.id));
    cursor = page.next_cursor;
  } while (cursor && ids.length < MAX_SCOPE);
  return ids.slice(0, MAX_SCOPE);
}

/** The `ws:`/`wss:` URL of the sync stream on the page's own origin. */
export function streamUrl(location: Pick<Location, 'protocol' | 'host'>): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${API_BASE}/sync/stream`;
}

export interface Connection {
  readonly stream: SyncStream;
  stop(): void;
}

export interface ConnectOptions {
  fetch?: typeof fetch;
  location?: Pick<Location, 'protocol' | 'host'>;
  /** Builds the stream; tests pass a fake socket through it. */
  createStream?: (options: ConstructorParameters<typeof SyncStream>[0]) => SyncStream;
  onStatus?: (status: StreamStatus) => void;
}

/**
 * Keeps the engine in step with the server: loads the projects the caller can see, then follows
 * the sync stream for them. Changes the app queues on the engine are sent as soon as they are
 * made, and again after every reconnect, so they reach the server once it is back.
 */
export async function connect(
  engine: SyncEngine,
  options: ConnectOptions = {},
): Promise<Connection> {
  const fetchFn = options.fetch ?? fetch.bind(globalThis);
  const transport = new HttpTransport({ baseUrl: API_BASE, fetch: fetchFn });
  let scopes: string[] = [];
  try {
    scopes = await visibleProjectIds(fetchFn);
  } catch {
    // Offline: follow the projects this device already has; the stream retries until it can.
    scopes = engine.list('project').map((project) => project.id);
  }
  const streamOptions: ConstructorParameters<typeof SyncStream>[0] = {
    engine,
    scopes,
    url: streamUrl(options.location ?? globalThis.location),
    loadSnapshot: (requested) => transport.snapshot(requested),
    onStatus: (status) => {
      if (status === 'online' || status === 'offline') presenceStatusChanged(status === 'online');
      options.onStatus?.(status);
    },
    onPresence: receivePresence,
  };
  const stream = options.createStream?.(streamOptions) ?? new SyncStream(streamOptions);
  setPresenceSender((itemId, state, field) => stream.sendPresence(itemId, state, field));
  // Send whatever is unanswered after every change. Comparing counts misses a change queued
  // while an earlier one is answered, and flush() skips what is already in flight.
  const unsubscribe = engine.subscribe(() => {
    if (engine.unanswered.length > 0) stream.flush();
  });
  void stream.start();
  void loadInbox(engine, fetchFn);
  return {
    stream,
    stop() {
      unsubscribe();
      setPresenceSender(undefined);
      stream.stop();
    },
  };
}

/**
 * How the app starts, from what the server said:
 * - `sign-in`: show the sign-in screen.
 * - `account`: open the account's own data and sync it with the server. When the server is
 *   unreachable, this is the account last signed in on this device, and syncing resumes once
 *   the server is back.
 * - `local`: no server; keep the data on this device only.
 */
export type StartPlan =
  | { kind: 'sign-in' }
  | { kind: 'account'; account: Account }
  | { kind: 'local' };

export function planStart(state: ServerState, host: string): StartPlan {
  switch (state.kind) {
    case 'signed-in': {
      const account = { host, actorId: state.me.actor.id };
      rememberAccount(account);
      return { kind: 'account', account };
    }
    case 'signed-out':
      return { kind: 'sign-in' };
    case 'unreachable': {
      const account = rememberedAccount(host);
      return account ? { kind: 'account', account } : { kind: 'local' };
    }
    case 'no-server':
      return { kind: 'local' };
  }
}

/**
 * Loads the newest notifications and the open proposals, which snapshots leave out; events keep
 * them current afterwards. Failures are ignored: the next start tries again.
 */
export async function loadInbox(engine: SyncEngine, fetchFn: typeof fetch = fetch): Promise<void> {
  const get = async <T>(path: string): Promise<T | undefined> => {
    try {
      const response = await fetchFn(`${API_BASE}${path}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      return response.ok ? ((await response.json()) as T) : undefined;
    } catch {
      return undefined;
    }
  };
  const [notifications, proposals] = await Promise.all([
    get<{ notifications: LocalRecord[] }>('/notifications?limit=200'),
    get<{ proposals: LocalRecord[] }>('/proposals?status=open&limit=200'),
  ]);
  if (notifications) await engine.seed('notification', notifications.notifications);
  if (proposals) await engine.seed('proposal', proposals.proposals);
}
