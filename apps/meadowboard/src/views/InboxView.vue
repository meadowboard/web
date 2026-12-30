<script setup lang="ts">
import { projectHome } from './project-home.ts';
import {
  announce,
  MbButton,
  MbIcon,
  MbIconButton,
  MbMenuButton,
  MbPicker,
  type PickerOption,
} from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { getChangeSet } from '../connection/change-sets.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { firstDayOfWeek } from '../i18n/region.ts';
import { usePageTitle } from '../page-title.ts';
import { useRowSwipe } from '../row-swipe.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { isTyping, offerUndo, undo } from '../undo.ts';
import {
  useEngine,
  useRecords,
  type Actor,
  type Item,
  type Notification,
  type Project,
  type Proposal,
} from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import EditProposalDialog from './EditProposalDialog.vue';
import ItemActivity from './ItemActivity.vue';
import ProposalChanges from './ProposalChanges.vue';
import ProposalRationale from './ProposalRationale.vue';
import RejectProposalDialog from './RejectProposalDialog.vue';
import { decision, markRead, markUnread, snoozeUntil, useInbox } from './inbox.ts';
import PageHeading from './PageHeading.vue';
import ShowMore from './ShowMore.vue';
import { useShowMore } from './show-more.ts';

const i18n = useI18n();
const weekStart = computed(() => firstDayOfWeek(formattingLocale(i18n.locale.value)));
const { t } = i18n;
const engine = useEngine();
const id = useId();
usePageTitle(() => t('inbox.heading'));

const { notifications, unread, proposals } = useInbox();
const account = useAccount();
const actors = useRecords<Actor>('actor');
const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));
const itemById = computed(() => new Map(items.value.map((i) => [i.id, i])));
const projectById = computed(() => new Map(projects.value.map((p) => [p.id, p])));

/** The actor shown beside a notification: who did it (by kind alone when not synced here). */
const avatarOf = (notification: Notification): Pick<Actor, 'kind' | 'display_name'> =>
  actorById.value.get(notification.event.actor.id) ?? {
    kind: notification.event.actor.kind as Actor['kind'],
    display_name: actorName(notification.event.actor.id),
  };
/** Due-date reminders are nobody's doing, so they show a calendar instead of an avatar. */
const isReminder = (notification: Notification) =>
  notification.reason === 'due_soon' || notification.reason === 'overdue';
const actorName = (actorId: string | null | undefined) =>
  (actorId && actorById.value.get(actorId)?.display_name) || t('inbox.someone');
const itemTitle = (itemId: string | null | undefined) =>
  (itemId && itemById.value.get(itemId)?.title) || t('inbox.anItem');
/** The item's page, when the item is on this device. */
function itemLink(itemId: string | null | undefined) {
  const item = itemId ? itemById.value.get(itemId) : undefined;
  const project = item ? projectById.value.get(item.project_id) : undefined;
  return item && project
    ? { name: 'item', params: { projectKey: project.key, itemId: item.id } }
    : undefined;
}

/** The project a project update notification is about, when it is on this device. */
function updatedProject(notification: Notification): Project | undefined {
  if (notification.event.subject.kind !== 'project_update') return undefined;
  const update = notification.event.payload?.update as { project_id?: unknown } | undefined;
  return typeof update?.project_id === 'string'
    ? projectById.value.get(update.project_id)
    : undefined;
}

const changeSetId = (notification: Notification) =>
  notification.event.subject.kind === 'change_set' ? notification.event.subject.id : undefined;

/** Titles of the change sets notifications name, fetched once each while online. */
const changeSetTitles = ref(new Map<string, string>());
const requested = new Set<string>();
watch(
  () => (account ? notifications.value : []),
  (list) => {
    for (const notification of list) {
      const setId = changeSetId(notification);
      if (!setId || requested.has(setId)) continue;
      requested.add(setId);
      void getChangeSet(setId).then((answer) => {
        if (answer.kind === 'ok')
          changeSetTitles.value = new Map(changeSetTitles.value).set(setId, answer.value.title);
      });
    }
  },
  { immediate: true },
);

/** Where a notification leads: its change set, or its item when it is on this device. */
function notificationLink(notification: Notification) {
  const setId = changeSetId(notification);
  if (setId) return { name: 'change-set', params: { changeSetId: setId } };
  if (notification.reason === 'project_update_posted') {
    const project = updatedProject(notification);
    return project ? projectHome(project) : undefined;
  }
  return itemLink(notification.item_id);
}

function changeText(proposal: Proposal): string {
  const args = proposal.mutation.args;
  return t('inbox.review.change', {
    name: proposal.mutation.name,
    item: itemTitle(proposal.item_id),
    title: typeof args.title === 'string' ? args.title : '',
  });
}

function notificationText(notification: Notification): string {
  const setId = changeSetId(notification);
  if (setId) {
    const title = changeSetTitles.value.get(setId);
    const values = {
      actor: actorName(notification.event.actor.id),
      title: title ?? '',
      named: title ? 'yes' : 'no',
    };
    if (notification.reason === 'change_set_waiting') return t('inbox.changeSet.waiting', values);
    const decision = { 'change_set.applied': 'applied', 'change_set.discarded': 'discarded' }[
      notification.event.type
    ];
    return t('inbox.changeSet.decided', { ...values, decision: decision ?? 'other' });
  }
  if (notification.reason === 'project_update_posted') {
    return t('inbox.projectUpdate', {
      actor: actorName(notification.event.actor.id),
      project: updatedProject(notification)?.name ?? t('inbox.aProject'),
    });
  }
  const item = itemTitle(notification.item_id);
  if (notification.reason === 'proposal_decided') {
    return t('inbox.decided', { decision: decision(notification.event.type), item });
  }
  return t('inbox.notification', {
    reason: notification.reason,
    actor: actorName(notification.event.actor.id),
    item,
  });
}

