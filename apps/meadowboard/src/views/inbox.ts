import { computed, type ComputedRef } from 'vue';
import { useRecords, type Notification, type Proposal } from '../workspace/index.ts';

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
