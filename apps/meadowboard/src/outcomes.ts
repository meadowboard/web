import type { MutationOutcome, SyncEngine } from '@meadowboard/sync-core';
import { toast } from '@meadowboard/ui';

/** The part of the app's i18n this needs. */
export interface OutcomeI18n {
  t(key: string, values: Record<string, string | number>): string;
  has(key: string): boolean;
}

/**
 * Tells the person when a change they made did not go through as made: the server refused it,
 * someone else changed the same thing first, it became a proposal for review, or it was dropped
 * from this device. The view has already rolled back by then; without this the value would just
 * jump back. Outcomes that arrive together (a bulk change) share one toast per kind, and refused
 * changes one per reason, which the toast gives when the app knows it.
 * Returns a function that stops listening.
 */
export function watchOutcomes(engine: SyncEngine, i18n: OutcomeI18n): () => void {
  let batch: MutationOutcome[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** The toast's group: the status, and for a refusal with a known reason, that reason. */
  function groupOf(outcome: MutationOutcome): string {
    const reason = outcome.reason_key && `reason.${outcome.reason_key}`;
    return outcome.status === 'rejected' && reason && i18n.has(reason)
      ? `rejected ${reason}`
      : outcome.status;
  }

  function flush() {
    timer = undefined;
    const counts = new Map<string, number>();
    for (const outcome of batch) {
      const group = groupOf(outcome);
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
    batch = [];
    for (const [group, count] of counts) {
      const [status, reason] = group.split(' ');
      const message = reason
        ? i18n.t('outcome.rejectedBecause', { count, reason: i18n.t(reason, {}) })
        : i18n.t(`outcome.${status}`, { count });
      toast(message, { kind: status === 'proposed' ? 'info' : 'error' });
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
