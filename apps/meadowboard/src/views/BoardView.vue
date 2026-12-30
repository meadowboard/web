<script setup lang="ts">
import { useRejectedItems } from '../sync/rejected-items.ts';
import { useRemoteChanges } from '../sync/remote-changes.ts';
import { usePendingItems } from '../sync/pending-items.ts';
import PendingMark from './PendingMark.vue';
import {
  announce,
  MbButton,
  MbIcon,
  MbIconButton,
  MbMenuButton,
  MbTooltip,
  type MenuItem,
} from '@meadowboard/ui';
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  useTemplateRef,
  watch,
} from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import {
  compareRank,
  useEngine,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import BlockedNote from './BlockedNote.vue';
import LabelChips from './LabelChips.vue';
import { useOpenBlockers } from './blockers.ts';
import { useItemFilters } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import NewItemButton from './NewItemButton.vue';
import NotFoundView from './NotFoundView.vue';
import PeekPanel from './PeekPanel.vue';
import RenameItemDialog from './RenameItemDialog.vue';
import DueDateDialog from './DueDateDialog.vue';
import BulkBar from './BulkBar.vue';
import { useBulkBarKeys, useBulkEdit, type BulkField } from './bulk-edit.ts';
import { isMenuKey, isSelectAll, selectsFromMenu, useClickSelection } from './click-select.ts';
import { useItemActions } from './item-actions.ts';
import { peekWidthCss, usePeek } from './peek.ts';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';
import ProjectHeader from './ProjectHeader.vue';
import { laneKeys, laneName, laneOf, lanesOf, NO_LANE } from './lanes.ts';
import {
  asLane,
  BOARD_PROPERTIES,
  LANES,
  lanesFromQuery,
  listPropertiesFromQuery,
  isFieldProperty,
  showFromProperties,
  useGroupableFields,
  useProjectFields,
  type ListProperty,
} from './saved-views.ts';
import { formatDay } from './releases.ts';
import { estimateText } from './estimates.ts';
import { useRowDrag, type DropTarget } from './row-drag.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { formatStatusAge, statusAge, useMinuteClock } from './status-age.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { statusName } from './status-name.ts';
import CycleSummary from './CycleSummary.vue';
import EmptyState from './EmptyState.vue';
import ViewBar from './ViewBar.vue';
import FieldValue from '../fields/FieldValue.vue';
import { workspaceValue } from '../fields/item-fields.ts';

const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;
const viewBar = useTemplateRef('viewBar');
const engine = useEngine();
const remoteChanges = useRemoteChanges();
const rejected = useRejectedItems();
const pendingItems = usePendingItems();

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');

const { ofItem } = useItemLabels();
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const archived = computed(() => Boolean(project.value?.archived_at));
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const { matches, filtering, actorById, assigneeGroups, setQuery } = useItemFilters(project);
const projectItems = computed(() =>
  allItems.value.filter((item) => item.project_id === project.value?.id && !item.archived_at),
);
const route = useRoute();
/**
 * Swimlanes split the board into rows, by assignee, priority or a custom field (a view's
 * `sub_group_by`). Lanes by a field the project's items don't have are left out.
 */
const groupableFields = useGroupableFields(project);
const lanesBy = computed(() => {
  const lane = lanesFromQuery(route.query);
  return lane?.startsWith('field:') && !groupableFields.value.has(lane) ? undefined : lane;
});
const laneField = computed(() =>
  lanesBy.value ? groupableFields.value.get(lanesBy.value) : undefined,
);

function columnsOf(items: Item[]) {
  return statuses.value.map((status) => ({
    status,
    name: statusName(i18n, status),
    items: items.filter((item) => item.status_id === status.id).toSorted(compareRank),
  }));
}

/**
 * How many items each status holds, by status id: every item of the project that is not
 * archived, shown or not, as its item limit counts them (specs/data-model.md, Rules).
 */
const statusLoad = computed(() => {
  const load = new Map<string, number>();
  for (const item of projectItems.value)
    load.set(item.status_id, (load.get(item.status_id) ?? 0) + 1);
  return load;
});
const overLimit = (status: Status) =>
  status.wip_limit != null && (statusLoad.value.get(status.id) ?? 0) > status.wip_limit;
/** A column's count, with its status's item limit when it has one. */
function columnCount(status: Status, count: number) {
  if (status.wip_limit == null) return t('board.column.count', { count });
  return t(overLimit(status) ? 'board.column.countOverLimit' : 'board.column.countLimit', {
    count,
    limit: status.wip_limit,
  });
}
/** What to announce after moving `item` into `status`: a warning when that passes its limit. */
function movedMessage(item: Item, status: Status | undefined) {
  const name = status ? statusName(i18n, status) : '';
  return status && overLimit(status)
    ? t('board.movedOverLimit', { title: item.title, status: name, limit: status.wip_limit })
    : t('board.moved', { title: item.title, status: name });
}

// Cards hidden by a filter are left out, so moving up or down is relative to what is shown.
const shown = computed(() => projectItems.value.filter((item) => matches(item)));
const columns = computed(() => columnsOf(shown.value));
const shownCount = computed(() => shown.value.length);

const collator = computed(() => new Intl.Collator(i18n.locale.value, { sensitivity: 'base' }));
/** The swimlanes that hold a shown card, each with its own status columns. */
const lanes = computed(() => {
  const by = lanesBy.value;
  if (!by) return [];
  const field = laneField.value;
  const name = (key: string) => laneName(t, by, key, actorById.value, field);
  return laneKeys(shown.value, by, name, collator.value, field).map((key) => {
    // A card with several options of a multiple choice field shows in the lane of each.
    const items = shown.value.filter((item) => lanesOf(item, by).includes(key));
    return { key, name: name(key), count: items.length, columns: columnsOf(items) };
  });
});

/** What the board shows: one row per swimlane, or a single row of columns without them. */
const groups = computed(() =>
  lanesBy.value
    ? lanes.value.map((lane) => ({ ...lane, id: lane.key || 'none' }))
    : [{ id: 'all', key: NO_LANE, name: '', count: shownCount.value, columns: columns.value }],
);

// What each card shows lives in the URL (`show`) and in saved views, like the list's rows.
const cardProperties = computed(() => listPropertiesFromQuery(route.query, 'board'));
const shows = (property: ListProperty) => cardProperties.value.includes(property);
const projectFields = useProjectFields(project);
/** The custom fields cards show, in the order they were chosen. */
const shownFields = computed(() =>
  cardProperties.value.flatMap((property) => {
    const field = isFieldProperty(property) ? projectFields.value.get(property) : undefined;
    return field ? [field] : [];
  }),
);
const PROPERTY_LABELS: Record<ListProperty, string> = {
  priority: 'items.column.priority',
  key: 'items.column.id',
  status: 'item.field.status',
  labels: 'items.column.labels',
  due_on: 'item.field.due',
  estimate: 'item.field.estimate',
  status_changed_at: 'items.column.statusAge',
  assignee: 'items.column.assignee',
};
const todayOnDevice = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const closedIds = computed(
  () =>
    new Set(
      statuses.value
        .filter((s) => s.category === 'done' || s.category === 'cancelled')
        .map((s) => s.id),
    ),
);
const overdue = (item: Item) =>
  Boolean(item.due_on && item.due_on < todayOnDevice() && !closedIds.value.has(item.status_id));
/** What a screen reader hears for the due date: overdue, and whether the item repeats. */
const dueKey = (item: Item) =>
  `items.row.${overdue(item) ? 'overdue' : 'due'}${item.recurrence ? 'Repeats' : ''}`;
const numberFormat = computed(() => new Intl.NumberFormat(formattingLocale(i18n.locale.value)));
/** For how long each card has been in its column, when cards show it. */
const now = useMinuteClock();
/** The project's estimate scale, so sizes read as S or M rather than 2 or 3. */
const scale = computed(() => project.value?.estimate_scale);

/** The Display menu: swimlanes, none by default, then what cards show. */
const displayItems = computed<MenuItem[]>(() => {
  const group = t('board.lanes.label');
  return [
    {
      id: 'lanes:none',
      label: t('board.lanes.none'),
      group,
      type: 'radio',
      checked: !lanesBy.value,
    },
    ...LANES.map((lane) => ({
      id: `lanes:${lane}`,
      label: t(`board.lanes.${lane}`),
      group,
      type: 'radio' as const,
      checked: lanesBy.value === lane,
    })),
    ...[...groupableFields.value].map(([lane, field]) => ({
      id: `lanes:${lane}`,
      label: t('board.lanes.field', { field: field.name }),
      group,
      type: 'radio' as const,
      checked: lanesBy.value === lane,
    })),
    ...BOARD_PROPERTIES.map((property) => {
      const on = shows(property);
      return {
        id: `show:${property}`,
        label: t(PROPERTY_LABELS[property]),
        group: t('items.show.label'),
        type: 'checkbox' as const,
        checked: on,
        // The last property shown can't be hidden.
        disabled: on && cardProperties.value.length === 1,
      };
    }),
    ...[...projectFields.value].map(([property, field]) => {
      const on = cardProperties.value.includes(property);
      return {
        id: `show:${property}`,
        label: field.name,
        group: t('items.show.label'),
        type: 'checkbox' as const,
        checked: on,
        disabled: on && cardProperties.value.length === 1,
      };
    }),
  ];
});
function onDisplay(choice: string) {
  if (choice.startsWith('show:')) {
    const property = choice.slice('show:'.length);
    const field = isFieldProperty(property) ? projectFields.value.get(property) : undefined;
    if (!field && !(BOARD_PROPERTIES as readonly string[]).includes(property)) return;
    const on = (cardProperties.value as readonly string[]).includes(property);
    if (on && cardProperties.value.length === 1) return;
    const next = on
      ? cardProperties.value.filter((p) => p !== property)
      : [...cardProperties.value, property];
    void setQuery('show', showFromProperties(next, 'board'));
    const name = field?.name ?? t(PROPERTY_LABELS[property as ListProperty]);
    announce(t(on ? 'board.show.hidden' : 'board.show.shown', { property: name }));
    return;
  }
  const lane = choice.replace(/^lanes:/, '');
  void setQuery('lanes', asLane(lane) ?? '');
}

// Tell screen reader users how many cards match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
/** Set by the Clear filters button, so the next count announcement says so. */
let cleared = false;
watch([shownCount, filtering], ([count, active], [oldCount, wasActive]) => {
  if (count === oldCount && active === wasActive) return;
  // Without a filter the count only changes through sync, which is not news.
  if (!active && !wasActive) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    announce(t(cleared ? 'items.filter.cleared' : 'items.filter.result', { count }));
    cleared = false;
  }, 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));

