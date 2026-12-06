import { submitMutation } from './mutation.ts';

export type SubmitResult = { kind: 'applied' } | { kind: 'rejected'; reasonKey: string };

/**
 * Submits a mutation and waits for the server's answer, reduced to applied or not. Use
 * `submitMutation` where a conflict or a proposal needs its own handling.
 */
export async function submitDirect(
  name: string,
  args: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> {
  const answer = await submitMutation(name, args, { fetchFn });
  if (answer.kind === 'applied') return { kind: 'applied' };
  const reasonKey =
    answer.kind === 'rejected' || answer.kind === 'conflict' ? answer.reasonKey : undefined;
  return { kind: 'rejected', reasonKey: reasonKey ?? 'problem.unreachable' };
}
