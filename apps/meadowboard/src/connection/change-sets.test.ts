import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  applyChangeSet,
  createChangeSet,
  discardChangeSet,
  getChangeSet,
  findRevertOf,
  listChangeSets,
  previewChangeSet,
  revertChangeSet,
  updateChangeSet,
} from './change-sets.ts';
import { configMutation, getConfig, getConfigSchema, type ConfigSchema } from './config.ts';

interface Sent {
  method: string;
  url: string;
  body?: Record<string, unknown>;
}

let sent: Sent[];
let reply: { status: number; body: unknown };

const fetchFn = (async (url: string, init: RequestInit) => {
  sent.push({
    method: init.method ?? 'GET',
    url,
    ...(init.body ? { body: JSON.parse(init.body as string) } : {}),
  });
  return new Response(JSON.stringify(reply.body), { status: reply.status });
}) as unknown as typeof fetch;

beforeEach(() => {
  sent = [];
  reply = { status: 200, body: { status: 'applied', seq: 1 } };
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('reading change sets', () => {
  it('lists them by status and cursor', async () => {
    reply.body = { change_sets: [], next_cursor: null };
    const answer = await listChangeSets({ status: 'open', cursor: 'c1', limit: 20 }, fetchFn);
    expect(answer).toEqual({ kind: 'ok', value: { change_sets: [], next_cursor: null } });
    expect(sent[0]).toEqual({
      method: 'GET',
      url: '/v1/change-sets?status=open&cursor=c1&limit=20',
    });
    await listChangeSets({}, fetchFn);
    expect(sent[1]!.url).toBe('/v1/change-sets');
  });

  it('reads and previews one', async () => {
    reply.body = { id: 'cs1' };
    await getChangeSet('cs1', fetchFn);
    reply.body = { change_set_id: 'cs1', config_version: 4, ok: true, steps: [] };
    const preview = await previewChangeSet('cs1', fetchFn);
    expect(preview).toMatchObject({ kind: 'ok', value: { config_version: 4 } });
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'GET /v1/change-sets/cs1',
      'POST /v1/change-sets/cs1/preview',
    ]);
  });

  it('reports a refused preview with its problem', async () => {
    reply = {
      status: 404,
      body: { title: 'Not found', status: 404, reason_key: 'change_set.not_found' },
    };
    expect(await previewChangeSet('cs1', fetchFn)).toMatchObject({
      kind: 'problem',
      reasonKey: 'change_set.not_found',
      title: 'Not found',
    });
  });
});

describe('finding the revert of a change set', () => {
  const at = (minute: number) => `2026-12-01T08:${String(minute).padStart(2, '0')}:00Z`;
  const set = (id: string, minute: number, extra: Record<string, unknown> = {}) => ({
    id,
    created_at: at(minute),
    reverts_change_set_id: null,
    status: 'open',
    ...extra,
  });
  let pages: { change_sets: unknown[]; next_cursor: string | null }[];
  const paged = (async (url: string, init: RequestInit) => {
    sent.push({ method: init.method ?? 'GET', url });
    return new Response(JSON.stringify(pages.shift()), { status: 200 });
  }) as unknown as typeof fetch;

  it('finds a revert on a later page, skipping discarded ones', async () => {
    pages = [
      {
        change_sets: [
          set('a', 50),
          set('d', 40, { reverts_change_set_id: 'cs1', status: 'discarded' }),
        ],
        next_cursor: 'c2',
      },
      {
        change_sets: [set('r', 30, { reverts_change_set_id: 'cs1', status: 'applied' })],
        next_cursor: null,
      },
    ];
    const found = await findRevertOf({ id: 'cs1', applied_at: at(10) }, paged);
    expect(found?.id).toBe('r');
    expect(sent.map((s) => s.url)).toEqual([
      '/v1/change-sets?limit=100',
      '/v1/change-sets?cursor=c2&limit=100',
    ]);
  });

  it('stops at change sets older than the apply', async () => {
    pages = [{ change_sets: [set('a', 20), set('old', 5)], next_cursor: 'c2' }];
    expect(await findRevertOf({ id: 'cs1', applied_at: at(10) }, paged)).toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it('does not look for a set that was never applied', async () => {
    expect(await findRevertOf({ id: 'cs1', applied_at: null }, paged)).toBeUndefined();
    expect(sent).toEqual([]);
  });
});

describe('changing change sets', () => {
  const step = { name: 'createLabel', version: 1, args: { label_id: { $new: 'bug' } } };

  it('creates one with a new UUIDv7', async () => {
    const { id, answer } = await createChangeSet({ title: 'Labels', steps: [step] }, fetchFn);
    expect(id).toMatch(UUID);
    expect(answer).toEqual({ kind: 'applied', seq: 1 });
    expect(sent[0]!.body).toMatchObject({
      name: 'createChangeSet',
      args: { change_set_id: id, title: 'Labels', steps: [step] },
    });
  });

  it('updates and discards one', async () => {
    await updateChangeSet('cs1', { title: 'Better title' }, fetchFn);
    await discardChangeSet('cs1', fetchFn);
    expect(sent.map((s) => [s.body!.name, s.body!.args])).toEqual([
      ['updateChangeSet', { change_set_id: 'cs1', fields: { title: 'Better title' } }],
      ['discardChangeSet', { change_set_id: 'cs1' }],
    ]);
  });

  it('applies with the previewed version and reports a conflict with the current one', async () => {
    reply.body = { status: 'conflict', current: { config_version: 6 } };
    const answer = await applyChangeSet('cs1', 5, fetchFn);
    expect(sent[0]!.body).toMatchObject({
      name: 'applyChangeSet',
      args: { change_set_id: 'cs1', expected_config_version: 5 },
    });
    expect(answer).toEqual({ kind: 'conflict', current: { config_version: 6 } });
  });

  it('reverts into a new change set', async () => {
    const { id } = await revertChangeSet('cs1', 'Undo labels', fetchFn);
    expect(id).toMatch(UUID);
    expect(sent[0]!.body).toMatchObject({
      name: 'revertChangeSet',
      args: { change_set_id: 'cs1', revert_change_set_id: id, title: 'Undo labels' },
    });
  });
});

describe('configuration', () => {
  const schema: ConfigSchema = {
    specs_version: 'specs-v0.2.0',
    kinds: [
      {
        kind: 'label',
        entity_schema: {},
        mutations: [
          {
            name: 'createLabel',
            version: 1,
            op: 'create',
            reversible: true,
            risk: 'low',
            scopes: ['projects:write'],
            reasons: ['label.name_taken'],
            args_schema: {},
          },
        ],
      },
    ],
  };

  it('reads the configuration', async () => {
    reply.body = { config_version: 3 };
    expect(await getConfig(fetchFn)).toEqual({ kind: 'ok', value: { config_version: 3 } });
    expect(sent[0]!.url).toBe('/v1/config');
  });

  it('keeps the schema once loaded, until asked to refresh', async () => {
    reply.body = schema;
    await getConfigSchema(fetchFn, { refresh: true });
    const again = await getConfigSchema(fetchFn);
    expect(again).toEqual({ kind: 'ok', value: schema });
    expect(sent).toHaveLength(1);
    await getConfigSchema(fetchFn, { refresh: true });
    expect(sent).toHaveLength(2);
  });

  it('finds a step mutation in the schema', () => {
    expect(configMutation(schema, 'createLabel')?.reasons).toEqual(['label.name_taken']);
    expect(configMutation(schema, 'createField')).toBeUndefined();
  });
});