function onCleared() {
  cleared = true;
}

usePageTitle(() =>
  project.value ? t('board.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const board = ref<HTMLElement>();

// On a phone (below 40rem) a board shows one column at a time and scrolls sideways, with a row
// of column names above it that follows the scroll and brings a column into view.
const phoneQuery = globalThis.matchMedia?.('(width < 40rem)');
const phone = ref(phoneQuery?.matches ?? false);
const onPhoneChange = (event: MediaQueryListEvent) => (phone.value = event.matches);
onMounted(() => phoneQuery?.addEventListener?.('change', onPhoneChange));
onBeforeUnmount(() => phoneQuery?.removeEventListener?.('change', onPhoneChange));

const columnId = (groupId: string, statusId: string) => `column-${groupId}-${statusId}`;
/** The column on screen in each group (swimlane), by status id. */
const currentColumn = reactive(new Map<string, string>());
let columnObserver: IntersectionObserver | undefined;
function observeColumns() {
  columnObserver?.disconnect();
  columnObserver = undefined;
  if (!phone.value || !board.value || typeof IntersectionObserver === 'undefined') return;
  columnObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio < 0.6) continue;
        const { group, status } = (entry.target as HTMLElement).dataset;
        if (!group || !status || currentColumn.get(group) === status) continue;
        currentColumn.set(group, status);
        document
          .querySelector(`.column-pager a[href="#${columnId(group, status)}"]`)
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    },
    { threshold: [0.6] },
  );
  for (const section of board.value.querySelectorAll<HTMLElement>('.column')) {
    columnObserver.observe(section);
  }
}
watch([phone, groups, board], () => nextTick(observeColumns), { immediate: true });
onBeforeUnmount(() => columnObserver?.disconnect());

const isCurrent = (groupId: string, statusId: string, index: number) =>
  (currentColumn.get(groupId) ?? (index === 0 ? statusId : undefined)) === statusId;

/** Motion is welcome: the system asks for none less, and no Motion preference overrides it. */
const glide = () =>
  !document.documentElement.dataset.motion &&
  (globalThis.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ?? false);

/**
 * Collapsed columns, by status id, stay narrow and show only their glyph and count, so the
 * columns that matter get the room. They are remembered on this device for each project.
 * Phones show one column at a time, so nothing collapses there.
 */