/** "5 minutes ago", "yesterday", in the interface language. */
function ago(iso: string): string {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000);
  const format = new Intl.RelativeTimeFormat(formattingLocale(i18n.locale.value), {
    numeric: 'auto',
  });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, 'minute');
}

const reviewList = ref<HTMLElement>();

/**
 * Approves (with edited args, when given) or rejects (with the reviewer's reason, when given) a
 * proposal, then moves focus on.
 */
async function decide(
  proposal: Proposal,
  approve: boolean,
  extra: { args?: Record<string, unknown>; reason?: string } = {},
) {
  const index = proposals.value.findIndex((p) => p.id === proposal.id);
  const change = changeText(proposal);
  if (approve) {
    await engine.mutate('approveProposal', {
      proposal_id: proposal.id,
      ...(extra.args ? { args: extra.args } : {}),
    });
    announce(t('inbox.review.approved', { change }));
  } else {
    await reject([proposal], extra.reason ?? '', t('inbox.review.rejected', { change }));
  }
  // The decided proposal leaves the list; focus the next one's Approve button, or the heading.
  await nextTick();
  const buttons = reviewList.value?.querySelectorAll<HTMLElement>('[data-approve]');
  const next = buttons?.[Math.min(index, (buttons?.length ?? 1) - 1)];
  (next ?? document.getElementById(`${id}-review`))?.focus();
}

/**
 * Rejects proposals with one reason, and offers Undo, which reopens them (`reopenProposal`) and
 * focuses the first one again.
 */
async function reject(chosen: Proposal[], reason: string, message: string) {
  const send = async () => {
    for (const proposal of chosen) {
      await engine.mutate('rejectProposal', {
        proposal_id: proposal.id,
        ...(reason ? { reason_md: reason } : {}),
      });
    }
  };
  const offer = () =>
    offerUndo(t, message, {
      undo: async () => {
        for (const proposal of chosen) {
          await engine.mutate('reopenProposal', { proposal_id: proposal.id });
        }
        await nextTick();
        reviewList.value
          ?.querySelector<HTMLElement>(`[data-proposal="${chosen[0]!.id}"] [data-approve]`)
          ?.focus();
      },
      redo: async () => {
        await send();
        offer();
      },
    });
  await send();
  offer();
}

/** Z undoes the newest change, such as the last rejection, as Ctrl+Z does. */
async function onReviewKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.shiftKey || !singleKeyShortcuts.value || isTyping(event.target)) return;
  if (event.key.toLowerCase() !== 'z') return;
  event.preventDefault();
  if (await undo()) announce(t('undo.done'));
}

/** Rejects one proposal, or each selected one, with the same reason. */
async function rejectChosen(chosen: Proposal[], reason: string) {
  if (chosen.length === 1) return decide(chosen[0]!, false, { reason });
  await decideMany(chosen, false, reason);
}

/** The proposals picked for a batch decision (X or their checkboxes), by id. */
const selected = ref<string[]>([]);
const selectedProposals = computed(() =>
  proposals.value.filter((p) => selected.value.includes(p.id)),
);

function toggleSelected(proposal: Proposal) {
  const on = !selected.value.includes(proposal.id);
  selected.value = on
    ? [...selected.value, proposal.id]
    : selected.value.filter((s) => s !== proposal.id);
  announce(t('inbox.review.batch.selected', { count: selected.value.length }));
}

/** Approves or rejects every selected proposal, then focuses the first one left, or the heading. */
async function decideMany(chosen: Proposal[], approve: boolean, reason = '') {
  const count = chosen.length;
  if (approve) {
    for (const proposal of chosen) {
      await engine.mutate('approveProposal', { proposal_id: proposal.id });
    }
    announce(t('inbox.review.batch.approved', { count }));
  } else {
    await reject(chosen, reason, t('inbox.review.batch.rejected', { count }));
  }
  selected.value = [];
  await nextTick();
  (
    reviewList.value?.querySelector<HTMLElement>('[data-approve]') ??
    document.getElementById(`${id}-review`)
  )?.focus();
}

/** The item a proposal changes, when it is on this device. */
const proposalItem = (proposal: Proposal) =>
  proposal.item_id ? itemById.value.get(proposal.item_id) : undefined;

/** Proposals whose context is open; their item's recent activity loads only once opened. */
const contextOpen = ref(new Set<string>());
function onContextToggle(proposalId: string, event: Event) {
  const next = new Set(contextOpen.value);
  if ((event.target as HTMLDetailsElement).open) next.add(proposalId);
  else next.delete(proposalId);
  contextOpen.value = next;
}

/** The project a proposal is about: its item's, or the one a new item would go into. */
function projectOf(proposal: Proposal): string | undefined {
  const item = proposal.item_id ? itemById.value.get(proposal.item_id) : undefined;
  if (item) return item.project_id;
  const target = proposal.mutation.args.project_id;
  return typeof target === 'string' ? target : undefined;
}

