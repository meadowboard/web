import { computed, onBeforeUnmount, onMounted, type ComputedRef, type Ref } from 'vue';
import { useCommand, useCommandSelection } from '../commands.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { offerUndo } from '../undo.ts';
import { announce, type PickerOption } from '@meadowboard/ui';
import {
  useEngine,
  useRecords,
  type Actor,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { PRIORITY_OPTIONS } from './item-filters.ts';
import { useItemLabels } from './labels.ts';
import { useProjectReleases } from './releases.ts';
import { statusName } from './status-name.ts';

/** A property the bulk bar sets on every selected item. */
export type BulkField =
  | 'status'
  | 'assignee'
  | 'priority'
  | 'labels'
  | 'cycle'
  | 'release'
  | 'move';

const NONE = '__none__';

export interface BulkEditOptions {
  project: Ref<Project | undefined>;
  /** The project's statuses, in board order. */
  statuses: Ref<Status[]>;
  /** The items the bar changes. */
  selected: Ref<Item[]>;
  /** The people, agents and apps that can be assigned, in groups. */
  assigneeGroups: Ref<{ kind: string; actors: Actor[] }[]>;
  actorById: Ref<Map<string, Actor>>;
  /** Runs after every change, such as clearing the selection. */
  done: () => Promise<void> | void;
}

/**
 * The options and changes of the bulk bar, shared by the views that select items (the list, the
 * board): one picker per property, each change applied to every selected item with one Undo.
 * Also offers the same changes in the command palette while items are selected.
 */
export function useBulkEdit(options: BulkEditOptions) {
  const i18n = useI18n();
  const t: typeof i18n.t = (...args) => i18n.t(...args);
  const engine = useEngine();
  const projects = useRecords<Project>('project');
  const { project, statuses, selected, assigneeGroups, actorById } = options;
  const projectCycles = useProjectCycles(() => project.value?.id);
  const projectReleases = useProjectReleases(() => project.value?.id);
  const { byProject: labelsByProject } = useItemLabels();

  const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
  const statusOptions = computed<PickerOption[]>(() =>
    statuses.value.map((s) => ({ id: s.id, label: statusName(i18n, s) })),
  );
  const priorityOptions = computed<PickerOption[]>(() =>
    PRIORITY_OPTIONS.map((value) => ({
      id: value,
      label: t('items.priority', { priority: value }),
    })),
  );
  const assigneeOptions = computed<PickerOption[]>(() => [
    { id: NONE, label: t('item.unassigned') },
    ...assigneeGroups.value.flatMap((group) =>
      group.actors.map((actor) => ({
        id: actor.id,
        label: actor.display_name,
        group: t(`item.assigneeGroup.${group.kind}`),
      })),
    ),
  ]);
  const cycleOptions = computed<PickerOption[]>(() => [
    { id: NONE, label: t('item.noCycle') },
    ...projectCycles.value.map((c) => ({
      id: c.id,
      label: c.name,
      description: cycleDates(i18n, c),
    })),
  ]);
  // Labels toggle: picking one adds it to the selected items that lack it, or, when every one
  // already has it, takes it off them all. Each option says how many of them have it now.
  const projectLabels = computed(() => {
    const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
    return labelsByProject(project.value?.id).toSorted((a, b) => collator.compare(a.name, b.name));
  });
  const labelOptions = computed<PickerOption[]>(() => {
    const total = selected.value.length;
    return projectLabels.value.map((label) => {
      const count = selected.value.filter((i) => i.label_ids?.includes(label.id)).length;
      return {
        id: label.id,
        label: label.name,
        description:
          count === 0
            ? undefined
            : count === total
              ? t('items.bulk.labelOnAll')
              : t('items.bulk.labelOnSome', { count, total }),
      };
    });
  });
  const labelColor = (option: PickerOption) =>
    projectLabels.value.find((label) => label.id === option.id)?.color;

  const hasReleases = computed(
    () => projectReleases.value.unreleased.length + projectReleases.value.released.length > 0,
  );
  const releaseOptions = computed<PickerOption[]>(() => [
    { id: NONE, label: t('item.noRelease') },
    ...projectReleases.value.unreleased.map((r) => ({
      id: r.id,
      label: r.name,
      group: t('releases.unreleased'),
    })),
    ...projectReleases.value.released.map((r) => ({
      id: r.id,
      label: r.name,
      group: t('releases.released'),
    })),
  ]);
  /** Other open projects the selected items can move to, by name. */
  const moveOptions = computed<PickerOption[]>(() => {
    const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
    return projects.value
      .filter((p) => p.id !== project.value?.id && !p.archived_at)
      .toSorted((a, b) => collator.compare(a.name, b.name))
      .map((p) => ({ id: p.id, label: p.name, description: p.key }));
  });

  /** Whether the bar offers a picker for the field: labels, cycles and moves need something to pick. */
  const shows = (field: BulkField) =>
    field === 'labels'
      ? projectLabels.value.length > 0
      : field === 'cycle'
        ? projectCycles.value.length > 0
        : field === 'release'
          ? hasReleases.value
          : field === 'move'
            ? moveOptions.value.length > 0
            : true;

  /**
   * Sends one mutation per selected item that `needsChange`, then confirms with an Undo that
   * puts each changed item back as it was (`restore` is built before the change, from the old
   * item). Redo sends the same mutations again.
   */
  async function applyToSelected(
    needsChange: (item: Item) => boolean,
    mutate: (item: Item, base: { base?: Record<string, unknown> }) => Promise<unknown>,
    restore: (item: Item) => () => Promise<unknown>,
    message: (count: number) => string,
  ) {
    const changing = selected.value.filter(needsChange);
    const undoers = changing.map(restore);
    const apply = async () => {
      for (const item of changing) {
        const confirmed = engine.getConfirmed('item', item.id);
        await mutate(
          item,
          typeof confirmed?.version === 'number'
            ? { base: { item_version: confirmed.version } }
            : {},
        );
      }
    };
    // Redo applies the same change to the same items again, and offers Undo again.
    const offer = () =>
      offerUndo(t, message(changing.length), {
        undo: async () => {
          for (const undoOne of undoers) await undoOne();
        },
        redo: async () => {
          await apply();
          offer();
        },
      });
    await apply();
    if (changing.length === 0) announce(message(0));
    else offer();
    await options.done();
  }

  async function applyStatus(value: unknown) {
    const status = statusById.value.get(String(value));
    if (!status) return;
    await applyToSelected(
      (item) => item.status_id !== status.id,
      (item, base) => engine.mutate('setStatus', { item_id: item.id, status_id: status.id }, base),
      ({ id, status_id }) =>
        () =>
          engine.mutate('setStatus', { item_id: id, status_id }),
      (count) => t('items.bulk.statusSet', { count, status: statusName(i18n, status) }),
    );
  }

  async function applyPriority(value: unknown) {
    if (!PRIORITY_OPTIONS.some((option) => option === value)) return;
    const priority = Number(value);
    const label = t('items.priority', { priority: String(value) });
    await applyToSelected(
      (item) => (item.priority ?? 0) !== priority,
      (item, base) =>
        engine.mutate('updateItemFields', { item_id: item.id, fields: { priority } }, base),
      ({ id, priority: before }) =>
        () =>
          engine.mutate('updateItemFields', { item_id: id, fields: { priority: before ?? 0 } }),
      (count) => t('items.bulk.prioritySet', { count, priority: label }),
    );
  }

  async function applyAssignee(value: unknown) {
    const actor = value === NONE ? undefined : actorById.value.get(String(value));
    if (value !== NONE && !actor) return;
    const id = actor?.id ?? null;
    await applyToSelected(
      (item) => (item.assignee_actor_id ?? null) !== id,
      (item, base) => engine.mutate('assign', { item_id: item.id, assignee_actor_id: id }, base),
      ({ id: itemId, assignee_actor_id: before }) =>
        () =>
          engine.mutate('assign', { item_id: itemId, assignee_actor_id: before ?? null }),
      (count) =>
        actor
          ? t('items.bulk.assigned', { count, name: actor.display_name })
          : t('items.bulk.unassigned', { count }),
    );
  }

  async function applyMove(value: unknown) {
    const target = projects.value.find((p) => p.id === value);
    if (!target) return;
    await applyToSelected(
      (item) => item.project_id !== target.id,
      (item, base) => engine.mutate('moveItem', { item_id: item.id, project_id: target.id }, base),
      ({ id: itemId, project_id: from }) =>
        () =>
          engine.mutate('moveItem', { item_id: itemId, project_id: from }),
      (count) => t('items.bulk.moved', { count, name: target.name }),
    );
  }

  async function applyCycle(value: unknown) {
    const cycle = value === NONE ? undefined : projectCycles.value.find((c) => c.id === value);
    if (value !== NONE && !cycle) return;
    const id = cycle?.id ?? null;
    await applyToSelected(
      (item) => (item.cycle_id ?? null) !== id,
      (item, base) =>
        engine.mutate('updateItemFields', { item_id: item.id, fields: { cycle_id: id } }, base),
      ({ id: itemId, cycle_id: before }) =>
        () =>
          engine.mutate('updateItemFields', {
            item_id: itemId,
            fields: { cycle_id: before ?? null },
          }),
      (count) =>
        cycle
          ? t('items.bulk.cycleSet', { count, name: cycle.name })
          : t('items.bulk.cycleCleared', { count }),
    );
  }

  async function applyLabel(value: unknown) {
    const label = projectLabels.value.find((l) => l.id === value);
    if (!label) return;
    const has = (item: Item) => Boolean(item.label_ids?.includes(label.id));
    const removing = selected.value.every(has);
    // addLabel and removeLabel commute, so they need no base version.
    const change = (remove: boolean) => (itemId: string) =>
      engine.mutate(remove ? 'removeLabel' : 'addLabel', { item_id: itemId, label_id: label.id });
    await applyToSelected(
      (item) => has(item) === removing,
      (item) => change(removing)(item.id),
      ({ id }) =>
        () =>
          change(!removing)(id),
      (count) =>
        t(removing ? 'items.bulk.labelRemoved' : 'items.bulk.labelAdded', {
          count,
          label: label.name,
        }),
    );
  }

  async function applyRelease(value: unknown) {
    const all = [...projectReleases.value.unreleased, ...projectReleases.value.released];
    const release = value === NONE ? undefined : all.find((r) => r.id === value);
    if (value !== NONE && !release) return;
    const id = release?.id ?? null;
    await applyToSelected(
      (item) => (item.release_id ?? null) !== id,
      (item, base) =>
        engine.mutate('updateItemFields', { item_id: item.id, fields: { release_id: id } }, base),
      ({ id: itemId, release_id: before }) =>
        () =>
          engine.mutate('updateItemFields', {
            item_id: itemId,
            fields: { release_id: before ?? null },
          }),
      (count) =>
        release
          ? t('items.bulk.releaseSet', { count, name: release.name })
          : t('items.bulk.releaseCleared', { count }),
    );
  }

  /** Archives every selected item, with Undo. */
  function archive() {
    return applyToSelected(
      (item) => !item.archived_at,
      (item, base) => engine.mutate('archiveItem', { item_id: item.id }, base),
      ({ id }) =>
        () =>
          engine.mutate('unarchiveItem', { item_id: id }),
      (count) => t('items.bulk.archived', { count }),
    );
  }

  const fieldOptions: Record<BulkField, ComputedRef<PickerOption[]>> = {
    status: statusOptions,
    priority: priorityOptions,
    assignee: assigneeOptions,
    labels: labelOptions,
    cycle: cycleOptions,
    release: releaseOptions,
    move: moveOptions,
  };
  const apply: Record<BulkField, (value: unknown) => Promise<void>> = {
    status: applyStatus,
    priority: applyPriority,
    assignee: applyAssignee,
    labels: applyLabel,
    cycle: applyCycle,
    release: applyRelease,
    move: applyMove,
  };

  // The bar's changes, in the command palette too: it lists them first while items are selected.
  useCommandSelection(computed(() => selected.value.length));
  const PALETTE: [BulkField, string, string][] = [
    ['status', 'palette.command.setStatus', 'items.bulk.status'],
    ['priority', 'palette.command.setPriority', 'items.bulk.priority'],
    ['assignee', 'palette.command.assign', 'items.bulk.assignee'],
    ['labels', 'palette.command.label', 'items.bulk.labels'],
    ['cycle', 'palette.command.setCycle', 'items.bulk.cycle'],
    ['release', 'palette.command.setRelease', 'items.bulk.release'],
    ['move', 'palette.command.move', 'items.bulk.move'],
  ];
  for (const [field, label, valueLabel] of PALETTE) {
    useCommand({
      id: `selection.${field}`,
      label,
      valueLabel,
      onSelection: true,
      values: () => (shows(field) ? fieldOptions[field].value : []),
      run: (value) => void apply[field](value),
    });
  }

  return {
    options: fieldOptions,
    apply,
    archive,
    shows,
    labelColor,
    applyToSelected,
  };
}

export type BulkEdit = ReturnType<typeof useBulkEdit>;

/**
 * Keys between a view's items and its bulk bar while the bar shows: F6 from an item goes to the
 * bar and Shift+F6 from the bar back to that item; Escape in the bar clears the selection. F6
 * listens in the capture phase, before the page's own region handler.
 */
export function useBulkBarKeys(options: {
  shown: () => boolean;
  bar: () => { element?: HTMLElement; focus: () => void } | null | undefined;
  /** The item the event's target is in, if any. */
  itemOf: (target: HTMLElement) => string | undefined;
  /** Focuses the item F6 came from, or the first selected one. */
  back: (itemId: string | undefined) => void;
  clear: () => void;
}) {
  let from: string | undefined;
  const inBar = (target: HTMLElement | null) =>
    Boolean(target && options.bar()?.element?.contains(target));
  function onRegionKey(event: KeyboardEvent) {
    if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!options.shown() || document.querySelector('dialog[open]')) return;
    const target = event.target as HTMLElement | null;
    const item = target ? options.itemOf(target) : undefined;
    if (item && !event.shiftKey) {
      event.preventDefault();
      from = item;
      options.bar()?.focus();
    } else if (inBar(target) && event.shiftKey) {
      event.preventDefault();
      options.back(from);
    }
  }
  function onEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || !options.shown()) return;
    if (!inBar(event.target as HTMLElement | null)) return;
    if (document.querySelector('[popover]:popover-open')) return;
    event.preventDefault();
    options.clear();
  }
  onMounted(() => {
    document.addEventListener('keydown', onRegionKey, true);
    document.addEventListener('keydown', onEscape);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('keydown', onRegionKey, true);
    document.removeEventListener('keydown', onEscape);
  });
}
