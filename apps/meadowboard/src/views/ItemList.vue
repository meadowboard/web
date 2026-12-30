<script setup lang="ts">
import type { ActorKind } from '@meadowboard/sync-core';
import { announce, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import type { Field } from '../connection/config.ts';
import { useI18n } from '../i18n/index.ts';
import type { Actor, Cycle, Item, Label, Project, Status } from '../workspace/index.ts';
import { cycleDates } from './cycles.ts';
import { isApple } from '../undo.ts';
import ActorAvatar from './ActorAvatar.vue';
import { stepMove, type ItemMove, type MoveStep } from './list-moves.ts';
import { useRowDrag, type DropTarget } from './row-drag.ts';
import { isMenuKey, isSelectAll, selectsFromMenu } from './click-select.ts';
import BlockedNote from './BlockedNote.vue';
import LabelChips from './LabelChips.vue';
import PendingMark from './PendingMark.vue';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';
import ShowMore from './ShowMore.vue';
import { useShowMore } from './show-more.ts';
import { statusName } from './status-name.ts';
import { laneKeys, laneName, lanesOf, NO_LANE } from './lanes.ts';
import {
  DEFAULT_LIST_PROPERTIES,
  isFieldProperty,
  type FieldProperty,
  type Lane,
  type ListProperty,
  type RowProperty,
} from './saved-views.ts';
import FieldValue from '../fields/FieldValue.vue';
import { workspaceValue } from '../fields/item-fields.ts';
import { formatDay } from './releases.ts';
import { estimateText } from './estimates.ts';
import { formatStatusAge, statusAge, useMinuteClock } from './status-age.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';

/**
 * Items as a list grouped by status, in workflow order: a `<section>` with a heading and a
 * `<ul>` per group, and one `<li>` per item holding its title link and controls. Not a grid:
 * screen reader users get a plain list of links with headings, and `J`/`K` or the arrow keys
 * move between titles across groups.
 */
const props = defineProps<{
  project: Project;
  /** The items to show, already filtered and in order. */
  items: Item[];
  /** The project's statuses in workflow order. */
  statuses: Status[];
  /** The accessible name of the whole list. */
  label: string;
  selected: ReadonlySet<string>;
  /** False in an archived project, where nothing can change. */
  selectable: boolean;
  actorById: ReadonlyMap<string, Pick<Actor, 'kind' | 'display_name'>>;
  labelsOf: (item: Item) => Label[];
  blockersOf: (item: Item) => string[];
  /** Open every group, such as while the list is filtered, so no match is folded away. */
  expandAll?: boolean;
  /**
   * Moves an item to another place in the manual order. Without it, rows can't be moved (an
   * archived project).
   */
  move?: (move: ItemMove) => Promise<void>;
  /** The name of the field the list is sorted by, if any: rows can then only be moved after
   * switching back to the manual order. */
  sortedBy?: string;
  /**
   * Groups by cycle instead of status: one section per cycle given, in that order and shown even
   * when empty, then "No cycle" for the rest. Moving a row past a section's edge moves it into
   * the neighbouring section.
   */
  cycles?: Cycle[];
  /** Items someone else just changed, with the kind of actor, which get the remote-change fade. */
  remoteChanges?: ReadonlyMap<string, ActorKind>;
  /** Items whose last change the server refused, which get the refused-change bar. */
  rejected?: ReadonlyMap<string, number>;
  /** The items with a change waiting to sync, which get the pending mark. */
  pending?: ReadonlySet<string>;
  /**
   * Groups by assignee or priority instead of status: one section per value shown, then the
   * section for items without one. Moving a row into another section, by keyboard past a
   * section's edge or by dropping it there, gives it that section's assignee or priority.
   */
  groupBy?: Lane;
  /** The custom field `groupBy` names, when it names one. */
  laneField?: Field;
  /** The properties each row shows besides its title; the default ones when not given. */
  properties?: readonly RowProperty[];
  /** The custom fields that apply to the project, for the `field:<key>` properties. */
  fields?: ReadonlyMap<FieldProperty, Field>;
  /**
   * Items can open in the panel beside the list: Space on a row, or Peek in its menu, emits
   * `peek`; the open one (`peekId`) is marked as current.
   */
  peekable?: boolean;
  peekId?: string;
}>();
const emit = defineEmits<{
  /** Opens the item in the panel beside the list. */
  peek: [item: Item];
  /** Focus moved to the item's title, so a panel showing another item can follow it. */
  cursor: [item: Item];
  toggle: [item: Item, checked: boolean];
  /** Selects or clears every item in one group, from the checkbox in its header. */
  selectGroup: [items: Item[], checked: boolean];
  /** Starts a new item in a status group's status, from the plus in its header. */
  add: [status: Status];
}>();

/** How much of a group is selected, for the checkbox in its header. */
function groupSelection(items: Item[]): 'all' | 'some' | 'none' {
  const count = items.filter((item) => props.selected.has(item.id)).length;
  return count === 0 ? 'none' : count === items.length ? 'all' : 'some';
}
/**
 * Clearing the last selected group takes the checkbox away with the selection, so focus moves to
 * the group's own toggle rather than being lost.
 */
async function onGroupChange(items: Item[], event: Event) {
  const box = event.target as HTMLInputElement;
  const header = box.closest('.group-header');
  emit('selectGroup', items, box.checked);
  await nextTick();
  if (!box.isConnected) header?.querySelector<HTMLElement>('.group-toggle')?.focus();
}
const groupSelectable = (items: Item[]) =>
  props.selectable && props.selected.size > 0 && items.length > 0;

const i18n = useI18n();
const { t } = i18n;
const id = useId();

/** Done and cancelled work starts folded away, so the list opens on what is still to do. */
const FOLDED = new Set(['done', 'cancelled']);
const toggled = ref(new Set<string>());
const { shown: capped, next: nextCount, more, reveal } = useShowMore(50);

interface Group {
  key: string;
  status?: Status;
  /** In a list grouped by cycle: the cycle, or null for "No cycle". */
  cycle?: Cycle | null;
  /** In a list grouped by assignee or priority: the group's name. */
  lane?: string;
  items: Item[];
}

/** The key of the "No cycle" section. */
const NO_CYCLE = 'no-cycle';
/** The key of the section for items without an assignee or priority. */
const NO_LANE_KEY = 'none';
/** The assignee or priority a lane section stands for, as an item holds it. */
const laneValue = (group: Group) => (group.key === NO_LANE_KEY ? NO_LANE : group.key);
const laneColor = (key: string) =>
  props.laneField?.options.find((o) => o.id === key)?.color ?? 'gray';

const collator = computed(() => new Intl.Collator(i18n.locale.value, { sensitivity: 'base' }));
const shown = computed(() => new Set(props.properties ?? DEFAULT_LIST_PROPERTIES));
const shows = (property: ListProperty) => shown.value.has(property);
/** The custom fields rows show, in the order they were chosen. */
const shownFields = computed(() =>
  [...shown.value].flatMap((property) => {
    const field = isFieldProperty(property) ? props.fields?.get(property) : undefined;
    return field ? [field] : [];
  }),
);

/** Today's date on this device, to mark open items that are past their due date. */
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const overdue = (item: Item) => Boolean(item.due_on && item.due_on < today() && !closed(item));
/** What a screen reader hears for the due date: overdue, and whether the item repeats. */
const dueKey = (item: Item) =>
  `items.row.${overdue(item) ? 'overdue' : 'due'}${item.recurrence ? 'Repeats' : ''}`;
/** The project's estimate scale, so sizes read as S or M rather than 2 or 3. */
const scale = computed(() => props.project.estimate_scale);
/** For how long each item has been in its status, when rows show it. */
const now = useMinuteClock();

const groups = computed<Group[]>(() => {
  const by = props.groupBy;
  if (by) {
    const name = (key: string) => laneName(t, by, key, props.actorById, props.laneField);
    return laneKeys(props.items, by, name, collator.value, props.laneField).map((key) => ({
      key: key || NO_LANE_KEY,
      lane: name(key),
      items: props.items.filter((item) => lanesOf(item, by).includes(key)),
    }));
  }
  if (props.cycles) {
    const byCycle = new Map<string, Item[]>();
    const known = new Set(props.cycles.map((cycle) => cycle.id));
    for (const item of props.items) {
      const key = item.cycle_id && known.has(item.cycle_id) ? item.cycle_id : NO_CYCLE;
      byCycle.set(key, [...(byCycle.get(key) ?? []), item]);
    }
    return [
      ...props.cycles.map((cycle) => ({
        key: cycle.id,
        cycle,
        items: byCycle.get(cycle.id) ?? [],
      })),
      { key: NO_CYCLE, cycle: null, items: byCycle.get(NO_CYCLE) ?? [] },
    ];
  }
  const known = new Set(props.statuses.map((status) => status.id));
  const byStatus = new Map<string, Item[]>();
  for (const item of props.items) {
    const key = known.has(item.status_id) ? item.status_id : '';
    byStatus.set(key, [...(byStatus.get(key) ?? []), item]);
  }
  const list: Group[] = props.statuses
    .map((status) => ({ key: status.id, status, items: byStatus.get(status.id) ?? [] }))
    .filter((group) => group.items.length > 0);
  const unknown = byStatus.get('');
  if (unknown) list.push({ key: '', items: unknown });
  return list;
});

/** A group's name, as its heading says it and announcements use it. */
function groupName(group: Group | undefined): string {
  if (group?.lane !== undefined) return group.lane;
  if (group?.cycle !== undefined) return group.cycle ? group.cycle.name : t('items.group.noCycle');
  return statusName(i18n, group?.status);
}

function isOpen(key: string, status?: Status): boolean {
  const folded = !props.expandAll && FOLDED.has(status?.category ?? '');
  return toggled.value.has(key) ? folded : !folded;
}

function toggleGroup(key: string) {
  const next = new Set(toggled.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  toggled.value = next;
}

const reference = (item: Item) =>
  item.number != null ? `${props.project.key}-${item.number}` : undefined;

/** Every reference gets the width of the widest one shown, so titles line up. */
const referenceWidth = computed(() => {
  const widest = Math.max(4, ...props.items.map((item) => reference(item)?.length ?? 0));
  return `${widest}ch`;
});

const closed = (item: Item) => {
  const category = props.statuses.find((s) => s.id === item.status_id)?.category;
  return category === 'done' || category === 'cancelled';
};
const statusOf = (item: Item) => props.statuses.find((s) => s.id === item.status_id);
const assignee = (item: Item) =>
  item.assignee_actor_id ? props.actorById.get(item.assignee_actor_id) : undefined;

const root = ref<HTMLElement>();

const STEPS: readonly MoveStep[] = ['top', 'up', 'down', 'bottom'];
const ALT = isApple ? '⌥' : 'Alt';
const SHIFT = isApple ? '⇧' : 'Shift';
/** The keys that make each move from a focused row, shown in its menu. */
const STEP_KEYS: Record<MoveStep, { keys: string[][]; ariaKeys: string }> = {
  top: { keys: [[ALT, SHIFT, '↑']], ariaKeys: 'Alt+Shift+ArrowUp' },
  up: { keys: [[ALT, '↑']], ariaKeys: 'Alt+ArrowUp' },
  down: { keys: [[ALT, '↓']], ariaKeys: 'Alt+ArrowDown' },
  bottom: { keys: [[ALT, SHIFT, '↓']], ariaKeys: 'Alt+Shift+ArrowDown' },
};
const CTRL = isApple ? '⌘' : 'Ctrl';
const CTRL_ARIA = isApple ? 'Meta' : 'Control';
const COPY_KEYS = {
  'copy-reference': { keys: [[CTRL, 'C']], ariaKeys: `${CTRL_ARIA}+C` },
  'copy-link': { keys: [[CTRL, SHIFT, 'C']], ariaKeys: `${CTRL_ARIA}+Shift+C` },
};

const router = useRouter();
/** The item's address, to paste anywhere. */
function itemLink(item: Item): string {
  const to = router.resolve({
    name: 'item',
    params: { projectKey: props.project.key, itemId: item.id },
  });
  return new URL(to.href, location.href).href;
}

/**
 * Copies the item's reference ("WEB-12") or its link. An item without a number yet has no
 * reference to share, so its link is copied instead.
 */
async function copy(item: Item, what: 'reference' | 'link') {
  const ref = what === 'reference' ? reference(item) : undefined;
  try {
    await navigator.clipboard.writeText(ref ?? itemLink(item));
    announce(ref ? t('items.row.referenceCopied', { reference: ref }) : t('item.linkCopied'));
  } catch {
    announce(t('items.row.notCopied'));
  }
}

/** The group the item is listed in: the given one when it is listed in several. */
const groupOf = (item: Item, key?: string) =>
  (key === undefined ? undefined : groups.value.find((g) => g.key === key)) ??
  groups.value.find((g) => g.items.some((i) => i.id === item.id));

/** The row's menu: moves that can't go further are unavailable, and all are while sorted. */
function menuItems(item: Item, groupKey?: string) {
  const group = groupOf(item, groupKey);
  const peek = props.peekable
    ? [{ id: 'peek', label: t('items.row.peek'), icon: 'peek' as const, keys: [['Space']] }]
    : [];
  const select =
    props.selectable && selectsFromMenu() && !props.selected.has(item.id)
      ? [{ id: 'select', label: t('items.row.select'), icon: 'check' as const }]
      : [];
  const copying = [
    {
      id: 'copy-reference',
      label: t('items.row.copyReference'),
      icon: 'copy' as const,
      ...COPY_KEYS['copy-reference'],
    },
    {
      id: 'copy-link',
      label: t('item.copyLink'),
      icon: 'link' as const,
      ...COPY_KEYS['copy-link'],
    },
  ];
  if (!props.move) return [...select, ...peek, ...copying];
  return [...select, ...peek, ...copying, ...moveItems(item, group)];
}

function moveItems(item: Item, group: Group | undefined) {
  return STEPS.map((step) => ({
    id: step,
    label: t(`items.move.${step}`),
    ...STEP_KEYS[step],
    disabled:
      Boolean(props.sortedBy) ||
      !(stepMove(group?.items ?? [], item, step) ?? crossMove(group, item, step)),
  }));
}

/** Runs a move, then puts focus back on the moved item's title, wherever its row went. */
async function moveBy(item: Item, step: MoveStep, groupKey?: string) {
  if (!props.move) return;
  if (props.sortedBy) {
    announce(t('items.move.sorted', { column: props.sortedBy }));
    return;
  }
  const group = groupOf(item, groupKey);
  const within = group && stepMove(group.items, item, step);
  // A move within a lane section keeps the item in it.
  const found =
    within && group.lane !== undefined
      ? { ...within, lane: laneValue(group) }
      : (within ?? crossMove(group, item, step));
  const move =
    found && group?.lane !== undefined ? { ...found, fromLane: laneValue(group) } : found;
  if (!move) {
    announce(
      t(step === 'up' || step === 'top' ? 'items.move.atTop' : 'items.move.atBottom', {
        group: groupName(group),
      }),
    );
    return;
  }
  const hadFocus = root.value?.contains(document.activeElement);
  await props.move(move);
  await nextTick();
  revealItem(item.id);
  await nextTick();
  if (hadFocus) titleOf(item.id)?.focus();
}

/**
 * In a list grouped by cycle, a step past the edge of a section moves the item into the
 * neighbouring one: up from the top lands at the end of the section above, down from the
 * bottom at the start of the section below. Undefined at the list's ends, or by status.
 */
function crossMove(group: Group | undefined, item: Item, step: MoveStep): ItemMove | undefined {
  if (!group || (step !== 'up' && step !== 'down')) return undefined;
  if (group.cycle === undefined && group.lane === undefined) return undefined;
  const index = groups.value.indexOf(group);
  const next = groups.value[index + (step === 'up' ? -1 : 1)];
  if (!next) return undefined;
  // Ranks are the project's one order, so "first" in the project is first in any section.
  // An item with several choices may already be listed there; it never goes after itself.
  const after =
    step === 'up' ? (next.items.filter((other) => other.id !== item.id).at(-1) ?? null) : null;
  if (next.lane !== undefined)
    return { item, statusId: item.status_id, lane: laneValue(next), after };
  return { item, statusId: item.status_id, cycleId: next.cycle?.id ?? null, after };
}

/** Shows the item's row if its group's cap hides it, wherever it is listed. */
function revealItem(id: string) {
  for (const group of groups.value) {
    const index = group.items.findIndex((i) => i.id === id);
    if (index >= 0) reveal(index, group.key);
  }
}

function titleOf(id: string) {
  return root.value?.querySelector<HTMLAnchorElement>(`li.row[data-item-id="${id}"] a.title`);
}

function onMenu(item: Item, step: string, groupKey: string) {
  if (step === 'select') emit('toggle', item, true);
  else if (step === 'peek') emit('peek', item);
  else if (step === 'copy-reference') void copy(item, 'reference');
  else if (step === 'copy-link') void copy(item, 'link');
  else void moveBy(item, step as MoveStep, groupKey);
}

/** A pointer drop: the item goes before `beforeId` in the group, or to its end. */
function onDrop(id: string, drop: DropTarget, fromGroupKey: string) {
  const item = props.items.find((i) => i.id === id);
  const group = groups.value.find((g) => g.key === drop.groupKey);
  const from = groups.value.find((g) => g.key === fromGroupKey);
  if (!item || !group || !props.move) return;
  if (group.cycle === undefined && group.lane === undefined && !group.status) return;
  // The end of a capped group is its last row shown.
  const others = capped(group.items, group.key).filter((i) => i.id !== id);
  const index = drop.beforeId ? others.findIndex((i) => i.id === drop.beforeId) : others.length;
  const after = others[index - 1] ?? null;
  const sameGroup = group === from || (!from && group.items.some((i) => i.id === id));
  if (sameGroup) {
    const current = group.items.findIndex((i) => i.id === id);
    if ((group.items[current - 1]?.id ?? null) === (after?.id ?? null)) return;
  }
  void props.move(
    group.lane !== undefined
      ? {
          item,
          statusId: item.status_id,
          lane: laneValue(group),
          ...(from?.lane !== undefined ? { fromLane: laneValue(from) } : {}),
          after,
        }
      : group.cycle === undefined
        ? { item, statusId: group.status!.id, after }
        : { item, statusId: item.status_id, cycleId: group.cycle?.id ?? null, after },
  );
}

const drag = useRowDrag({
  root,
  enabled: () => Boolean(props.move),
  blockedMessage: () =>
    props.sortedBy ? t('items.move.sorted', { column: props.sortedBy }) : undefined,
  onDrop,
});
const draggedItem = computed(() =>
  drag.dragging.value ? props.items.find((i) => i.id === drag.dragging.value!.id) : undefined,
);

/** Where the drop line goes: above a row, or below the last row of a group. */
function dropBefore(item: Item) {
  return drag.target.value?.beforeId === item.id;
}
function dropAtEnd(group: { key: string; items: Item[] }, item: Item) {
  const target = drag.target.value;
  if (!target || target.groupKey !== group.key || target.beforeId !== null) return false;
  const others = capped(group.items, group.key).filter((i) => i.id !== drag.dragging.value?.id);
  return others.at(-1)?.id === item.id;
}

function titleLinks(): HTMLAnchorElement[] {
  return [...(root.value?.querySelectorAll<HTMLAnchorElement>('a.title') ?? [])].filter(
    (link) => !link.closest('[hidden]'),
  );
}

/** Each row's "More" menu, by item id, so a right-click or Shift+F10 can open it. */
const rowMenus = new Map<string, InstanceType<typeof MbMenuButton>>();
function setRowMenu(itemId: string, menu: unknown) {
  if (menu) rowMenus.set(itemId, menu as InstanceType<typeof MbMenuButton>);
  else rowMenus.delete(itemId);
}

/**
 * A right-click on a row opens the row's own menu instead of the browser's; with Shift the
 * browser's menu stays available. A long press that starts a drag keeps its own handling.
 */
function onContextmenu(event: MouseEvent) {
  if (event.shiftKey || event.defaultPrevented) return;
  const row = (event.target as Element).closest<HTMLElement>('li.row');
  const menu = row && rowMenus.get(row.dataset.itemId ?? '');
  if (!menu) return;
  event.preventDefault();
  menu.show('first');
}

/** Moves focus from one title to another: J/K or the arrow keys, and Home/End. */
function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  const row = target.closest<HTMLElement>('li.row');
  if (!row) return;
  // Alt+Up/Down moves the row one place, with Shift to the top or bottom of its group.
  if (event.altKey && !event.ctrlKey && !event.metaKey && /^Arrow(Up|Down)$/.test(event.key)) {
    const item = props.items.find((i) => i.id === row.dataset.itemId);
    if (!item || !props.move) return;
    event.preventDefault();
    const up = event.key === 'ArrowUp';
    const groupKey = row.closest<HTMLElement>('[data-group-key]')?.dataset.groupKey;
    void moveBy(item, event.shiftKey ? (up ? 'top' : 'bottom') : up ? 'up' : 'down', groupKey);
    return;
  }
  // Shift+F10 (or the context menu key) on a row opens its menu, as a right-click does.
  if (isMenuKey(event)) {
    const menu = rowMenus.get(row.dataset.itemId ?? '');
    if (!menu) return;
    event.preventDefault();
    menu.show('first');
    return;
  }
  // Ctrl+A (⌘A) on a row selects every item shown.
  if (props.selectable && isSelectAll(event)) {
    event.preventDefault();
    emit('selectGroup', props.items, true);
    return;
  }
  const onTitle = target.matches('a.title');
  // Ctrl+C (⌘C) on a row copies its reference, with Shift its link. Selected text is copied
  // as usual.
  const command = isApple ? event.metaKey : event.ctrlKey;
  if (onTitle && command && !event.altKey && event.key.toLowerCase() === 'c') {
    if (window.getSelection()?.isCollapsed === false) return;
    const item = props.items.find((i) => i.id === row.dataset.itemId);
    if (!item) return;
    event.preventDefault();
    void copy(item, event.shiftKey ? 'link' : 'reference');
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  // Space on a title shows the item in the panel beside the list; focus stays on the row.
  if (onTitle && event.key === ' ' && props.peekable && !event.shiftKey) {
    const item = props.items.find((i) => i.id === row.dataset.itemId);
    if (!item) return;
    event.preventDefault();
    emit('peek', item);
    return;
  }
  const letters = singleKeyShortcuts.value;
  // X selects the row or clears it, as its checkbox does.
  if (onTitle && letters && props.selectable && event.key === 'x' && !event.shiftKey) {
    const item = props.items.find((i) => i.id === row.dataset.itemId);
    if (!item) return;
    event.preventDefault();
    emit('toggle', item, !props.selected.has(item.id));
    return;
  }
  const links = titleLinks();
  const current = links.indexOf(target.closest('li.row')!.querySelector('a.title')!);
  let next: number | undefined;
  if ((letters && event.key === 'j') || (onTitle && event.key === 'ArrowDown')) next = current + 1;
  else if ((letters && event.key === 'k') || (onTitle && event.key === 'ArrowUp'))
    next = current - 1;
  else if (onTitle && event.key === 'Home') next = 0;
  else if (onTitle && event.key === 'End') next = links.length - 1;
  if (next === undefined) return;
  event.preventDefault();
  const link = links[Math.max(0, Math.min(links.length - 1, next))];
  link?.focus();
  // Shift+Up/Down extends the selection: the row left and the row reached are both selected.
  if (event.shiftKey && props.selectable && /^Arrow(Up|Down)$/.test(event.key)) {
    for (const id of [row.dataset.itemId, link?.closest<HTMLElement>('li.row')?.dataset.itemId]) {
      const item = props.items.find((i) => i.id === id);
      if (item && !props.selected.has(item.id)) emit('toggle', item, true);
    }
  }
}

/** J or K with nothing focused puts focus on the first title, so the cursor is one key away. */
function onDocumentKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if ((event.key !== 'j' && event.key !== 'k') || !singleKeyShortcuts.value) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) return;
  const first = titleLinks()[0];
  if (!first) return;
  event.preventDefault();
  first.focus();
}