/** A filter kept in the address (`?agent=`, `?project=`), so a link can open the queue filtered. */
function queryFilter(key: 'agent' | 'project') {
  return computed<string | null>({
    get: () => {
      const value = route.query[key];
      return typeof value === 'string' ? value : null;
    },
    set: (value) => {
      void router.replace({ query: { ...route.query, [key]: value ?? undefined } });
    },
  });
}
const agentFilter = queryFilter('agent');
const projectFilter = queryFilter('project');
const filtering = computed(() => agentFilter.value !== null || projectFilter.value !== null);
function clearFilters() {
  const { agent: _agent, project: _project, ...query } = route.query;
  void router.replace({ query });
}

/** The proposals the filters let through, in queue order. */
const shownProposals = computed(() =>
  proposals.value.filter(
    (proposal) =>
      (agentFilter.value === null || proposal.proposer_actor_id === agentFilter.value) &&
      (projectFilter.value === null || projectOf(proposal) === projectFilter.value),
  ),
);

/** Who has proposals waiting, and which projects they are about, for the filters. */
const collator = computed(() => new Intl.Collator(formattingLocale(i18n.locale.value)));
const byLabel = (a: PickerOption, b: PickerOption) => collator.value.compare(a.label, b.label);
const agentOptions = computed<PickerOption[]>(() =>
  [...new Set(proposals.value.map((p) => p.proposer_actor_id))]
    .map((actorId) => ({ id: actorId, label: actorName(actorId) }))
    .sort(byLabel),
);
const projectOptions = computed<PickerOption[]>(() =>
  [...new Set(proposals.value.map(projectOf).filter((p): p is string => p !== undefined))]
    .map((projectId) => ({
      id: projectId,
      label: projectById.value.get(projectId)?.name ?? t('inbox.review.filter.unknownProject'),
    }))
    .sort(byLabel),
);
const optionLabel = (options: PickerOption[], value: string | null) =>
  options.find((option) => option.id === value)?.label;

/**
 * What kind of change a proposal makes: its mutation, and for field updates which fields. Two
 * proposals of one kind from one proposer can be decided together.
 */
function kindOf(proposal: Proposal): string {
  const { name, args } = proposal.mutation;
  if (name !== 'updateItemFields') return name;
  const fields = args.fields as Record<string, unknown> | undefined;
  return `${name}:${Object.keys(fields ?? {})
    .sort()
    .join(',')}`;
}

/** Open proposals of the same kind from the same proposer, keyed by proposal id (itself first). */
const similar = computed(() => {
  const groups = new Map<string, Proposal[]>();
  for (const proposal of shownProposals.value) {
    const key = `${proposal.proposer_actor_id}\u0000${kindOf(proposal)}`;
    groups.set(key, [...(groups.get(key) ?? []), proposal]);
  }
  const byId = new Map<string, Proposal[]>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const proposal of group)
      byId.set(proposal.id, [proposal, ...group.filter((p) => p !== proposal)]);
  }
  return byId;
});

/** Fields the reviewer left out of a field update, by proposal id. */
const excludedFields = ref<Record<string, string[]>>({});

/** The fields a field update changes, and how many of them the reviewer kept. */
function fieldCounts(proposal: Proposal): { kept: number; total: number } | undefined {
  if (proposal.mutation.name !== 'updateItemFields') return undefined;
  const keys = Object.keys((proposal.mutation.args.fields as Record<string, unknown>) ?? {});
  const excluded = excludedFields.value[proposal.id] ?? [];
  return { kept: keys.filter((key) => !excluded.includes(key)).length, total: keys.length };
}

/** The args to approve with: the proposed ones, without the fields the reviewer left out. */
function keptArgs(proposal: Proposal): Record<string, unknown> | undefined {
  const excluded = excludedFields.value[proposal.id] ?? [];
  if (proposal.mutation.name !== 'updateItemFields' || excluded.length === 0) return undefined;
  const { args } = proposal.mutation;
  const fields = Object.fromEntries(
    Object.entries((args.fields as Record<string, unknown>) ?? {}).filter(
      ([key]) => !excluded.includes(key),
    ),
  );
  return { ...args, fields };
}

/** Approves a proposal as the reviewer left it: with the changes they kept, if not all. */
function approve(proposal: Proposal) {
  const counts = fieldCounts(proposal);
  if (counts?.kept === 0) return;
  const args = keptArgs(proposal);
  void decide(proposal, true, args ? { args } : {});
}

const router = useRouter();

/** Proposals the reviewer can change before approving: a title, or the status to set. */
function editable(proposal: Proposal): boolean {
  const { name, args } = proposal.mutation;
  if (name === 'createItem') return typeof args.title === 'string';
  if (name === 'updateItemFields')
    return typeof (args.fields as Record<string, unknown> | undefined)?.title === 'string';
  return name === 'setStatus' && itemById.value.has(String(proposal.item_id));
}

/** The proposal being rejected, while the dialog asking why is open. */
const rejecting = ref<Proposal[]>();
const rejectOpen = computed({
  get: () => rejecting.value !== undefined,
  set: (isOpen) => {
    if (!isOpen) rejecting.value = undefined;
  },
});

/** The proposal being edited before approval, while its dialog is open. */
const editing = ref<Proposal>();
const editOpen = computed({
  get: () => editing.value !== undefined,
  set: (isOpen) => {
    if (!isOpen) editing.value = undefined;
  },
});

/**
 * Keys on a proposal: Y approves it, N declines it, E edits it before approving, O opens its
 * item, and J/K (or the arrows) move to the next or previous proposal's Approve button. They
 * follow the single-key shortcuts setting.
 */
