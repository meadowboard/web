import { computed, getCurrentScope, onScopeDispose, ref, watch, type ComputedRef } from 'vue';
import { useEngine, useRecords, type Notification, type Proposal } from '../workspace/index.ts';

const newestFirst = <T extends { created_at: string }>(a: T, b: T) =>
  b.created_at < a.created_at ? -1 : b.created_at > a.created_at ? 1 : 0;
const oldestFirst = <T extends { created_at: string }>(a: T, b: T) => newestFirst(b, a);

/**
 * The inbox, newest first, how many entries are unread (the badge number), and the proposals
 * waiting for review, oldest first: a queue is worked from the front.
 */
export function useInbox(): {
  notifications: ComputedRef<Notification[]>;
  unread: ComputedRef<number>;
  proposals: ComputedRef<Proposal[]>;
} {
  const records = useRecords<Notification>('notification');
  const proposalRecords = useRecords<Proposal>('proposal');
  // Archived notifications are out of the inbox until they are restored.
  // Snoozed notifications come back when their time passes, so the clock is checked each minute.
  const now = ref(Date.now());
  if (getCurrentScope()) {
    const timer = setInterval(() => (now.value = Date.now()), 60_000);
    onScopeDispose(() => clearInterval(timer));
  }
  const shown = computed(() =>
    records.value.filter(
      (n) => !n.archived_at && !(n.snoozed_until && Date.parse(n.snoozed_until) > now.value),
    ),
  );
  const notifications = computed(() => [...shown.value].sort(newestFirst));
  const unread = computed(() => shown.value.filter((n) => !n.read_at).length);
  /** Proposals waiting for a decision, oldest first. */
  const proposals = computed(() =>
    proposalRecords.value.filter((p) => p.status === 'open').sort(oldestFirst),
  );
  return { notifications, unread, proposals };
}

/**
 * When each snooze choice ends: in three hours, tomorrow at 9:00, or at 9:00 on the first day of
 * next week (`firstDay`, 1 Monday … 7 Sunday).
 */
export function snoozeUntil(choice: string, from = new Date(), firstDay = 1): Date {
  if (choice === 'later') return new Date(from.getTime() + 3 * 60 * 60_000);
  const day = new Date(from);
  day.setHours(9, 0, 0, 0);
  if (choice === 'tomorrow') day.setDate(day.getDate() + 1);
  else day.setDate(day.getDate() + ((firstDay - (day.getDay() || 7) + 7) % 7 || 7));
  return day;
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

/** Notifications already being marked read, by any part of the app. */
const markedRead = new Set<string>();

/**
 * Marks notifications read, each only once: opening a notification from the inbox and the page it
 * opens both mark it, often before the first mark has reached the local records. A mark that
 * fails to send may be tried again.
 */
export async function markRead(
  engine: ReturnType<typeof useEngine>,
  ids: readonly string[],
): Promise<void> {
  const fresh = ids.filter((id) => !markedRead.has(id));
  if (fresh.length === 0) return;
  for (const id of fresh) markedRead.add(id);
  try {
    await engine.mutate('markNotificationsRead', { notification_ids: fresh });
  } catch (error) {
    for (const id of fresh) markedRead.delete(id);
    throw error;
  }
}

/**
 * Marks the unread notifications about a subject read while its page is open, including ones that
 * arrive then: opening the page is reading them.
 */
export function useMarkSubjectRead(subjectId: () => string): void {
  const engine = useEngine();
  const records = useRecords<Notification>('notification');
  // Sent once each (see markRead): the records change again before the read mark lands.
  watch(
    () =>
      records.value
        .filter((n) => !n.read_at && !markedRead.has(n.id) && n.event.subject.id === subjectId())
        .map((n) => n.id),
    (ids) => {
      if (ids.length > 0) markRead(engine, ids).catch(() => undefined);
    },
    { immediate: true },
  );
}

/** Marks notifications unread again, so a later mark can make them read once more. */
export async function markUnread(
  engine: ReturnType<typeof useEngine>,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) markedRead.delete(id);
  await engine.mutate('markNotificationsUnread', { notification_ids: [...ids] });
}
