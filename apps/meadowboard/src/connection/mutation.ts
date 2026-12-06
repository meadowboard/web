import { uuidv7 } from '@meadowboard/sync-core';
import { call, type Problem } from './http.ts';

/**
 * The server's answer to a mutation submitted directly (`specs/mutations/README.md`).
 * `rejected` also covers requests the server refused as a whole (a problem response) and
 * a server that could not be reached (`problem.unreachable`).
 */
export type MutationAnswer =
  | { kind: 'applied'; seq?: number }
  | ({ kind: 'rejected' } & Problem)
  | { kind: 'conflict'; reasonKey?: string; current: Record<string, unknown> }
  | { kind: 'proposed'; proposalId?: string };

interface MutationResultBody {
  status: 'applied' | 'proposed' | 'conflict' | 'rejected';
  reason_key?: string;
  seq?: number;
  current?: Record<string, unknown>;
  proposal_id?: string;
}

/**
 * Submits a mutation and waits for the server's answer. Configuration and administrative
 * changes need the server to decide at once, so they are not queued for later like item edits.
 */
export async function submitMutation(
  name: string,
  args: Record<string, unknown>,
  options: { version?: number; fetchFn?: typeof fetch } = {},
): Promise<MutationAnswer> {
  const answer = await call<MutationResultBody>(
    'POST',
    '/mutations',
    {
      client_mutation_id: uuidv7(),
      name,
      version: options.version ?? 1,
      args,
      issued_at: new Date().toISOString(),
    },
    options.fetchFn,
  );
  if (answer.kind === 'problem') {
    const { kind: _, ...problem } = answer;
    return { kind: 'rejected', ...problem };
  }
  const result = answer.value;
  switch (result.status) {
    case 'applied':
      return { kind: 'applied', ...(result.seq !== undefined ? { seq: result.seq } : {}) };
    case 'conflict':
      return {
        kind: 'conflict',
        ...(result.reason_key ? { reasonKey: result.reason_key } : {}),
        current: result.current ?? {},
      };
    case 'proposed':
      return {
        kind: 'proposed',
        ...(result.proposal_id ? { proposalId: result.proposal_id } : {}),
      };
    default:
      return {
        kind: 'rejected',
        reasonKey: result.reason_key ?? 'problem.unreachable',
        extensions: {},
      };
  }
}
