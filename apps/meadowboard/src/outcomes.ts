import type { Mutation, MutationOutcome, SyncEngine } from '@meadowboard/sync-core';
import { announce, toast } from '@meadowboard/ui';
import { markRejected } from './sync/rejected-items.ts';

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
 * changes one per reason, which the toast gives when the app knows it. A conflict toast offers
 * to apply the person's change anyway, on top of the value that won. The rows of items whose
 * change was refused are marked until the toast closes (see rejected-items.ts).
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

  /**
   * Sends the conflicting changes again without their base, so the server applies them over
   * what is there now (last writer wins). Only item fields are offered this: a change set's
   * conflict means the configuration it was built on is gone, and needs a fresh look instead.
   */
  function applyAnyway(mutations: Mutation[]): (() => void) | undefined {
    const retriable = mutations.every((mutation) =>
      Object.keys(mutation.base ?? {}).every((key) => key === 'item_version'),
    );
    if (!retriable) return undefined;
    return () => {
      for (const { name, args, version } of mutations) void engine.mutate(name, args, { version });
      announce(i18n.t('outcome.conflict.applied', { count: mutations.length }));
    };
  }

  function flush() {
    timer = undefined;
    const groups = new Map<string, Mutation[]>();
    for (const outcome of batch) {
      const group = groupOf(outcome);
      groups.set(group, [...(groups.get(group) ?? []), outcome.mutation]);
    }
    batch = [];
    for (const [group, mutations] of groups) {
      const count = mutations.length;
      const [status, reason] = group.split(' ');
      const message = reason
        ? i18n.t('outcome.rejectedBecause', { count, reason: i18n.t(reason, {}) })
        : i18n.t(`outcome.${status}`, { count });
      const run = status === 'conflict' ? applyAnyway(mutations) : undefined;
      const id = toast(message, {
        kind: status === 'proposed' ? 'info' : 'error',
        ...(run ? { action: { label: i18n.t('outcome.conflict.applyAnyway', {}), run } } : {}),
      });
      if (status === 'rejected') markRejected(mutations, id);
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