const COLLAPSED_KEY = 'meadowboard.board.collapsed';
const collapsed = ref(new Set<string>());
watch(
  () => project.value?.id,
  (id) => {
    collapsed.value = new Set(readCollapsed(id));
  },
  { immediate: true },
);
function readCollapsed(projectId: string | undefined): string[] {
  if (!projectId) return [];
  try {
    const value: unknown = JSON.parse(
      globalThis.localStorage?.getItem(`${COLLAPSED_KEY}.${projectId}`) ?? '[]',
    );
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
const isCollapsed = (statusId: string) => !phone.value && collapsed.value.has(statusId);
/** Each column's track: narrow when collapsed. */
const columnTracks = computed(() =>
  statuses.value
    .map((status) => (isCollapsed(status.id) ? '2.5rem' : 'minmax(13rem, 1fr)'))
    .join(' '),
);
function setCollapsed(groupId: string, status: Status, on: boolean) {
  const next = new Set(collapsed.value);
  if (on) next.add(status.id);
  else next.delete(status.id);
  collapsed.value = next;
  const projectId = project.value?.id;
  try {
    if (projectId && next.size > 0) {
      globalThis.localStorage?.setItem(`${COLLAPSED_KEY}.${projectId}`, JSON.stringify([...next]));
    } else if (projectId) globalThis.localStorage?.removeItem(`${COLLAPSED_KEY}.${projectId}`);
  } catch {
    // Without storage the column still collapses, for this visit.
  }
  const name = statusName(i18n, status);
  announce(t(on ? 'board.column.collapsed' : 'board.column.expanded', { status: name }));
  // After the key that chose this has finished, so Enter from the menu doesn't press the
  // expand button that takes the focus.
  setTimeout(() => {
    const id = columnId(groupId, status.id);
    const target = on
      ? document.querySelector<HTMLElement>(`[data-expands="${CSS.escape(id)}"]`)
      : document.getElementById(id);
    target?.focus();
  }, 0);
}

/** What a column's "More" menu offers. */
function columnActions(items: Item[]): MenuItem[] {
  const actions: MenuItem[] = [];
  if (!archived.value && items.length > 0) {
    actions.push({ id: 'select', label: t('board.column.selectAll'), icon: 'check' });
  }
  if (!phone.value) {
    actions.push({ id: 'collapse', label: t('board.column.collapse'), icon: 'chevron-down' });
  }
  return actions;
}
function onColumnAction(groupId: string, status: Status, items: Item[], action: string) {
  if (action === 'collapse') setCollapsed(groupId, status, true);
  else if (action === 'select') {
    const next = new Set(selected.value);
    for (const item of items) next.add(item.id);
    selected.value = next;
  }
}

const newItem = useTemplateRef('newItem');

/** Brings a column into view and moves focus to its heading. */
function showColumn(groupId: string, statusId: string) {
  const heading = document.getElementById(columnId(groupId, statusId));
  if (!heading) return;
  // Only this scroll glides, when motion is welcome. Scrolls that follow the focus are
  // instant, so a focused card is never left under the sidebar while the board catches up.
  heading.closest('.column')?.scrollIntoView({
    block: 'nearest',
    inline: 'start',
    behavior: glide() ? 'smooth' : 'auto',
  });
  heading.focus({ preventScroll: true });
  currentColumn.set(groupId, statusId);
}

const UP = 'order:up';
const DOWN = 'order:down';
const TOP = 'order:top';
const BOTTOM = 'order:bottom';
type Order = typeof UP | typeof DOWN | typeof TOP | typeof BOTTOM;
const ORDERS: readonly string[] = [UP, DOWN, TOP, BOTTOM];

/** The item's column, in board order, within its swimlane when the board has them. */
function columnOf(item: Item): Item[] {
  const by = lanesBy.value;
  const source = by
    ? (lanes.value.find((lane) => lane.key === laneOf(item, by))?.columns ?? [])
    : columns.value;
  return source.find((c) => c.status.id === item.status_id)?.items ?? [];
}

/** The menu's Select, on touch screens. */
const SELECT = 'select';
function moveTargets(item: Item) {
  const column = columnOf(item);
  const index = column.findIndex((i) => i.id === item.id);
  return [
    ...(index > 0 ? [{ id: UP, label: t('board.move.up') }] : []),
    ...(index >= 0 && index < column.length - 1 ? [{ id: DOWN, label: t('board.move.down') }] : []),
    ...statuses.value
      .filter((s) => s.id !== item.status_id)
      .map((s) => ({ id: s.id, label: t('board.move.to', { status: statusName(i18n, s) }) })),
    ...(selectsFromMenu() && !selected.value.has(item.id)
      ? [{ id: SELECT, label: t('items.row.select'), icon: 'check' as const }]
      : []),
  ];
}

/**
 * Moves a card one place up or down in its column, or to its top or bottom, using moveItem's
 * after_item_id. A card already at that end stays put.
 */
async function reorder(item: Item, order: Order, focus = focusMoveButton) {
  const column = columnOf(item);
  const index = column.findIndex((i) => i.id === item.id);
  if (index < 0) return;
  const first = index === 0;
  const last = index === column.length - 1;
  // Up: after the card two places above (or first). Down: after the next card.
  let anchor: string | null | undefined;
  if (order === UP) anchor = first ? undefined : (column[index - 2]?.id ?? null);
  else if (order === TOP) anchor = first ? undefined : null;
  else if (order === DOWN) anchor = last ? undefined : column[index + 1]?.id;
  else anchor = last ? undefined : column.at(-1)?.id;
  if (anchor === undefined) return;
  await engine.mutate('moveItem', { item_id: item.id, after_item_id: anchor });
  await nextTick();
  const position = columnOf(item).findIndex((i) => i.id === item.id) + 1;
  announce(t('board.reordered', { title: item.title, position, count: column.length }));
  focus(item);
}

const cardSelector = (item: Item) => `[data-item-id="${CSS.escape(item.id)}"]`;
function focusMoveButton(item: Item) {
  board.value?.querySelector<HTMLElement>(`${cardSelector(item)} [aria-haspopup="menu"]`)?.focus();
}
function focusTitle(item: Item) {
  board.value?.querySelector<HTMLElement>(`${cardSelector(item)} .card-title a`)?.focus();
}

async function move(item: Item, statusId: string, focus = focusMoveButton) {
  if (statusId === SELECT) return toggle(item, true);
  if (ORDERS.includes(statusId)) {
    await reorder(item, statusId as Order, focus);
    return;
  }
  const status = statuses.value.find((s) => s.id === statusId);
  if (!status) return;
  const confirmed = engine.getConfirmed('item', item.id);
  await engine.mutate(
    'setStatus',
    { item_id: item.id, status_id: statusId },
    typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
  );
  // The card is now in another column; keep focus on the same control there.
  await nextTick();
  announce(movedMessage(item, status));
  focus(item);
}

/**
 * Alt with the arrow keys moves the focused card: up or down one place (with Shift to the top
 * or bottom of its column), or to the column before or after it, in reading direction. The card
 * stays in its swimlane, and focus stays on the control that had it.
 */
/**
 * A right-click on a card opens the card's own menu instead of the browser's; with Shift the
 * browser's menu stays available. A long press that starts a drag keeps its own handling.
 */
function onContextmenu(event: MouseEvent) {
  if (event.shiftKey || event.defaultPrevented) return;
  const card = (event.target as Element).closest<HTMLElement>('li.card');
  const menu = card && cardMenus.get(card.dataset.itemId ?? '');
  if (!menu) return;
  event.preventDefault();
  menu.show('first');
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  // Shift+F10 (or the context menu key) on a card opens its menu, as a right-click does.
  const menuCard = target.closest<HTMLElement>('li.card');
  if (menuCard && isMenuKey(event)) {
    const menu = cardMenus.get(menuCard.dataset.itemId ?? '');
    if (!menu) return;
    event.preventDefault();
    menu.show('first');
    return;
  }
  // Ctrl+A (⌘A) on a card selects every card shown.
  if (!archived.value && target.closest('li.card') && isSelectAll(event)) {
    event.preventDefault();
    toggleAll(true);
    return;
  }
  if (target.matches('li.card .card-title a') && project.value) {
    const id = target.closest<HTMLElement>('li.card')?.dataset.itemId;
    const item = shown.value.find((i) => i.id === id);
    if (item && actions.copyKey(event, item, project.value.key)) return;
  }
  if (!event.altKey) {
    moveFocus(event);
    return;
  }
  if (event.ctrlKey || event.metaKey || archived.value) return;
  const card = target.closest<HTMLElement>('li.card');
  const item = card && shown.value.find((i) => i.id === card.dataset.itemId);
  if (!card || !item) return;
  const focus = target.matches('.card-title a') ? focusTitle : focusMoveButton;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    const up = event.key === 'ArrowUp';
    const order = event.shiftKey ? (up ? TOP : BOTTOM) : up ? UP : DOWN;
    void reorder(item, order, focus);
  } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.shiftKey) {
    event.preventDefault();
    const rtl = getComputedStyle(card).direction === 'rtl';
    const step = (event.key === 'ArrowRight') === rtl ? -1 : 1;
    const index = statuses.value.findIndex((s) => s.id === item.status_id);
    const next = statuses.value[index + step];
    if (index >= 0 && next) void move(item, next.id, focus);
  }
}