function onProposalKey(event: KeyboardEvent, proposal: Proposal) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.shiftKey || !singleKeyShortcuts.value || isTyping(event.target)) return;
  const key = event.key.toLowerCase();
  const link = itemLink(proposal.item_id);
  if (key === 'y') {
    event.preventDefault();
    approve(proposal);
  } else if (key === 'n') {
    event.preventDefault();
    rejecting.value = [proposal];
  } else if (key === 'x') {
    event.preventDefault();
    toggleSelected(proposal);
  } else if (key === 'e' && editable(proposal)) {
    event.preventDefault();
    editing.value = proposal;
  } else if (key === 'o' && link) {
    event.preventDefault();
    void router.push(link);
  } else if (['j', 'k', 'arrowdown', 'arrowup'].includes(key)) {
    const buttons = [...(reviewList.value?.querySelectorAll<HTMLElement>('[data-approve]') ?? [])];
    const row = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-approve]');
    const at = row ? buttons.indexOf(row) : -1;
    const next = buttons[at + (key === 'j' || key === 'arrowdown' ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }
}

/**
 * One row per item: its notifications collapse into the newest one, which says how many earlier
 * updates it stands for. Notifications without an item (change sets) keep a row each.
 */
interface NotificationRow {
  key: string;
  newest: Notification;
  earlier: number;
  unreadIds: string[];
  /** Every notification the row stands for. */
  ids: string[];
}
const allRows = computed(() => {
  const byKey = new Map<string, NotificationRow>();
  for (const notification of notifications.value) {
    const key = notification.item_id ? `item:${notification.item_id}` : notification.id;
    let row = byKey.get(key);
    if (row) row.earlier += 1;
    else
      byKey.set(
        key,
        (row = { key: notification.id, newest: notification, earlier: 0, unreadIds: [], ids: [] }),
      );
    row.ids.push(notification.id);
    if (!notification.read_at) row.unreadIds.push(notification.id);
  }
  return [...byKey.values()];
});

const route = useRoute();
/** Unread only, kept in the address (`?show=unread`) so a reload or a link keeps it. */
const unreadOnly = computed({
  get: () => route.query.show === 'unread',
  set: (on: boolean) => {
    void router.replace({ query: { ...route.query, show: on ? 'unread' : undefined } });
  },
});
const matchingRows = computed(() =>
  unreadOnly.value ? allRows.value.filter((row) => row.unreadIds.length > 0) : allRows.value,
);
const { shown, next, more } = useShowMore(30);
const rows = computed(() => shown(matchingRows.value));

/** Turns the unread filter on or off and says what the list shows now. */
function setUnreadOnly(on: boolean) {
  unreadOnly.value = on;
  announce(
    on
      ? t('inbox.filter.unreadShown', {
          count: allRows.value.filter((r) => r.unreadIds.length).length,
        })
      : t('inbox.filter.allShown'),
  );
}

async function open(row: NotificationRow) {
  if (row.unreadIds.length) await markRead(engine, row.unreadIds);
}

const notificationList = ref<HTMLElement>();
const phone = globalThis.matchMedia?.('(width < 40rem)');
const unreadRow = (key: string | undefined) =>
  rows.value.find((row) => row.key === key && row.unreadIds.length > 0);
// On a phone, swiping an unread row toward the inline end marks it read.
const { revealed } = useRowSwipe(notificationList, {
  enabled: () => phone?.matches ?? false,
  rowKey: (element) => unreadRow(element.dataset.swipeRow)?.key,
  commit: (key) => {
    const row = unreadRow(key);
    if (row) void markRead(engine, row.unreadIds);
  },
});

/** Marks a row read from its button, then moves focus to the notification. */
async function markOne(row: NotificationRow) {
  // With unread only, the row leaves the list: focus goes to the next one instead.
  const keys = rows.value.map((r) => r.key);
  const at = keys.indexOf(row.key);
  const nextKey = keys[at + 1] ?? keys[at - 1];
  await markRead(engine, row.unreadIds);
  await nextTick();
  const text =
    document.getElementById(`${id}-n-${row.key}`) ??
    (nextKey ? document.getElementById(`${id}-n-${nextKey}`) : null);
  (text?.matches('a[href]') ? text : document.getElementById(`${id}-notifications`))?.focus();
}

/** Marks a read row unread again: its newest notification, which the row stands for. */
async function markOneUnread(row: NotificationRow) {
  await markUnread(engine, [row.newest.id]);
  announce(t('inbox.markedUnread'));
  await nextTick();
  document.getElementById(`${id}-n-${row.key}`)?.focus();
}

/**
 * Archives every notification of a row, offers Undo, and moves focus to the next row (or the
 * previous one, or the heading).
 */
async function archiveRow(row: NotificationRow) {
  const ids = [...row.ids];
  const keys = rows.value.map((r) => r.key);
  const at = keys.indexOf(row.key);
  const nextKey = keys[at + 1] ?? keys[at - 1];
  const archive = () => engine.mutate('archiveNotifications', { notification_ids: ids });
  const offer = () =>
    offerUndo(t, t('inbox.archived'), {
      undo: () => engine.mutate('unarchiveNotifications', { notification_ids: ids }),
      redo: async () => {
        await archive();
        offer();
      },
    });
  await archive();
  offer();
  await nextTick();
  const next = nextKey && document.getElementById(`${id}-n-${nextKey}`);
  (next && next.matches('a[href]')
    ? next
    : document.getElementById(`${id}-notifications`)
  )?.focus();
}

const snoozeChoices = computed(() => [
  { id: 'later', label: t('inbox.snooze.later') },
  { id: 'tomorrow', label: t('inbox.snooze.tomorrow') },
  { id: 'nextWeek', label: t('inbox.snooze.nextWeek') },
]);

