import { uuidv7 } from '@meadowboard/sync-core';
import { API_BASE } from './server.ts';

export type SubmitResult = { kind: 'applied' } | { kind: 'rejected'; reasonKey: string };

/**
 * Submits a mutation and waits for the server's answer. Administrative changes (members,
 * agents) need the server to decide at once, so they are not queued for later like item edits.
 */
export async function submitDirect(
  name: string,
  args: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> {
  try {
    const response = await fetchFn(`${API_BASE}/mutations`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_mutation_id: uuidv7(),
        name,
        version: 1,
        args,
        issued_at: new Date().toISOString(),
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      status?: string;
      reason_key?: string;
    };
    if (response.ok && body.status === 'applied') return { kind: 'applied' };
    return { kind: 'rejected', reasonKey: body.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'rejected', reasonKey: 'problem.unreachable' };
  }
}