const titlesIn = (column: Element) => [
  ...column.querySelectorAll<HTMLAnchorElement>('li.card .card-title a'),
];

/**
 * The cursor on a board: J and K or the arrow keys move focus to the next or previous card in
 * the column, Home and End to its first or last card, and Left and Right to the card at the
 * same place (or the nearest) in the next column with cards, in reading direction.
 */
const isExtend = (event: KeyboardEvent) =>
  event.shiftKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  (event.key === 'ArrowUp' || event.key === 'ArrowDown');

/**
 * Shift+Up and Shift+Down extend the selection, as in the list: focus moves to the card above
 * or below in the column, and the card left and the card reached are both selected.
 */
function extendSelection(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  const column = target.closest('section.column');
  if (archived.value || !column || !target.matches('li.card .card-title a')) return;
  const titles = titlesIn(column);
  const next =
    titles[titles.indexOf(target as HTMLAnchorElement) + (event.key === 'ArrowUp' ? -1 : 1)];
  event.preventDefault();
  if (!next) return;
  next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  next.focus();
  const ids = [target, next].map((title) => title.closest<HTMLElement>('li.card')?.dataset.itemId);
  const added = new Set(selected.value);
  for (const id of ids) if (id) added.add(id);
  selected.value = added;
  if (ids[1]) clicks.setAnchor(ids[1]);
}

function moveFocus(event: KeyboardEvent) {
  if (isExtend(event)) {
    extendSelection(event);
    return;
  }
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target as HTMLElement;
  const onTitle = target.matches('li.card .card-title a');
  const column = target.closest('section.column');
  if (!onTitle || !column) return;
  const id = target.closest<HTMLElement>('li.card')?.dataset.itemId;
  // Space shows the card in the panel beside the board; Escape closes the panel.
  if (event.key === ' ' && id) {
    event.preventDefault();
    peek.show(id);
    return;
  }
  if (event.key === 'Escape' && peek.peekId.value) {
    if (document.querySelector('[popover]:popover-open, [role="menu"]')) return;
    event.preventDefault();
    void peek.close();
    return;
  }
  if (event.key === 'Escape' && selected.value.size > 0) {
    if (document.querySelector('[popover]:popover-open, [role="menu"]')) return;
    event.preventDefault();
    void clearSelection();
    return;
  }
  const item = id ? shown.value.find((i) => i.id === id) : undefined;
  if (item) lastCardId = item.id;
  if (item && !archived.value && singleKeyShortcuts.value && !event.altKey) {
    // X selects the card or clears it, as its checkbox does.
    if (event.key === 'x') {
      event.preventDefault();
      toggle(item, !selected.value.has(item.id));
      return;
    }
    const field = bulkFieldOf(event);
    if (field && bulk.shows(field)) {
      event.preventDefault();
      void openBulkPicker(field, item);
      return;
    }
    if (selected.value.size > 0 && (event.key === 'i' || event.key === 'Backspace')) {
      event.preventDefault();
      const me = actions.canAssignToMe.value ? account?.account.actorId : undefined;
      if (event.key === 'Backspace') void archiveSelected();
      else if (me) void bulk.apply.assignee(me);
      return;
    }
    if (event.key === 'e') {
      event.preventDefault();
      renaming.value = item;
      return;
    }
    // S opens the card's Move menu on its first status, so a status is one Enter away.
    if (event.key === 's') {
      const status = statuses.value.find((s) => s.id !== item.status_id);
      const menu = cardMenus.get(item.id);
      if (!status || !menu) return;
      event.preventDefault();
      menu.show({ id: status.id });
      return;
    }
    if (event.key === 'd') {
      event.preventDefault();
      dueFor.value = item;
      return;
    }
    if (event.key === 'i' && actions.canAssignToMe.value) {
      event.preventDefault();
      void actions.assignToMe(item);
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      void archiveCard(item, column, target);
      return;
    }
  }
  const titles = titlesIn(column);
  const index = titles.indexOf(target as HTMLAnchorElement);
  const letters = singleKeyShortcuts.value;
  let next: HTMLElement | undefined;
  if ((letters && event.key === 'j') || event.key === 'ArrowDown') next = titles[index + 1];
  else if ((letters && event.key === 'k') || event.key === 'ArrowUp') next = titles[index - 1];
  else if (event.key === 'Home') next = titles[0];
  else if (event.key === 'End') next = titles.at(-1);
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const rtl = getComputedStyle(column).direction === 'rtl';
    const forward = (event.key === 'ArrowRight') !== rtl;
    const columns = [...(column.parentElement?.querySelectorAll('section.column') ?? [])];
    const others = forward
      ? columns.slice(columns.indexOf(column) + 1)
      : columns.slice(0, columns.indexOf(column)).reverse();
    const cards = others.map(titlesIn).find((list) => list.length > 0);
    next = cards?.[Math.min(index, cards.length - 1)];
  } else return;
  event.preventDefault();
  if (!next) return;
  next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  next.focus();
}

const referenceOf = (item: Item) =>
  item.number != null && project.value ? `${project.value.key}-${item.number}` : item.title;

const actions = useItemActions();
const account = useAccount();

/**
 * Cards can be selected (X, or a card's checkbox) and changed together from the bulk bar, as
 * rows in the list are. A, P, L, Shift+C and Shift+M (and S once something is selected) open
 * its pickers for the selection, or for the focused card alone.
 */
const selected = ref(new Set<string>());
const selectedItems = computed(() => shown.value.filter((item) => selected.value.has(item.id)));
const showBulk = computed(() => !archived.value && selectedItems.value.length > 0);
const allSelected = computed(
  () => shown.value.length > 0 && selectedItems.value.length === shown.value.length,
);
const someSelected = computed(() => selectedItems.value.length > 0 && !allSelected.value);
const bulkBar = useTemplateRef('bulkBar');
/** The card to come back to when the selection clears: the one focused last. */
let lastCardId: string | undefined;
const clicks = useClickSelection({ selected, row: 'li.card', enabled: () => !archived.value });

