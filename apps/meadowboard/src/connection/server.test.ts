import { MemoryStorage, SyncEngine, type SocketLike, SyncStream } from '@meadowboard/sync-core';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  accountDatabase,
  connect,
  forgetAccount,
  loadInbox,
  planStart,
  probeServer,
  rememberAccount,
  rememberedAccount,
  streamUrl,
  visibleProjectIds,
} from './server.ts';

const json = (status: number, body: unknown, type = 'application/json') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': type } });

const ME = { actor: { id: 'a1', kind: 'human' }, scopes: [], role: 'member' };

afterEach(() => forgetAccount());

describe('probeServer', () => {
  it('reads the caller from a signed-in server', async () => {
    const fetchFn = vi.fn(async () => json(200, ME));
    expect(await probeServer(fetchFn)).toEqual({ kind: 'signed-in', me: ME });
    expect(fetchFn).toHaveBeenCalledWith(
      '/v1/me',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });

  it('asks for sign-in on a 401 problem', async () => {
    const fetchFn = async () =>
      json(401, { reason_key: 'problem.unauthorized' }, 'application/problem+json');
    expect(await probeServer(fetchFn)).toEqual({ kind: 'signed-out' });
  });

  it('tells a host that is not the API from one that is down', async () => {
    const html = (status: number) => async () =>
      new Response('<!doctype html>', { status, headers: { 'content-type': 'text/html' } });
    expect(await probeServer(html(200))).toEqual({ kind: 'no-server' });
    expect(await probeServer(html(404))).toEqual({ kind: 'no-server' });
    expect(await probeServer(html(502))).toEqual({ kind: 'unreachable' });
    expect(await probeServer(async () => json(503, {}, 'application/problem+json'))).toEqual({
      kind: 'unreachable',
    });
    expect(
      await probeServer(async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).toEqual({ kind: 'unreachable' });
  });
});

describe('planStart', () => {
  it('opens the signed-in account and remembers it for offline starts', () => {
    expect(planStart({ kind: 'signed-in', me: ME as never }, 'acme.test')).toEqual({
      kind: 'account',
      account: { host: 'acme.test', actorId: 'a1' },
    });
    expect(planStart({ kind: 'unreachable' }, 'acme.test')).toEqual({
      kind: 'account',
      account: { host: 'acme.test', actorId: 'a1' },
    });
    expect(planStart({ kind: 'unreachable' }, 'other.test')).toEqual({ kind: 'local' });
  });

  it('keeps data on the device when there is no server, or none was signed in', () => {
    expect(planStart({ kind: 'no-server' }, 'acme.test')).toEqual({ kind: 'local' });
    expect(planStart({ kind: 'unreachable' }, 'acme.test')).toEqual({ kind: 'local' });
    expect(planStart({ kind: 'signed-out' }, 'acme.test')).toEqual({ kind: 'sign-in' });
  });

  it('remembers one account per host', () => {
    rememberAccount({ host: 'acme.test', actorId: 'a2' });
    expect(rememberedAccount('acme.test')).toEqual({ host: 'acme.test', actorId: 'a2' });
    expect(rememberedAccount('other.test')).toBeUndefined();
  });
});

it('keeps each account and workspace in its own database', () => {
  expect(accountDatabase({ host: 'acme.test', actorId: 'a1' })).toBe('meadowboard:acme.test:a1');
});

it('builds the stream URL on the page origin', () => {
  expect(streamUrl({ protocol: 'https:', host: 'acme.test' })).toBe(
    'wss://acme.test/v1/sync/stream',
  );
  expect(streamUrl({ protocol: 'http:', host: 'localhost:8080' })).toBe(
    'ws://localhost:8080/v1/sync/stream',
  );
});

it('lists every visible project, archived ones too, across pages', async () => {
  const urls: string[] = [];
  const fetchFn = async (url: string) => {
    urls.push(String(url));
    return String(url).includes('cursor=c2')
      ? json(200, { projects: [{ id: 'p3' }], next_cursor: null })
      : json(200, { projects: [{ id: 'p1' }, { id: 'p2' }], next_cursor: 'c2' });
  };
  expect(await visibleProjectIds(fetchFn as typeof fetch)).toEqual(['p1', 'p2', 'p3']);
  expect(urls[0]).toBe('/v1/projects?archived=true&limit=200');
});

class FakeSocket implements SocketLike {
  readyState = 1;
  sent: { type: string; mutation?: { client_mutation_id: string } }[] = [];
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
}

describe('connect', () => {
  async function setUp(fetchFn: typeof fetch) {
    let ids = 0;
    const engine = new SyncEngine({
      storage: new MemoryStorage(),
      effects: {},
      newId: () => `m${++ids}`,
    });
    await engine.load();
    const sockets: FakeSocket[] = [];
    const connection = await connect(engine, {
      fetch: fetchFn,
      location: { protocol: 'https:', host: 'acme.test' },
      createStream: (options) =>
        new SyncStream({
          ...options,
          connect: (url) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        }),
    });
    return { engine, sockets, connection };
  }

  const snapshot = {
    seq: 7,
    projects: [{ id: 'p1', key: 'WEB', name: 'Website' }],
    statuses: [],
    labels: [],
    cycles: [],
    releases: [],
    teams: [],
    views: [],
    favorites: [],
    preferences: {},
    items: [],
    item_links: [],
    comments: [],
    attachments: [],
    actors: [],
  };
  const server = (async (url: string) => {
    const path = String(url);
    if (path.startsWith('/v1/projects'))
      return json(200, { projects: [{ id: 'p1' }], next_cursor: null });
    if (path.startsWith('/v1/sync/snapshot')) return json(200, snapshot);
    return json(404, {}, 'application/problem+json');
  }) as typeof fetch;

  it('loads a snapshot of the visible projects, then follows the stream from its seq', async () => {
    const { engine, sockets, connection } = await setUp(server);
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0]!.url).toBe('wss://acme.test/v1/sync/stream?after=7&scope=p1');
    expect(engine.get('project', 'p1')).toMatchObject({ name: 'Website' });
    connection.stop();
  });

  it('sends a change queued on the engine straight away', async () => {
    const { engine, sockets, connection } = await setUp(server);
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    await engine.mutate('renameSomething', { id: 'x' });
    expect(sockets[0]!.sent).toEqual([
      expect.objectContaining({
        type: 'mutation',
        mutation: expect.objectContaining({ client_mutation_id: 'm1' }),
      }),
    ]);
    connection.stop();
  });

  it('sends a change queued while an earlier one is being answered', async () => {
    const { engine, sockets, connection } = await setUp(server);
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    await engine.mutate('renameSomething', { id: 'x' });
    // The answer to m1 and the next change land before subscribers hear of either, so the
    // number of unanswered changes looks the same as before.
    await Promise.all([
      engine.settle('m1', { status: 'applied', seq: 8 }),
      engine.mutate('renameSomething', { id: 'y' }),
    ]);
    await vi.waitFor(() =>
      expect(
        sockets[0]!.sent.map(
          (m) => (m as { mutation: { client_mutation_id: string } }).mutation.client_mutation_id,
        ),
      ).toEqual(['m1', 'm2']),
    );
    connection.stop();
  });

  it('follows the projects already on the device while the project list is unavailable', async () => {
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const { connection } = await setUp(offline);
    await vi.waitFor(() => expect(connection.stream.status).toBe('offline'));
    connection.stop();
  });
});

it('loads the newest notifications and open proposals into the engine', async () => {
  const engine = new SyncEngine({ storage: new MemoryStorage(), effects: {} });
  await engine.load();
  const urls: string[] = [];
  const fetchFn = (async (url: string) => {
    urls.push(url);
    return url.startsWith('/v1/notifications')
      ? json(200, { notifications: [{ id: 'n1', read_at: null }], next_cursor: null })
      : json(200, { proposals: [{ id: 'pr1', status: 'open' }], next_cursor: null });
  }) as unknown as typeof fetch;
  await loadInbox(engine, fetchFn);
  expect(urls.sort()).toEqual([
    '/v1/notifications?limit=200',
    '/v1/proposals?status=open&limit=200',
  ]);
  expect(engine.list('notification').map((n) => n.id)).toEqual(['n1']);
  expect(engine.list('proposal').map((p) => p.id)).toEqual(['pr1']);

  // Without a server it leaves things as they are.
  await loadInbox(engine, (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch);
  expect(engine.list('notification')).toHaveLength(1);
});
