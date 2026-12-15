import type { MutationOutcome, SyncEngine } from '@meadowboard/sync-core';
import { toast } from '@meadowboard/ui';

type Translate = (key: string, values: { count: number }) => string;

/**
 * Tells the person when a change they made did not go through as made: the server refused it,
 * someone else changed the same thing first, it became a proposal for review, or it was dropped
 * from this device. The view has already rolled back by then; without this the value would just
 * jump back. Outcomes that arrive together (a bulk change) share one toast per kind.
 * Returns a function that stops listening.
 */
export function watchOutcomes(engine: SyncEngine, t: Translate): () => void {
  let batch: MutationOutcome[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    timer = undefined;
    const counts = new Map<MutationOutcome['status'], number>();
    for (const outcome of batch) counts.set(outcome.status, (counts.get(outcome.status) ?? 0) + 1);
    batch = [];
    for (const [status, count] of counts) {
      toast(t(`outcome.${status}`, { count }), { kind: status === 'proposed' ? 'info' : 'error' });
    }
  }

  const stop = engine.subscribe((change) => {
    if (change.type !== 'outcome') return;
    batch.push(change.outcome);
    timer ??= setTimeout(flush, 0);
  });
  return () => {
    stop();
    if (timer !== undefined) clearTimeout(timer);
  };
}