function toggle(item: Item, checked: boolean) {
  clicks.setAnchor(item.id);
  const next = new Set(selected.value);
  if (checked) next.add(item.id);
  else next.delete(item.id);
  selected.value = next;
}
function toggleAll(checked: boolean) {
  selected.value = checked ? new Set(shown.value.map((item) => item.id)) : new Set();
}
async function clearSelection() {
  const back = lastCardId ?? selectedItems.value[0]?.id;
  selected.value = new Set();
  await nextTick();
  (back ? cardTitle(back) : undefined)?.focus();
}
// The bar announces itself when it appears; later changes say the new count.
watch(
  () => selectedItems.value.length,
  (count, before) => {
    if (count > 0 && before === 0) announce(t('items.bulk.shown', { count }));
    else if (count > 0 && count !== before) announce(t('items.bulk.selected', { count }));
  },
);
const bulk = useBulkEdit({
  project,
  statuses,
  selected: selectedItems,
  assigneeGroups,
  actorById,
  done: clearSelection,
});

function bulkFieldOf(event: KeyboardEvent): BulkField | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (event.shiftKey) return ({ C: 'cycle', M: 'move' } as const)[event.key as 'C' | 'M'];
  const field = ({ a: 'assignee', p: 'priority', l: 'labels' } as const)[
    event.key as 'a' | 'p' | 'l'
  ];
  // With nothing selected, S opens the card's own Move menu instead.
  return field ?? (event.key === 's' && selected.value.size > 0 ? 'status' : undefined);
}
/** Opens a bulk picker for the selection, or selects the focused card first. */
async function openBulkPicker(field: BulkField, item: Item) {
  if (selectedItems.value.length === 0) {
    selected.value = new Set([item.id]);
    await nextTick();
  }
  bulkBar.value?.show(field);
}
useBulkBarKeys({
  shown: () => showBulk.value,
  bar: () => bulkBar.value,
  itemOf: (target) => target.closest<HTMLElement>('li.card')?.dataset.itemId,
  back: (itemId) => {
    const back = itemId ?? selectedItems.value[0]?.id;
    if (back) cardTitle(back)?.focus();
  },
  clear: () => void clearSelection(),
});
/** Archives the selection from the bar or with Backspace, with Undo. */
async function archiveSelected() {
  lastCardId = undefined;
  await bulk.archive();
}

/** Each card's Move menu, so S can open it. */
const cardMenus = new Map<string, InstanceType<typeof MbMenuButton>>();
function setCardMenu(itemId: string, menu: unknown) {
  if (menu) cardMenus.set(itemId, menu as InstanceType<typeof MbMenuButton>);
  else cardMenus.delete(itemId);
}
const renaming = actions.rename.item;
const renameOpen = actions.rename.open;
const dueFor = actions.due.item;
const dueOpen = actions.due.open;

/**
 * Backspace archives the focused card's item and offers Undo. Focus moves to the next card in
 * the column, or the one before it.
 */
async function archiveCard(item: Item, column: Element, title: HTMLElement) {
  const titles = titlesIn(column);
  const at = titles.indexOf(title as HTMLAnchorElement);
  const nextId = (titles[at + 1] ?? titles[at - 1])?.closest<HTMLElement>('li.card')?.dataset
    .itemId;
  await actions.archive(item);
  await nextTick();
  if (nextId) cardTitle(nextId)?.focus();
}

// A card can open in the panel beside the board (Space on its title), as rows do in a list.
const cardTitle = (id: string) =>
  board.value?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"] .card-title a`) ??
  null;
const peek = usePeek(() => shown.value, cardTitle);
/** The ids of the cards in board order, column by column, for the panel's pager. */
const boardOrder = ref<string[]>([]);
watch(
  [groups, peek.peekId],
  () => {
    if (!peek.peekId.value) return;
    const cards = [...(board.value?.querySelectorAll<HTMLElement>('li.card[data-item-id]') ?? [])];
    boardOrder.value = [...new Set(cards.map((card) => card.dataset.itemId!))];
  },
  { flush: 'post', immediate: true },
);
/** While the panel is open, it follows focus from card to card. */
function onFocusin(event: FocusEvent) {
  const target = event.target as HTMLElement;
  if (!target.matches('li.card .card-title a')) return;
  const id = target.closest<HTMLElement>('li.card')?.dataset.itemId;
  if (id) peek.follow(id);
}
async function onPeekGo(id: string) {
  peek.show(id);
  await nextTick();
  cardTitle(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** J or K with nothing focused puts focus on the first card, so the cursor is one key away. */
function onDocumentKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if ((event.key !== 'j' && event.key !== 'k') || !singleKeyShortcuts.value) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) return;
  const first = board.value?.querySelector<HTMLElement>('li.card .card-title a');
  if (!first) return;
  event.preventDefault();
  first.focus();
}
onMounted(() => document.addEventListener('keydown', onDocumentKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onDocumentKeydown));

const blockersOf = useOpenBlockers();

/** A column's drop key: its lane and its status. */
const SEPARATOR = '\u0000';
const dropKey = (groupId: string, statusId: string) => `${groupId}${SEPARATOR}${statusId}`;

/** A pointer drop: the card goes before `beforeId` in the column, or to its end. */
async function onDrop(id: string, drop: DropTarget, from: string) {
  const item = shown.value.find((i) => i.id === id);
  const [lane, statusId] = drop.groupKey.split(SEPARATOR);
  const [fromLane] = from.split(SEPARATOR);
  // A card stays in its lane: changing the lane's field is not what a drag along it means.
  if (!item || !statusId || lane !== fromLane) return;
  const column = columnOf({ ...item, status_id: statusId }).filter((i) => i.id !== id);
  const index = drop.beforeId ? column.findIndex((i) => i.id === drop.beforeId) : column.length;
  const after = column[index - 1]?.id ?? null;
  if (statusId === item.status_id) {
    const current = columnOf(item);
    if ((current[current.findIndex((i) => i.id === id) - 1]?.id ?? null) === after) return;
  } else {
    const confirmed = engine.getConfirmed('item', item.id);
    await engine.mutate(
      'setStatus',
      { item_id: item.id, status_id: statusId },
      typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
    );
  }
  await engine.mutate('moveItem', { item_id: item.id, after_item_id: after });
  const status = statuses.value.find((s) => s.id === statusId);
  await nextTick();
  const position = columnOf({ ...item, status_id: statusId }).findIndex((i) => i.id === id) + 1;
  announce(
    statusId === item.status_id
      ? t('board.reordered', { title: item.title, position, count: column.length + 1 })
      : movedMessage(item, status),
  );
}

const drag = useRowDrag({
  root: board,
  enabled: () => !archived.value,
  blockedMessage: () => undefined,
  onDrop: (id, drop, from) => void onDrop(id, drop, from),
  rows: 'li.card',
  across: () =>
    (lanesBy.value ? board.value : board.value?.querySelector<HTMLElement>('.board')) ?? undefined,
});
const draggedItem = computed(() =>
  drag.dragging.value ? shown.value.find((i) => i.id === drag.dragging.value!.id) : undefined,
);
/** While a card is dragged, only the columns of the lane it came from take the drop. */
const dropsInto = (groupId: string) => {
  const from = drag.dragging.value?.from;
  return from === undefined || from.split(SEPARATOR)[0] === groupId;
};
const dropBefore = (groupId: string, statusId: string, itemId: string) =>
  drag.target.value?.groupKey === dropKey(groupId, statusId) &&
  drag.target.value.beforeId === itemId;