onMounted(() => document.addEventListener('keydown', onDocumentKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onDocumentKeydown));
</script>

<template>
  <div
    ref="root"
    class="item-list"
    :class="{ selecting: selected.size > 0 }"
    role="region"
    :aria-label="label"
    :style="{ '--ref-width': referenceWidth }"
    @keydown="onKeydown"
    @contextmenu="onContextmenu"
    @pointerdown="drag.onPointerdown"
    @dragstart.prevent
  >
    <section
      v-for="group in groups"
      :key="group.key"
      class="group"
      :class="{
        'drop-into':
          drag.target.value?.groupKey === group.key &&
          (!isOpen(group.key, group.status) || group.items.length === 0),
      }"
      :data-group-key="group.key"
      :aria-labelledby="`${id}-${group.key}-heading`"
    >
      <!-- With a selection, each group header gets a checkbox that selects the whole group. -->
      <div class="group-header" :class="{ 'with-select': groupSelectable(group.items) }">
        <span v-if="groupSelectable(group.items)" class="group-select">
          <input
            type="checkbox"
            class="select"
            :checked="groupSelection(group.items) === 'all'"
            :indeterminate="groupSelection(group.items) === 'some'"
            :aria-label="
              t('items.bulk.selectGroup', { count: group.items.length, group: groupName(group) })
            "
            @change="onGroupChange(group.items, $event)"
          />
        </span>
        <h2 :id="`${id}-${group.key}-heading`" class="group-heading">
          <button
            type="button"
            class="group-toggle"
            :aria-expanded="isOpen(group.key, group.status)"
            :aria-controls="`${id}-${group.key}-rows`"
            @click="toggleGroup(group.key)"
          >
            <MbIcon name="chevron-end" class="group-chevron" />
            <template v-if="group.lane !== undefined">
              <PriorityMark
                v-if="groupBy === 'priority'"
                class="group-icon"
                :priority="Number(laneValue(group)) || 0"
              />
              <span
                v-else-if="laneField && laneField.type !== 'actor' && laneValue(group)"
                class="group-icon swatch"
                :style="{ backgroundColor: `var(--mb-label-${laneColor(laneValue(group))})` }"
                aria-hidden="true"
              ></span>
              <ActorAvatar
                v-else-if="laneValue(group) && actorById.get(laneValue(group))"
                :actor="actorById.get(laneValue(group))!"
                size="sm"
              />
              <span v-else class="group-icon unassigned" aria-hidden="true"></span>
            </template>
            <MbIcon v-else-if="group.cycle" name="cycle" class="group-icon" />
            <span
              v-else-if="group.cycle === null"
              class="group-icon no-cycle"
              aria-hidden="true"
            ></span>
            <StatusGlyph v-else :category="group.status?.category ?? ''" />
            <span class="group-name">{{ groupName(group) }}</span>
            <span v-if="group.cycle" class="group-dates">{{ cycleDates(i18n, group.cycle) }}</span>
            <span class="group-count">{{
              t('items.group.count', { count: group.items.length })
            }}</span>
          </button>
        </h2>
        <MbIconButton
          v-if="selectable && group.status && group.lane === undefined && group.cycle === undefined"
          class="group-add"
          icon="plus"
          size="sm"
          :label="t('items.group.add', { status: groupName(group) })"
          @click="emit('add', group.status)"
        />
      </div>
      <p
        v-if="group.items.length === 0 && isOpen(group.key, group.status)"
        :id="`${id}-${group.key}-rows`"
        class="group-empty"
      >
        {{ t('items.group.empty') }}
      </p>
      <ul
        v-else
        :id="`${id}-${group.key}-rows`"
        class="rows"
        :hidden="!isOpen(group.key, group.status)"
      >
        <li
          v-for="item in capped(group.items, group.key)"
          :key="item.id"
          class="row"
          :class="{
            selected: selected.has(item.id),
            peeked: peekId === item.id,
            closed: closed(item),
            lifted: drag.dragging.value?.id === item.id,
            'drop-before': dropBefore(item),
            'drop-after': dropAtEnd(group, item),
          }"
          :data-item-id="item.id"
          :data-remote-change="remoteChanges?.get(item.id)"
          :data-rejected="rejected?.has(item.id) ? '' : undefined"
        >
          <span class="slot select-slot">
            <input
              v-if="selectable"
              type="checkbox"
              class="select"
              :checked="selected.has(item.id)"
              :aria-label="
                t('items.bulk.selectItem', {
                  id: reference(item) ?? t('items.numberPending'),
                  title: item.title,
                })
              "
              @change="emit('toggle', item, ($event.target as HTMLInputElement).checked)"
            />
          </span>
          <span
            v-if="shows('priority')"
            class="slot priority"
            :class="{ 'priority--none': !item.priority }"
          >
            <PriorityMark :priority="item.priority ?? 0" />
            <span class="mb-visually-hidden">{{
              t('items.priority', { priority: String(item.priority ?? 0) })
            }}</span>
          </span>
          <template v-if="shows('key')">
            <span v-if="reference(item)" class="reference" translate="no">{{
              reference(item)
            }}</span>
            <span v-else class="reference pending">{{ t('items.numberPending') }}</span>
          </template>
          <!-- Under a status heading the glyph would repeat it on every row. -->
          <span
            v-if="shows('status')"
            class="status"
            :class="{ slot: group.lane !== undefined || group.cycle !== undefined }"
          >
            <StatusGlyph
              v-if="group.lane !== undefined || group.cycle !== undefined"
              :category="statusOf(item)?.category ?? ''"
            />
            <span class="mb-visually-hidden">{{ statusName(i18n, statusOf(item)) }}</span>
          </span>
          <RouterLink
            class="title"
            draggable="false"
            :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
            :aria-current="peekId === item.id ? 'true' : undefined"
            :aria-describedby="pending?.has(item.id) ? `${id}-pending-${item.id}` : undefined"
            @focus="emit('cursor', item)"
            >{{ item.title }}</RouterLink
          >
          <span class="trailing">
            <BlockedNote :blockers="blockersOf(item)" short />
            <span v-if="shows('labels') && labelsOf(item).length > 0" class="labels">
              <LabelChips :labels="labelsOf(item)" />
              <span v-if="labelsOf(item).length > 2" class="more-labels" aria-hidden="true">{{
                t('items.labels.more', { count: labelsOf(item).length - 2 })
              }}</span>
            </span>
            <span
              v-if="shows('due_on') && item.due_on"
              class="due"
              :class="{ overdue: overdue(item) }"
            >
              <MbIcon v-if="overdue(item)" name="alert" />
              <MbIcon v-if="item.recurrence" name="repeat" class="repeats" />
              <span class="mb-visually-hidden">{{
                t(dueKey(item), {
                  date: formatDay(i18n, item.due_on),
                })
              }}</span>
              <time :datetime="item.due_on" aria-hidden="true">{{
                formatDay(i18n, item.due_on)
              }}</time>
            </span>
            <PendingMark v-if="pending?.has(item.id)" :id="`${id}-pending-${item.id}`" />
            <span v-if="shows('estimate') && item.estimate != null" class="estimate">
              <span aria-hidden="true">{{ estimateText(i18n, scale, item.estimate) }}</span>
              <span class="mb-visually-hidden">{{
                t('items.row.estimateText', { estimate: estimateText(i18n, scale, item.estimate) })
              }}</span>
            </span>
            <span v-if="shows('status_changed_at') && statusAge(item, now)" class="age">
              <span aria-hidden="true">{{
                formatStatusAge(i18n, statusAge(item, now)!, 'narrow')
              }}</span>
              <span class="mb-visually-hidden">{{
                t('items.row.statusAge', {
                  status: statusName(i18n, statusOf(item)),
                  age: formatStatusAge(i18n, statusAge(item, now)!, 'long'),
                })
              }}</span>
            </span>
            <FieldValue
              v-for="field in shownFields"
              :key="field.id"
              :field="field"
              :value="workspaceValue(item, field.key)"
              :actor-by-id="actorById"
              labelled
            />
            <MbMenuButton
              v-if="move || peekable"
              :ref="(menu) => setRowMenu(item.id, menu)"
              class="row-menu"
              :items="menuItems(item, group.key)"
              variant="quiet"
              align="end"
              @select="onMenu(item, $event, group.key)"
            >
              <MbIcon name="more" />
              <span class="mb-visually-hidden">{{
                t('items.row.more', { item: reference(item) ?? item.title })
              }}</span>
            </MbMenuButton>
            <span v-if="shows('assignee')" class="slot assignee">
              <ActorAvatar v-if="assignee(item)" :actor="assignee(item)!" size="sm" />
              <span class="mb-visually-hidden">{{
                assignee(item)?.display_name ?? t('item.unassigned')
              }}</span>
            </span>
          </span>
        </li>
      </ul>
      <ShowMore
        class="list-more"
        :count="isOpen(group.key, group.status) ? nextCount(group.items, group.key) : 0"
        @more="more(group.key)"
      />
    </section>
    <div
      v-if="drag.dragging.value && draggedItem"
      class="drag-ghost"
      aria-hidden="true"
      :style="{
        transform: `translate(${drag.dragging.value.x}px, ${drag.dragging.value.y}px)`,
      }"
    >
      <span class="ghost-card">
        <span v-if="reference(draggedItem)" class="reference" translate="no">{{
          reference(draggedItem)
        }}</span>
        <span class="ghost-title">{{ draggedItem.title }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.item-list {
  container-type: inline-size;
  margin-inline: calc(-1 * var(--mb-page-gutter, 0px));
}

.group + .group {
  margin-block-start: var(--mb-space-2);
}

.group-header {
  position: sticky;
  z-index: 1;
  inset-block-start: var(--mb-top-bar-height, 0);
  display: flex;
  align-items: center;
  border-block-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-bg);
}