/** Each row's snooze menu, so H can open it. */
const snoozeMenus = new Map<string, InstanceType<typeof MbMenuButton>>();
function setSnoozeMenu(key: string, menu: unknown) {
  if (menu) snoozeMenus.set(key, menu as InstanceType<typeof MbMenuButton>);
  else snoozeMenus.delete(key);
}

/**
 * Snoozes every notification of a row until the chosen time, offers Undo, and moves focus to
 * the next row like archiving does.
 */
async function snoozeRow(row: NotificationRow, choice: string) {
  const ids = [...row.ids];
  const until = snoozeUntil(choice, new Date(), weekStart.value);
  const keys = rows.value.map((r) => r.key);
  const at = keys.indexOf(row.key);
  const nextKey = keys[at + 1] ?? keys[at - 1];
  const when = i18n.d(until, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const snooze = () =>
    engine.mutate('snoozeNotifications', { notification_ids: ids, until: until.toISOString() });
  const offer = () =>
    offerUndo(t, t('inbox.snoozed', { when }), {
      undo: () => engine.mutate('unsnoozeNotifications', { notification_ids: ids }),
      redo: async () => {
        await snooze();
        offer();
      },
    });
  await snooze();
  offer();
  await nextTick();
  const next = nextKey && document.getElementById(`${id}-n-${nextKey}`);
  (next && next.matches('a[href]')
    ? next
    : document.getElementById(`${id}-notifications`)
  )?.focus();
}

/**
 * U on a notification row marks it read, or unread again; H opens its snooze menu; E or
 * Backspace archives it; J and K move between rows. Letters follow the single-key shortcuts
 * setting.
 */
function onNotificationKey(event: KeyboardEvent, row: NotificationRow) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.shiftKey || isTyping(event.target)) return;
  if (moveBetweenRows(event) || !singleKeyShortcuts.value) return;
  if (event.key === 'Backspace' || event.key.toLowerCase() === 'e') {
    event.preventDefault();
    void archiveRow(row);
    return;
  }
  if (event.key.toLowerCase() === 'h') {
    event.preventDefault();
    snoozeMenus.get(row.key)?.show('first');
    return;
  }
  if (event.key.toLowerCase() !== 'u') return;
  event.preventDefault();
  if (row.unreadIds.length > 0) {
    void markOne(row).then(() => announce(t('inbox.markedRead')));
  } else void markOneUnread(row);
}

/**
 * Marks every notification read, and offers Undo, which marks the ones that were unread
 * unread again.
 */
async function markAllRead() {
  const newest = notifications.value[0];
  const wereUnread = notifications.value.filter((n) => !n.read_at).map((n) => n.id);
  if (!newest || wereUnread.length === 0) return;
  const mark = () => engine.mutate('markNotificationsRead', { up_to: newest.created_at });
  const offer = () =>
    offerUndo(t, t('inbox.markedAllRead'), {
      undo: () => markUnread(engine, wereUnread),
      redo: async () => {
        await mark();
        offer();
      },
    });
  await mark();
  offer();
}

/** Where focus goes on a notification row: its link, or its first button when it has none. */
const rowTarget = (row: Element) =>
  row.querySelector<HTMLElement>('.row a.text[href], .row button');

/** J and K (or the arrows) on a notification row move to the next or previous row. */
function moveBetweenRows(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const down = key === 'arrowdown' || (key === 'j' && singleKeyShortcuts.value);
  const up = key === 'arrowup' || (key === 'k' && singleKeyShortcuts.value);
  if (!down && !up) return false;
  const target = event.target as HTMLElement;
  // In a menu, and on the button that opens one, the arrows belong to the menu.
  if (target.closest('[role="menu"], [aria-haspopup]')) return false;
  const rowsShown = [...(notificationList.value?.querySelectorAll('li.notification') ?? [])];
  const at = rowsShown.findIndex((row) => row.contains(target));
  const next = rowsShown[at + (down ? 1 : -1)];
  if (at < 0) return false;
  event.preventDefault();
  if (next) rowTarget(next)?.focus();
  return true;
}

/** Shift+U anywhere on the page marks every notification read, outside fields and dialogs. */
function onPageKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (!event.shiftKey || event.key !== 'U' || !singleKeyShortcuts.value) return;
  if (isTyping(event.target) || !account) return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  event.preventDefault();
  void markAllRead();
}
onMounted(() => document.addEventListener('keydown', onPageKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onPageKey));
// A proposal decided elsewhere, or hidden by a filter, leaves the selection, so a batch acts
// only on proposals the reviewer can see.
watch(shownProposals, (list) => {
  const shown = new Set(list.map((p) => p.id));
  if (selected.value.some((s) => !shown.has(s)))
    selected.value = selected.value.filter((s) => shown.has(s));
});

/** Selects every proposal the filters show. */
function selectAllShown() {
  selected.value = shownProposals.value.map((p) => p.id);
  announce(t('inbox.review.batch.selected', { count: selected.value.length }));
}
</script>