const dropAtEnd = (groupId: string, statusId: string) =>
  drag.target.value?.groupKey === dropKey(groupId, statusId) && drag.target.value.beforeId === null;
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project">
      <template #tools>
        <ViewBar
          v-if="columns.length > 0 && projectItems.length > 0"
          ref="viewBar"
          :project="project"
          :statuses="statuses"
          :display="displayItems"
          @cleared="onCleared"
          @display="onDisplay"
        />
      </template>
    </ProjectHeader>
    <CycleSummary :project="project" />
    <p v-if="columns.length === 0" class="empty">{{ t('board.empty') }}</p>
    <div
      v-if="columns.length > 0"
      ref="board"
      :class="{ lanes: lanesBy, selecting: selected.size > 0 }"
      :style="{ '--columns': columns.length }"
      @keydown="onKeydown"
      @focusin="onFocusin"
      @contextmenu="onContextmenu"
      data-click-select
    >
      <component
        :is="lanesBy ? 'section' : 'div'"
        v-for="group in groups"
        :key="group.id"
        :class="{ lane: lanesBy }"
        :aria-labelledby="lanesBy ? `lane-${group.id}` : undefined"
      >
        <h2 v-if="lanesBy" :id="`lane-${group.id}`" class="lane-heading">
          {{ group.name }}
          <span class="count">{{ t('board.column.count', { count: group.count }) }}</span>
        </h2>
        <nav
          v-if="phone && group.columns.length > 1"
          class="column-pager"
          :aria-label="t('board.columns')"
        >
          <ul>
            <li v-for="(column, index) in group.columns" :key="column.status.id">
              <a
                :href="`#${columnId(group.id, column.status.id)}`"
                :aria-current="isCurrent(group.id, column.status.id, index) ? 'true' : undefined"
                @click.prevent="showColumn(group.id, column.status.id)"
                >{{ column.name }}
                <span class="pager-count">{{ numberFormat.format(column.items.length) }}</span></a
              >
            </li>
          </ul>
        </nav>
        <div class="board" :style="phone ? undefined : { gridTemplateColumns: columnTracks }">
          <section
            v-for="column in group.columns"
            :key="`${group.id}-${column.status.id}`"
            class="column"
            :data-group="group.id"
            :data-status="column.status.id"
            :aria-labelledby="columnId(group.id, column.status.id)"
            :data-group-key="
              !archived && dropsInto(group.id) ? dropKey(group.id, column.status.id) : undefined
            "
            :class="{
              target: drag.target.value && dropAtEnd(group.id, column.status.id),
              collapsed: isCollapsed(column.status.id),
            }"
            @pointerdown="drag.onPointerdown"
            @dragstart.prevent
          >
            <div class="column-head">
              <component
                :is="lanesBy ? 'h3' : 'h2'"
                :id="columnId(group.id, column.status.id)"
                class="column-heading"
                :class="{ 'mb-visually-hidden': isCollapsed(column.status.id) }"
                tabindex="-1"
              >
                <StatusGlyph :category="column.status.category" />{{ column.name }}
                <span class="count" :class="{ over: overLimit(column.status) }">{{
                  columnCount(column.status, column.items.length)
                }}</span>
              </component>
              <div v-if="!isCollapsed(column.status.id)" class="column-actions">
                <MbIconButton
                  v-if="!archived"
                  icon="plus"
                  size="sm"
                  :label="t('board.column.add', { status: column.name })"
                  @click="newItem?.startWith('', column.status.id)"
                />
                <MbMenuButton
                  v-if="columnActions(column.items).length > 0"
                  class="column-menu"
                  variant="quiet"
                  align="end"
                  :items="columnActions(column.items)"
                  @select="onColumnAction(group.id, column.status, column.items, $event)"
                >
                  <MbIcon name="more" />
                  <span class="mb-visually-hidden">{{
                    t('board.column.more', { status: column.name })
                  }}</span>
                </MbMenuButton>
              </div>
            </div>
            <MbTooltip
              v-if="isCollapsed(column.status.id)"
              :text="t('board.column.expand', { status: column.name, count: column.items.length })"
              mode="label"
            >
              <button
                type="button"
                class="expand"
                :data-expands="columnId(group.id, column.status.id)"
                :aria-label="
                  t('board.column.expand', { status: column.name, count: column.items.length })
                "
                @click="setCollapsed(group.id, column.status, false)"
              >
                <StatusGlyph :category="column.status.category" />
                <span class="expand-count" aria-hidden="true">{{
                  numberFormat.format(column.items.length)
                }}</span>
              </button>
            </MbTooltip>
            <ul v-if="column.items.length > 0 && !isCollapsed(column.status.id)" class="cards">
              <li
                v-for="item in column.items"
                :key="item.id"
                class="card"
                :class="{
                  lifted: drag.dragging.value?.id === item.id,
                  'drop-before': dropBefore(group.id, column.status.id, item.id),
                  selected: selected.has(item.id),
                }"
                :data-item-id="item.id"
                :data-remote-change="remoteChanges.get(item.id)"
                :data-rejected="rejected.has(item.id) ? '' : undefined"
                :aria-current="peek.peekId.value === item.id ? 'true' : undefined"
              >
                <!-- The title comes first, so heading navigation lands on each card; line 1
                     (reference, priority, assignee) is drawn above it. -->
                <component :is="lanesBy ? 'h4' : 'h3'" class="card-title">
                  <RouterLink
                    :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                    :aria-describedby="
                      pendingItems.has(item.id) ? `board-pending-${item.id}` : undefined
                    "
                    >{{ item.title }}</RouterLink
                  >
                </component>
                <input
                  v-if="!archived"
                  type="checkbox"
                  class="card-select"
                  :checked="selected.has(item.id)"
                  :aria-label="
                    t('items.bulk.selectItem', {
                      id:
                        item.number != null
                          ? `${project.key}-${item.number}`
                          : t('items.numberPending'),
                      title: item.title,
                    })
                  "
                  @change="toggle(item, ($event.target as HTMLInputElement).checked)"
                />
                <MbMenuButton
                  v-if="!archived"
                  :ref="(menu) => setCardMenu(item.id, menu)"
                  class="card-menu"
                  variant="quiet"
                  :shortcut="singleKeyShortcuts ? 'S' : undefined"
                  align="end"
                  :items="moveTargets(item)"
                  @select="move(item, $event)"
                >
                  <MbIcon name="more" />
                  <span class="mb-visually-hidden">{{
                    t('board.move.label', { title: item.title })
                  }}</span>
                </MbMenuButton>
                <p class="card-meta">
                  <span
                    v-if="shows('priority')"
                    class="priority"
                    :class="{ 'priority--none': !item.priority }"
                  >
                    <PriorityMark :priority="item.priority ?? 0" />
                    <span class="mb-visually-hidden">{{
                      t('items.priority', { priority: String(item.priority ?? 0) })
                    }}</span>
                  </span>
                  <template v-if="shows('key')">
                    <span v-if="item.number != null" class="id" translate="no">
                      {{ project.key }}-{{ item.number }}
                    </span>
                    <span v-else>{{ t('items.numberPending') }}</span>
                  </template>
                  <span v-if="shows('status_changed_at') && statusAge(item, now)" class="age">
                    <span aria-hidden="true">{{
                      formatStatusAge(i18n, statusAge(item, now)!, 'narrow')
                    }}</span>
                    <span class="mb-visually-hidden">{{
                      t('items.row.statusAge', {
                        status: column.name,
                        age: formatStatusAge(i18n, statusAge(item, now)!, 'long'),
                      })
                    }}</span>
                  </span>
                  <span
                    v-if="
                      shows('assignee') &&
                      item.assignee_actor_id &&
                      actorById.get(item.assignee_actor_id)
                    "
                    class="assignee"
                  >
                    <ActorAvatar :actor="actorById.get(item.assignee_actor_id)!" />
                    <span class="mb-visually-hidden">{{
                      t('board.card.assignee', {
                        name: actorById.get(item.assignee_actor_id)!.display_name,
                      })
                    }}</span>
                  </span>
                </p>
                <BlockedNote :blockers="blockersOf(item)" />
                <LabelChips v-if="shows('labels')" :labels="ofItem(item)" />
                <p
                  v-if="
                    (shows('due_on') && item.due_on) ||
                    (shows('estimate') && item.estimate != null) ||
                    pendingItems.has(item.id)
                  "
                  class="card-extra"
                >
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
                  <span v-if="shows('estimate') && item.estimate != null" class="estimate">
                    <span aria-hidden="true">{{ estimateText(i18n, scale, item.estimate) }}</span>
                    <span class="mb-visually-hidden">{{
                      t('items.row.estimateText', {
                        estimate: estimateText(i18n, scale, item.estimate),
                      })
                    }}</span>
                  </span>
                  <PendingMark v-if="pendingItems.has(item.id)" :id="`board-pending-${item.id}`" />
                </p>
                <p v-if="shownFields.length > 0" class="card-fields">
                  <FieldValue
                    v-for="field in shownFields"
                    :key="field.id"
                    :field="field"
                    :value="workspaceValue(item, field.key)"
                    :actor-by-id="actorById"
                    labelled
                  />
                </p>
              </li>
            </ul>
            <!-- While a card is dragged, an empty column shows where it would land. -->
            <div
              v-if="drag.dragging.value && dropsInto(group.id) && column.items.length === 0"
              class="drop-area"
              :class="{ active: dropAtEnd(group.id, column.status.id) }"
              aria-hidden="true"
            ></div>
          </section>
        </div>
      </component>
      <div
        v-if="drag.dragging.value && draggedItem"
        class="drag-ghost"
        aria-hidden="true"
        :style="{
          transform: `translate(${drag.dragging.value.x}px, ${drag.dragging.value.y}px)`,
        }"
      >
        {{ draggedItem.title }}
      </div>
      <EmptyState
        v-if="lanesBy && groups.length === 0"
        blades="none"
        :heading="t('items.filter.none')"
      >
        <template #actions>
          <MbButton variant="secondary" @click="viewBar?.clear()">{{
            t('items.filter.clear')
          }}</MbButton>
        </template>
      </EmptyState>
    </div>
    <BulkBar
      v-if="showBulk"
      ref="bulkBar"
      :bulk="bulk"
      :count="selectedItems.length"
      :all-selected="allSelected"
      :some-selected="someSelected"
      @toggle-all="toggleAll"
      @archive="archiveSelected"
      @clear="clearSelection"
    />
    <NewItemButton v-if="!archived" ref="newItem" :project="project">
      <template #trigger><span hidden /></template>
    </NewItemButton>
    <PeekPanel
      v-if="peek.peekId.value"
      :project="project"
      :item-id="peek.peekId.value"
      :order="boardOrder"
      :style="{ '--mb-peek-width': peekWidthCss() }"
      @go="onPeekGo"
      @close="(refocus: boolean) => peek.close(refocus)"
    />
    <RenameItemDialog
      v-if="renaming"
      v-model:open="renameOpen"
      :item="renaming"
      :reference="referenceOf(renaming)"
    />
    <DueDateDialog
      v-if="dueFor"
      v-model:open="dueOpen"
      :item="dueFor"
      :reference="referenceOf(dueFor)"
    />
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
/* The columns stand side by side in one row, as the work flows, and the row scrolls sideways
   when they don't fit. Menus open in the top layer, so the scrolling clips none of them. */