.group-heading {
  flex: 1;
  min-inline-size: 0;
  margin: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

/* The group's checkbox lines up with the rows' checkboxes below it. */
.group-select {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: 1.5rem;
  padding-inline-start: var(--mb-page-gutter, var(--mb-space-3));
}

.with-select .group-toggle {
  padding-inline-start: var(--mb-space-2);
}

.group-toggle {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  inline-size: 100%;
  min-block-size: var(--mb-control-lg);
  margin: 0;
  padding-block: 0;
  padding-inline: var(--mb-page-gutter, var(--mb-space-3));
  border: 0;
  background: none;
  color: var(--mb-color-text);
  font: inherit;
  text-align: start;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

@media (hover: hover) {
  .group-toggle:hover {
    background-color: var(--mb-color-hover);
  }
}

.group-toggle:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

.group-chevron {
  color: var(--mb-color-text-subtle);
  transition: transform var(--mb-duration-fast, 120ms) var(--mb-ease-standard, ease);
}

.group-toggle[aria-expanded='true'] .group-chevron {
  transform: rotate(90deg);
}

[dir='rtl'] .group-toggle[aria-expanded='true'] .group-chevron {
  transform: scaleX(-1) rotate(90deg);
}

.group-icon,
.group-dates {
  color: var(--mb-color-text-subtle);
}

.group-icon.swatch {
  inline-size: 0.625rem;
  block-size: 0.625rem;
  margin-inline: 0.1875rem;
  border-radius: 50%;
}

@media (forced-colors: active) {
  .group-icon.swatch {
    forced-color-adjust: none;
    outline: 1px solid CanvasText;
  }
}

.group-icon.no-cycle {
  box-sizing: border-box;
  inline-size: 1rem;
  block-size: 1rem;
  border: 1.5px dashed currentColor;
  border-radius: 50%;
}

.group-dates {
  font-size: var(--mb-font-size-xs);
  font-weight: 400;
}

.list-more {
  padding-inline: var(--mb-page-gutter, var(--mb-space-3));
}

.group-empty {
  margin: 0;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-page-gutter, var(--mb-space-3));
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-sm);
}