<template>
  <PageHeading :heading="t('inbox.heading')" />
  <p v-if="!account" class="muted">{{ t('inbox.noServer') }}</p>

  <template v-else>
    <section :aria-labelledby="`${id}-review`" @keydown="onReviewKey">
      <h2 :id="`${id}-review`" tabindex="-1">{{ t('inbox.review.heading') }}</h2>
      <p v-if="proposals.length === 0" class="muted">{{ t('inbox.review.empty') }}</p>
      <template v-else>
        <p class="muted waiting">
          {{
            filtering
              ? t('inbox.review.filter.shown', {
                  shown: shownProposals.length,
                  total: proposals.length,
                })
              : t('inbox.review.waiting', { count: proposals.length })
          }}
        </p>
        <MbButton
          v-if="shownProposals.length > 1 && selected.length < shownProposals.length"
          variant="quiet"
          size="sm"
          data-select-all
          @click="selectAllShown"
          >{{ t('inbox.review.batch.selectAll', { count: shownProposals.length }) }}</MbButton
        >
        <div
          v-if="agentOptions.length > 1 || projectOptions.length > 1 || filtering"
          class="filters"
          role="group"
          :aria-label="t('inbox.review.filter.label')"
        >
          <MbPicker
            v-model="agentFilter"
            :label="t('inbox.review.filter.agent')"
            :options="agentOptions"
            :filter-placeholder="t('item.picker.find')"
            :empty-text="t('items.filter.noMatches')"
            :clear-label="t('inbox.review.filter.anyAgent')"
          >
            {{
              agentFilter
                ? t('inbox.review.filter.agentIs', {
                    name: optionLabel(agentOptions, agentFilter) ?? actorName(agentFilter),
                  })
                : t('inbox.review.filter.agent')
            }}
          </MbPicker>
          <MbPicker
            v-model="projectFilter"
            :label="t('inbox.review.filter.project')"
            :options="projectOptions"
            :filter-placeholder="t('item.picker.find')"
            :empty-text="t('items.filter.noMatches')"
            :clear-label="t('inbox.review.filter.anyProject')"
          >
            {{
              projectFilter
                ? t('inbox.review.filter.projectIs', {
                    name:
                      optionLabel(projectOptions, projectFilter) ??
                      t('inbox.review.filter.unknownProject'),
                  })
                : t('inbox.review.filter.project')
            }}
          </MbPicker>
          <MbButton v-if="filtering" variant="quiet" size="sm" @click="clearFilters">{{
            t('inbox.review.filter.clear')
          }}</MbButton>
        </div>
        <p v-if="shownProposals.length === 0" class="muted">
          {{ t('inbox.review.filter.none') }}
        </p>
      </template>
      <div
        v-if="selectedProposals.length > 0"
        class="batch"
        role="group"
        :aria-label="t('inbox.review.batch.label')"
      >
        <p>{{ t('inbox.review.batch.count', { count: selectedProposals.length }) }}</p>
        <MbButton @click="decideMany(selectedProposals, true)">{{
          t('inbox.review.batch.approve', { count: selectedProposals.length })
        }}</MbButton>
        <MbButton
          variant="secondary"
          aria-haspopup="dialog"
          @click="rejecting = selectedProposals"
          >{{ t('inbox.review.batch.reject', { count: selectedProposals.length }) }}</MbButton
        >
        <MbButton variant="quiet" @click="selected = []">{{ t('items.bulk.clear') }}</MbButton>
      </div>
      <ul v-if="shownProposals.length > 0" ref="reviewList" class="list">
        <li
          v-for="proposal in shownProposals"
          :key="proposal.id"
          class="proposal"
          :data-proposal="proposal.id"
          @keydown="onProposalKey($event, proposal)"
        >
          <label class="pick">
            <input
              v-model="selected"
              type="checkbox"
              :value="proposal.id"
              :aria-keyshortcuts="singleKeyShortcuts ? 'X' : undefined"
            />
            <span class="mb-visually-hidden">{{
              t('inbox.review.batch.select', { change: changeText(proposal) })
            }}</span>
          </label>
          <p class="change">
            <RouterLink v-if="itemLink(proposal.item_id)" :to="itemLink(proposal.item_id)!">{{
              changeText(proposal)
            }}</RouterLink>
            <template v-else>{{ changeText(proposal) }}</template>
          </p>
          <p class="meta">
            {{
              proposal.on_behalf_of_actor_id
                ? t('inbox.review.byOnBehalf', {
                    proposer: actorName(proposal.proposer_actor_id),
                    principal: actorName(proposal.on_behalf_of_actor_id),
                  })
                : t('inbox.review.by', { proposer: actorName(proposal.proposer_actor_id) })
            }}
            {{ ' ' }}<time :datetime="proposal.created_at">{{ ago(proposal.created_at) }}</time>
          </p>
          <ProposalChanges
            :proposal="proposal"
            selectable
            :excluded="excludedFields[proposal.id] ?? []"
            @update:excluded="(fields: string[]) => (excludedFields[proposal.id] = fields)"
          />
          <ProposalRationale v-if="proposal.rationale_md" :source="proposal.rationale_md" />
          <details
            v-if="proposalItem(proposal)"
            class="context"
            @toggle="onContextToggle(proposal.id, $event)"
          >
            <summary>{{ t('inbox.review.context') }}</summary>
            <ItemActivity
              v-if="contextOpen.has(proposal.id)"
              :item="proposalItem(proposal)!"
              :limit="5"
            />
          </details>
          <div v-if="similar.get(proposal.id)" class="similar">
            <p :id="`${id}-similar-${proposal.id}`">
              {{
                t('inbox.review.similar', {
                  count: similar.get(proposal.id)!.length - 1,
                  proposer: actorName(proposal.proposer_actor_id),
                })
              }}
            </p>
            <MbButton
              variant="quiet"
              size="sm"
              :aria-describedby="`${id}-similar-${proposal.id}`"
              @click="decideMany(similar.get(proposal.id)!, true)"
              >{{
                t('inbox.review.batch.approve', { count: similar.get(proposal.id)!.length })
              }}</MbButton
            >
          </div>
          <p
            v-if="fieldCounts(proposal)?.kept === 0"
            :id="`${id}-none-${proposal.id}`"
            class="none"
          >
            {{ t('inbox.review.keepNone') }}
          </p>
          <div class="actions">
            <MbButton
              variant="secondary"
              data-approve
              :aria-keyshortcuts="singleKeyShortcuts ? 'Y' : undefined"
              :unavailable="fieldCounts(proposal)?.kept === 0"
              :aria-describedby="
                fieldCounts(proposal)?.kept === 0 ? `${id}-none-${proposal.id}` : undefined
              "
              @click="approve(proposal)"
            >
              {{
                fieldCounts(proposal) && fieldCounts(proposal)!.kept < fieldCounts(proposal)!.total
                  ? t('inbox.review.approveSome', {
                      kept: fieldCounts(proposal)!.kept,
                      total: fieldCounts(proposal)!.total,
                    })
                  : t('inbox.review.approve')
              }}
              <span class="mb-visually-hidden">{{ changeText(proposal) }}</span>
            </MbButton>
            <MbButton
              v-if="editable(proposal)"
              variant="secondary"
              :aria-keyshortcuts="singleKeyShortcuts ? 'E' : undefined"
              @click="editing = proposal"
            >
              {{ t('inbox.review.editApprove') }}
              <span class="mb-visually-hidden">{{ changeText(proposal) }}</span>
            </MbButton>
            <MbButton
              variant="secondary"
              :aria-keyshortcuts="singleKeyShortcuts ? 'N' : undefined"
              aria-haspopup="dialog"
              @click="rejecting = [proposal]"
            >
              {{ t('inbox.review.reject') }}
              <span class="mb-visually-hidden">{{ changeText(proposal) }}</span>
            </MbButton>
          </div>
        </li>
      </ul>
    </section>

    <section :aria-labelledby="`${id}-notifications`">
      <div class="section-head">
        <h2 :id="`${id}-notifications`" tabindex="-1">{{ t('inbox.notifications.heading') }}</h2>
        <div class="head-actions">
          <MbButton
            v-if="unread > 0"
            variant="quiet"
            size="sm"
            :aria-keyshortcuts="singleKeyShortcuts ? 'Shift+U' : undefined"
            @click="markAllRead"
            >{{ t('inbox.markAllRead') }}</MbButton
          >
          <MbButton
            v-if="notifications.length > 0"
            variant="secondary"
            size="sm"
            :pressed="unreadOnly"
            @update:pressed="setUnreadOnly"
            >{{ t('inbox.filter.unread') }}</MbButton
          >
        </div>
      </div>
      <p v-if="notifications.length === 0" class="muted">{{ t('inbox.notifications.empty') }}</p>
      <p v-else-if="rows.length === 0" class="muted">{{ t('inbox.notifications.noUnread') }}</p>
      <ul v-else ref="notificationList" class="list">
        <li
          v-for="row in rows"
          :key="row.key"
          class="notification"
          :class="{ unread: row.unreadIds.length > 0, revealed: revealed === row.key }"
          :data-swipe-row="row.key"
          @keydown="onNotificationKey($event, row)"
        >
          <button
            v-if="row.unreadIds.length > 0"
            type="button"
            class="swipe-action"
            data-swipe-action
            :aria-describedby="`${id}-n-${row.key}`"
          >
            <MbIcon name="check" />{{ t('inbox.markRead') }}
          </button>
          <div class="row" data-swipe-body>
            <span v-if="row.unreadIds.length > 0" class="dot" aria-hidden="true"></span>
            <span v-if="row.unreadIds.length > 0" class="mb-visually-hidden">{{
              t('inbox.unread')
            }}</span>
            <span
              v-if="isReminder(row.newest)"
              :class="['reminder', { 'reminder--overdue': row.newest.reason === 'overdue' }]"
              aria-hidden="true"
            >
              <MbIcon :name="row.newest.reason === 'overdue' ? 'alert' : 'calendar'" />
            </span>
            <ActorAvatar v-else :actor="avatarOf(row.newest)" size="sm" />
            <span class="body">
              <component
                :is="notificationLink(row.newest) ? RouterLink : 'span'"
                :id="`${id}-n-${row.key}`"
                :to="notificationLink(row.newest)"
                class="text"
                :draggable="notificationLink(row.newest) ? 'false' : undefined"
                @click="notificationLink(row.newest) && open(row)"
                >{{ notificationText(row.newest) }}</component
              >
              <span v-if="row.earlier > 0" class="earlier">{{
                t('inbox.earlierUpdates', { count: row.earlier })
              }}</span>
            </span>
            <time :datetime="row.newest.created_at" class="when">{{
              ago(row.newest.created_at)
            }}</time>
            <MbIconButton
              v-if="row.unreadIds.length > 0"
              icon="check"
              size="sm"
              class="mark"
              :label="t('inbox.markRead')"
              :aria-describedby="`${id}-n-${row.key}`"
              :aria-keyshortcuts="singleKeyShortcuts ? 'U' : undefined"
              @click="markOne(row)"
            />
            <MbIconButton
              v-else
              icon="inbox"
              size="sm"
              variant="quiet"
              class="mark"
              :label="t('inbox.markUnread')"
              :aria-describedby="`${id}-n-${row.key}`"
              :aria-keyshortcuts="singleKeyShortcuts ? 'U' : undefined"
              @click="markOneUnread(row)"
            />
            <MbMenuButton
              :ref="(menu) => setSnoozeMenu(row.key, menu)"
              :items="snoozeChoices"
              variant="quiet"
              align="end"
              class="snooze"
              :shortcut="singleKeyShortcuts ? 'H' : undefined"
              @select="snoozeRow(row, $event)"
            >
              <MbIcon name="clock" />
              <span class="mb-visually-hidden">{{
                t('inbox.snooze.label', { notification: notificationText(row.newest) })
              }}</span>
            </MbMenuButton>
            <MbIconButton
              icon="archive"
              size="sm"
              class="archive"
              :label="t('inbox.archive')"
              :aria-describedby="`${id}-n-${row.key}`"
              :aria-keyshortcuts="singleKeyShortcuts ? 'E' : undefined"
              @click="archiveRow(row)"
            />
          </div>
        </li>
      </ul>
      <ShowMore :count="next(matchingRows)" @more="more()" />
    </section>
    <EditProposalDialog
      v-if="editing"
      v-model:open="editOpen"
      :proposal="editing"
      :change="changeText(editing)"
      @approve="(args: Record<string, unknown>) => decide(editing!, true, { args })"
    />
    <RejectProposalDialog
      v-if="rejecting"
      v-model:open="rejectOpen"
      :change="
        rejecting.length === 1
          ? changeText(rejecting[0]!)
          : t('inbox.review.batch.change', { count: rejecting.length })
      "
      @reject="(reason: string) => rejectChosen(rejecting!, reason)"
    />
  </template>