.board {
  display: grid;
  grid-auto-columns: minmax(13rem, 1fr);
  grid-auto-flow: column;
  align-items: start;
  gap: var(--mb-space-3);
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  padding-block-end: var(--mb-space-2);
}

/* Phones: one column at a time, with snap points; the next column peeks in. */
@media (width < 40rem) {
  .board {
    grid-auto-columns: 85%;
    scroll-snap-type: inline mandatory;
    scroll-padding-inline: 0;
  }

  .column {
    scroll-snap-align: start;
  }
}

.column-pager ul {
  display: flex;
  gap: var(--mb-space-1);
  margin: 0;
  margin-block-end: var(--mb-space-3);
  padding: 0;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  list-style: none;
  scrollbar-width: none;
}

.column-pager a {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: 2.75rem;
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 550;
  text-decoration: none;
  white-space: nowrap;
}

.column-pager a[aria-current='true'] {
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text);
  font-weight: 650;
  box-shadow: inset 0 0 0 1px var(--mb-color-border);
}

.pager-count {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.column-heading:focus {
  outline: none;
}

.column-heading:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: 2px;
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
  padding: var(--mb-space-3);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-surface);
}

.column-head {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.column-head .column-heading {
  flex: 1;
  min-inline-size: 0;
}

.column-actions {
  display: flex;
  flex: none;
  align-items: center;
}

/* With a mouse, the column's buttons show on hover and focus, over the count, so they take
   no room from the name; touch screens always show them. */
@media (hover: hover) and (pointer: fine) {
  .column-head {
    position: relative;
  }

  .column-actions {
    position: absolute;
    inset-inline-end: 0;
    border-radius: var(--mb-radius-md);
    background-color: var(--mb-color-surface);
  }

  .column:not(:hover, :focus-within) .column-actions {
    opacity: 0;
  }

  /* Hidden from sight only: the count stays in the heading's name. */
  .column:is(:hover, :focus-within) .column-head .count {
    opacity: 0;
  }
}

/* A collapsed column is a narrow strip: its glyph and count, as a button that expands it. */
.column.collapsed {
  padding-inline: var(--mb-space-1);
}

.expand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mb-space-2);
  inline-size: 100%;
  min-block-size: 6rem;
  padding-block: var(--mb-space-2);
  border: 0;
  border-radius: var(--mb-radius-md);
  background: none;
  color: var(--mb-color-text-muted);
  font: inherit;
  cursor: pointer;
}