.age {
  color: var(--mb-color-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.group-count {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 400;
}

.group-add {
  flex: none;
  margin-inline-end: var(--mb-space-2);
}

/* With a mouse, the plus shows on hover and focus; touch screens always show it. */
@media (hover: hover) and (pointer: fine) {
  .group-header:not(:hover, :focus-within) .group-add {
    opacity: 0;
  }
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-row-height);
  padding-inline: var(--mb-page-gutter, var(--mb-space-3));
  border-block-end: 1px solid var(--mb-color-hairline-subtle, transparent);
  font-size: var(--mb-font-size-sm);
}

@media (hover: hover) {
  .row:hover {
    background-color: var(--mb-color-hover);
  }
}

/* Rows are drag handles: no text selection or touch callout while pressing them. */
.row {
  -webkit-touch-callout: none;
  user-select: none;
}

:global(.mb-dragging),
:global(.mb-dragging *) {
  cursor: grabbing !important;
}

/* The lifted row keeps its space as a sunken placeholder. */
.row.lifted {
  background-color: var(--mb-color-sunken, var(--mb-color-hover));
}

.row.lifted {
  outline: 1px dashed var(--mb-color-text-subtle);
  outline-offset: -1px;
}

.row.lifted .title {
  color: var(--mb-color-text-muted);
}

/* The drop position: a line between rows. */
.row.drop-before::before,
.row.drop-after::before {
  position: absolute;
  z-index: 3;
  inset-inline: 0;
  block-size: 0.125rem;
  background-color: var(--mb-color-accent);
  content: '';
  pointer-events: none;
}

.row.drop-before::before {
  inset-block-start: -0.0625rem;
}

.row.drop-after::before {
  inset-block-end: -0.0625rem;
}

/* Dropping on a folded group puts the item at its end. */
.group.drop-into .group-toggle {
  box-shadow: inset 0 0 0 0.125rem var(--mb-color-accent);
}

.drag-ghost {
  position: fixed;
  z-index: 1000;
  inset-block-start: 0;
  inset-inline-start: 0;
  pointer-events: none;
}

.ghost-card {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  max-inline-size: 22rem;
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-3, var(--mb-shadow-2));
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  transform: translate(0.75rem, -50%) rotate(1deg);
}

