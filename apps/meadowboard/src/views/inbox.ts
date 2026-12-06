import { computed, watch, type ComputedRef } from 'vue';
import { useEngine, useRecords, type Notification, type Proposal } from '../workspace/index.ts';

const newestFirst = <T extends { created_at: string }>(a: T, b: T) =>
  b.created_at < a.created_at ? -1 : b.created_at > a.created_at ? 1 : 0;

/** The inbox, newest first, and how many entries are unread (the badge number). */
export function useInbox(): {
  notifications: ComputedRef<Notification[]>;
  unread: ComputedRef<number>;
  proposals: ComputedRef<Proposal[]>;
} {
  const records = useRecords<Notification>('notification');
  const proposalRecords = useRecords<Proposal>('proposal');
  const notifications = computed(() => [...records.value].sort(newestFirst));
  const unread = computed(() => records.value.filter((n) => !n.read_at).length);
  /** Proposals waiting for a decision, newest first. */
  const proposals = computed(() =>
    proposalRecords.value.filter((p) => p.status === 'open').sort(newestFirst),
  );
  return { notifications, unread, proposals };
}

/** How a proposal event decided it, for `proposal_decided` notifications. */
export function decision(eventType: string): 'approved' | 'rejected' | 'conflict' | 'other' {
  switch (eventType) {
    case 'proposal.approved':
      return 'approved';
    case 'proposal.rejected':
      return 'rejected';
    case 'proposal.conflict':
      return 'conflict';
    default:
      return 'other';
  }
}

/**
 * Marks the unread notifications about a subject read while its page is open, including ones that
 * arrive then: opening the page is reading them.
 */
export function useMarkSubjectRead(subjectId: () => string): void {
  const engine = useEngine();
  const records = useRecords<Notification>('notification');
  // Sent once each: the records change again before the read mark lands.
  const sent = new Set<string>();
  watch(
    () =>
      records.value
        .filter((n) => !n.read_at && !sent.has(n.id) && n.event.subject.id === subjectId())
        .map((n) => n.id),
    (ids) => {
      if (ids.length === 0) return;
      for (const id of ids) sent.add(id);
      void engine.mutate('markNotificationsRead', { notification_ids: ids });
    },
    { immediate: true },
  );
}