@media (hover: hover) {
  .expand:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.expand:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: 2px;
}

.expand-count {
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.column-heading {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  padding-block: var(--mb-space-1) var(--mb-space-2);
  padding-inline: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  font-weight: 650;
}

.count.over {
  color: var(--mb-color-danger);
  font-weight: 600;
}

.count {
  margin-inline-start: auto;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  white-space: nowrap;
}

.cards {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.375rem;
  padding: var(--mb-card-padding, var(--mb-space-3));
  border: 1px solid var(--mb-color-hairline);
  border-radius: 0.625rem;
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-1);
  transition: border-color var(--mb-duration-fast);
}

.card:focus-within {
  border-color: var(--mb-color-border);
}

@media (hover: hover) {
  .card:hover {
    border-color: var(--mb-color-border);
  }
}

/* Line 1 is drawn first, though the title comes first in the document. */
.card-meta {
  order: -1;
}

.card-title {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  line-height: 1.4;
  overflow-wrap: anywhere;
  text-wrap: pretty;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

.card-title a {
  color: var(--mb-color-text);
  text-decoration: none;
}

@media (hover: hover) {
  .card-title a:hover {
    text-decoration: underline;
  }
}

/*
 * The checkbox sits at the top inline-start, before line 1, and stays in the tab order. It shows
 * on hover or focus, and on every card while something is selected. It takes the place of the
 * priority mark, so nothing on the card moves. On touch screens the card's menu has Select.
 */
.card-select {
  position: absolute;
  inset-block-start: calc(var(--mb-card-padding, var(--mb-space-3)) + 0.125rem);
  inset-inline-start: var(--mb-card-padding, var(--mb-space-3));
  inline-size: 1rem;
  block-size: 1rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

/* A 24px target around the 16px box (WCAG 2.5.8). */
.card-select::before {
  content: '';
  position: absolute;
  inset: -0.25rem;
}

.card-select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.card:has(.card-select) .card-meta:not(:has(.priority)) {
  padding-inline-start: 1.5rem;
}

.card-select,
.selecting .card:has(.card-select) .priority,
.card:has(.card-select):focus-within .priority {
  opacity: 0;
}

.selecting .card-select,
.card:focus-within .card-select {
  opacity: 1;
}

@media (hover: hover) {
  .card:hover .card-select {
    opacity: 1;
  }

  .card:has(.card-select):hover .priority {
    opacity: 0;
  }
}

.priority--none :deep(svg) {
  visibility: hidden;
}

/* Selected: the selected fill and a 2px accent border (the inset shadow adds the second pixel). */
.card.selected {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-selected);
  box-shadow:
    inset 0 0 0 1px var(--mb-color-accent),
    var(--mb-shadow-1);
}

@media (forced-colors: active) {
  .card.selected {
    border-color: Highlight;
    border-width: 2px;
  }
}

/* No "More" at rest: it shows over the avatar's place on hover or focus, and always on touch. */
.card-menu {
  position: absolute;
  inset-block-start: var(--mb-space-1);
  inset-inline-end: var(--mb-space-1);
  opacity: 0;
}

.card:focus-within .card-menu {
  opacity: 1;
}

@media (hover: hover) {
  .card:hover .card-menu {
    opacity: 1;
  }
}

.card:has(.card-menu):focus-within .assignee {
  opacity: 0;
}

@media (hover: hover) {
  .card:has(.card-menu):hover .assignee {
    opacity: 0;
  }
}

@media (hover: none) {
  /* Not shown, so not in the way of a tap on the card either. */
  .card:not(.selecting .card, :focus-within) .card-select {
    pointer-events: none;
  }

  .card-menu,
  .card:has(.card-menu):focus-within .assignee {
    opacity: 1;
  }

  .card-meta {
    padding-inline-end: calc(var(--mb-control-md) + var(--mb-space-1));
  }
}

.card :deep(.labels),
.card :deep(.blocked) {
  margin-inline-end: var(--mb-space-2);
}

.card-fields {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-2);
  margin: 0;
}

.card-meta,
.card-extra {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  min-block-size: 1.25rem;
  margin: 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.card-extra {
  color: var(--mb-color-text-muted);
}

.priority {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.assignee {
  display: inline-flex;
  margin-inline-start: auto;
}

.due,
.estimate {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  --mb-icon-size: 0.875rem;
}

.estimate {
  min-inline-size: 1.5rem;
  justify-content: center;
  padding-inline: var(--mb-space-1);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
}

/* Overdue shows as an icon and its words, not colour alone. */
.due.overdue {
  color: var(--mb-color-danger);
  font-weight: 600;
}

.id {
  font-family: var(--mb-font-mono);
}

.age {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* Cards are drag handles: no text selection or touch callout while pressing them. */
.card {
  user-select: none;
  -webkit-touch-callout: none;
}

.card.lifted {
  opacity: 0.4;
}

/* The card open in the panel beside the board: the selected fill and the accent border. */
.card[aria-current='true'] {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-selected);
}

@media (forced-colors: active) {
  .card[aria-current='true'] {
    border-color: Highlight;
    border-width: 2px;
  }
}

/* Where a dragged card would land: a line above a card, or below the column's last card. */
.card.drop-before {
  box-shadow: 0 -3px 0 0 var(--mb-color-accent);
}

.column.target .card:last-child {
  box-shadow: 0 3px 0 0 var(--mb-color-accent);
}

.drop-area {
  block-size: 2.5rem;
  border: 1px dashed var(--mb-color-border);
  border-radius: var(--mb-radius-md);
}

.drop-area.active {
  border-color: var(--mb-color-accent);
  background: var(--mb-color-selected, transparent);
}

.drag-ghost {
  position: fixed;
  inset-block-start: 0;
  inset-inline-start: 0;
  z-index: 10;
  max-inline-size: 16rem;
  margin: var(--mb-space-2) 0 0 var(--mb-space-2);
  padding: var(--mb-space-2) var(--mb-space-3);
  overflow: hidden;
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-2);
  font-size: var(--mb-font-size-sm);
  pointer-events: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (forced-colors: active) {
  .card.drop-before,
  .column.target .card:last-child {
    outline: 2px solid Highlight;
  }
}

.empty {
  margin: 0;
  padding: var(--mb-space-3);
  border: 1px dashed var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  text-align: center;
}

.lanes {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
}

/* Wider screens: the lanes scroll sideways together, so their columns stay lined up, and the
   lane names stay at the start edge. (Phones page through each lane's columns on their own.) */
@media (width >= 40rem) {
  .lanes {
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    padding-block-end: var(--mb-space-2);
  }

  .lanes .board {
    min-inline-size: calc(var(--columns) * 13rem + (var(--columns) - 1) * var(--mb-space-3));
    overflow-x: visible;
    padding-block-end: 0;
  }

  .lane-heading {
    position: sticky;
    inset-inline-start: 0;
    inline-size: fit-content;
  }
}

.lane-heading {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
  font-weight: 650;
}

.lane-heading .count {
  margin-inline-start: 0;
}

@media (forced-colors: active) {
  .card,
  .column {
    border: 1px solid CanvasText;
  }
}
</style>