.ghost-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .ghost-card {
    transform: translate(0.75rem, -50%);
  }
}

:root[data-motion='reduced'] .ghost-card,
:root[data-motion='off'] .ghost-card {
  transform: translate(0.75rem, -50%);
}

/* A row with focus, such as an open menu, sits above the rows after it. */
.row:focus-within {
  z-index: 2;
}

/* The row menu shows on hover or focus for fine pointers, and always on touch. */
@media (hover: hover) and (pointer: fine) {
  .row:not(:hover, :focus-within) .row-menu {
    opacity: 0;
  }
}

.row.selected {
  background-color: var(--mb-color-selected);
}

/* The row open in the panel beside the list. */
.row.peeked {
  background-color: var(--mb-color-selected);
}

@media (forced-colors: active) {
  .row.peeked {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}

/* The whole row shows the focus ring while its title has focus. */
.row:has(.title:focus-visible) {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

.slot {
  display: inline-grid;
  flex: none;
  place-items: center;
  inline-size: var(--mb-control-sm);
  block-size: var(--mb-control-sm);
}

.slot :deep(svg) {
  inline-size: var(--mb-icon-size);
  block-size: var(--mb-icon-size);
}

/* The checkbox stays in the DOM and tab order; pointer users see it on hover or focus. */
.select {
  inline-size: 1rem;
  block-size: 1rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

@media (hover: hover) and (pointer: fine) {
  .item-list:not(.selecting) .row:not(:hover, :focus-within) .select {
    opacity: 0;
  }
}

/* On touch screens it takes no room until something is selected or it has focus: the row's menu
   has Select. */
@media (hover: none), (pointer: coarse) {
  .item-list:not(.selecting) .select-slot:not(:focus-within) {
    position: absolute;
    clip-path: inset(50%);
  }
}

/* No priority is the default: its slot stays, so titles line up, but shows nothing. */
.priority--none :deep(svg) {
  visibility: hidden;
}

.reference {
  flex: none;
  min-inline-size: var(--ref-width, 4.25rem);
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  white-space: nowrap;
}

.reference.pending {
  font-family: var(--mb-font-family);
}

.title {
  flex: 1 1 0;
  min-inline-size: 0;
  overflow: hidden;
  color: var(--mb-color-text);
  font-weight: 500;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title:focus-visible {
  outline: none;
}

@media (hover: hover) {
  .title:hover {
    text-decoration: underline;
  }
}

/* Comfortable rows may wrap a long title onto a second line. */
:root[data-density='comfortable'] .title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  white-space: normal;
}

@media (pointer: coarse) {
  :root:not([data-density='compact']) .title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    white-space: normal;
  }
}

.row.closed .title {
  color: var(--mb-color-text-muted);
}

/* Stretch the title link over the row, so a click anywhere opens it; controls sit above. */
.title::after {
  position: absolute;
  inset: 0;
  content: '';
}

.select-slot,
.trailing,
.slot {
  position: relative;
  z-index: 1;
}

.trailing {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-2);
}

.labels {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.labels :deep(.labels) {
  flex-wrap: nowrap;
}

/* Two labels show; the rest stay in the text for screen readers, summed up as "+n". */
.labels :deep(.label:nth-child(n + 3)) {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.more-labels {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.due,
.estimate {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  --mb-icon-size: 0.875rem;
}

.estimate {
  min-inline-size: 1.5rem;
  justify-content: center;
  padding-inline: var(--mb-space-1);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

/* Overdue shows as an icon and its words, not colour alone. */
.due.overdue {
  color: var(--mb-color-danger);
  font-weight: 600;
}

.group-icon.unassigned {
  display: inline-block;
  box-sizing: border-box;
}

.unassigned {
  inline-size: var(--mb-avatar-sm);
  block-size: var(--mb-avatar-sm);
  border: 1px dashed var(--mb-color-text-subtle);
  border-radius: 50%;
}

@container (max-width: 48rem) {
  .labels {
    display: none;
  }
}

/* Narrow lists (phones) use two-line rows: the title has the first line to itself, and the
   status, reference, notes and other details follow on the second, with the assignee last. */
@container (max-width: 30rem) {
  .row {
    flex-wrap: wrap;
    gap: var(--mb-space-1) var(--mb-space-1-5);
    min-block-size: 3.75rem;
    padding-block: var(--mb-space-2);
  }

  .title {
    flex: 1 0 100%;
    order: -1;
  }

  .trailing {
    flex: 1 1 0;
    gap: var(--mb-space-1-5);
    min-inline-size: 0;
  }

  /* The blocked note shows the icon and the blockers only, and shortens if it must, instead of
     pushing the assignee onto a third line. The full words stay for screen readers, and the
     short form has empty alternative text, so it isn't read twice. */
  .trailing :deep(.blocked) {
    min-inline-size: 0;
  }

  .trailing :deep(.blocked span) {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .trailing :deep(.blocked[data-short]::after) {
    min-inline-size: 0;
    overflow: hidden;
    content: attr(data-short) / '';
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Without columns to line up, the glyphs that aren't controls take only their own width. */
  .priority,
  .status,
  .assignee {
    inline-size: auto;
  }

  .priority--none :deep(svg) {
    display: none;
  }

  /* The menu ends the row, after the assignee, whether or not there is one. */
  .trailing .assignee {
    order: 1;
    margin-inline-start: auto;
  }

  .trailing .row-menu {
    order: 2;
  }

  .trailing:not(:has(.assignee)) .row-menu {
    margin-inline-start: auto;
  }
}
</style>