</template>

<style scoped>
.muted {
  color: var(--mb-color-text-muted);
}

section {
  max-inline-size: 48rem;
}

section + section {
  margin-block-start: var(--mb-space-8);
}

.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
}

h2 {
  margin-block: 0 var(--mb-space-3);
}

.list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.proposal + .proposal {
  border-block-start: 1px solid var(--mb-color-hairline);
}

.proposal {
  display: grid;
  padding-block: var(--mb-space-4);
  grid-template-columns: auto 1fr;
  column-gap: var(--mb-space-2);
}

.proposal > :not(.pick) {
  grid-column: 2;
}

.proposal p {
  margin: 0;
}

/* The checkbox sits at the start of the first line, with a 24px target around it. */
.pick {
  display: grid;
  place-items: center;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin-block-start: -0.125rem;
}

.pick input {
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.none {
  margin-block: var(--mb-space-2) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.batch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-end: var(--mb-space-3);
  padding: var(--mb-space-2) var(--mb-space-3);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-accent-soft);
}

.batch p {
  margin: 0;
  margin-inline-end: auto;
  font-weight: 600;
}

.change {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.meta {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.when {
  flex: none;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.meta {
  margin-block-start: var(--mb-space-1);
}

.context {
  margin-block-start: var(--mb-space-2);
}

.context summary {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  cursor: pointer;
}

.context[open] summary {
  margin-block-end: var(--mb-space-2);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block: var(--mb-space-2) var(--mb-space-3);
}

.similar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  margin-block-start: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-3);
}

.notification {
  position: relative;
  border-block-end: 1px solid var(--mb-color-hairline);
}

.row {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  background-color: var(--mb-color-bg);
  transition: translate var(--mb-duration-fast) var(--mb-ease-standard);
}

[data-swiping] .row {
  transition: none;
}

.body {
  flex: 1;
  overflow-wrap: anywhere;
}

/* "2 earlier updates" under the newest notification of an item. */
.earlier {
  display: block;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.mark,
.snooze,
.archive {
  flex: none;
  align-self: center;
}

/* The menu's wrapper is inline-block; as a flex box it lines up with the other buttons. */
.snooze {
  display: flex;
}

/* Uncovered by swiping the row toward the inline end (phones only). */
.swipe-action {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  padding-inline: var(--mb-space-4);
  border: 0;
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  font: inherit;
  font-weight: 600;
  visibility: hidden;
  user-select: none;
  -webkit-user-select: none;
}

/* Clipped only while swiped, so focus rings at the row's edges stay whole otherwise. */
.revealed {
  overflow: hidden;
}

.revealed .swipe-action {
  visibility: visible;
}

.swipe-action:focus-visible {
  outline: 2px solid var(--mb-color-focus);
  outline-offset: -4px;
}

@media (width < 40rem) {
  .notification {
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }

  /* The text gets the full first line; the time and the buttons share a second one under it. */
  .row {
    flex-wrap: wrap;
    row-gap: 0;
  }

  .body {
    flex-basis: calc(100% - 3rem);
  }

  .when {
    flex: 1;
    align-self: center;
    padding-inline-start: 2rem;
  }
}

/* Unread notifications read in full text colour at weight 600; read ones step back. */
.notification:not(.unread) .text {
  color: var(--mb-color-text-muted);
}

.unread .text {
  color: var(--mb-color-text);
  font-weight: 600;
}

.reminder {
  display: inline-grid;
  flex: none;
  place-items: center;
  align-self: center;
  inline-size: var(--mb-avatar-sm);
  block-size: var(--mb-avatar-sm);
  border-radius: 50%;
  background-color: var(--mb-color-sunken);
  color: var(--mb-color-text-muted);
}

.reminder--overdue {
  background-color: var(--mb-color-danger-soft);
  color: var(--mb-color-danger);
}

.dot {
  flex: none;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
  background-color: var(--mb-color-highlight);
  box-shadow: inset 0 0 0 1px var(--mb-color-highlight-edge);
}

@media (forced-colors: active) {
  .swipe-action {
    border: 1px solid ButtonText;
    background-color: ButtonFace;
    color: ButtonText;
  }

  .dot {
    background-color: CanvasText;
  }
}
</style>
