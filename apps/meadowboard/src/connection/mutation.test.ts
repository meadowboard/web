import { describe, expect, it } from 'vite-plus/test';
import { submitDirect } from './direct.ts';
import { submitMutation } from './mutation.ts';

function answering(status: number, body: unknown) {
  const sent: Record<string, unknown>[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetchFn, sent };
}

describe('submitMutation', () => {
  it('sends the mutation with a new id and its version', async () => {
    const { fetchFn, sent } = answering(200, { status: 'applied', seq: 41 });
    const answer = await submitMutation(
      'createField',
      { key: 'severity' },
      { version: 2, fetchFn },
    );
    expect(answer).toEqual({ kind: 'applied', seq: 41 });
    expect(sent[0]).toMatchObject({ name: 'createField', version: 2, args: { key: 'severity' } });
    expect(sent[0]!.client_mutation_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof sent[0]!.issued_at).toBe('string');
  });

  it('returns a rejection with its reason', async () => {
    const { fetchFn } = answering(200, { status: 'rejected', reason_key: 'field.key_taken' });
    expect(await submitMutation('createField', {}, { fetchFn })).toEqual({
      kind: 'rejected',
      reasonKey: 'field.key_taken',
      extensions: {},
    });
  });

  it('returns a refused request as a rejection with the problem', async () => {
    const { fetchFn } = answering(422, {
      type: 'about:blank',
      title: 'Invalid arguments',
      status: 422,
      detail: '/args/key',
      reason_key: 'mutation.invalid_args',
    });
    expect(await submitMutation('createField', {}, { fetchFn })).toEqual({
      kind: 'rejected',
      reasonKey: 'mutation.invalid_args',
      title: 'Invalid arguments',
      detail: '/args/key',
      status: 422,
      extensions: {},
    });
  });

  it('returns a conflict with the current values', async () => {
    const { fetchFn } = answering(200, {
      status: 'conflict',
      reason_key: 'change_set.stale',
      current: { config_version: 9 },
    });
    expect(await submitMutation('applyChangeSet', {}, { fetchFn })).toEqual({
      kind: 'conflict',
      reasonKey: 'change_set.stale',
      current: { config_version: 9 },
    });
  });

  it('returns a proposal', async () => {
    const { fetchFn } = answering(200, { status: 'proposed', proposal_id: 'p1' });
    expect(await submitMutation('setStatus', {}, { fetchFn })).toEqual({
      kind: 'proposed',
      proposalId: 'p1',
    });
  });
});

describe('submitDirect', () => {
  it('reduces every answer but applied to a rejection with a reason', async () => {
    expect(await submitDirect('a', {}, answering(200, { status: 'applied' }).fetchFn)).toEqual({
      kind: 'applied',
    });
    expect(
      await submitDirect('a', {}, answering(403, { reason_key: 'permission.denied' }).fetchFn),
    ).toEqual({ kind: 'rejected', reasonKey: 'permission.denied' });
    expect(await submitDirect('a', {}, answering(200, { status: 'proposed' }).fetchFn)).toEqual({
      kind: 'rejected',
      reasonKey: 'problem.unreachable',
    });
  });
});
