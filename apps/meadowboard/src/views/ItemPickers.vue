<script setup lang="ts">
import { announce, MbIcon, MbPicker, type PickerOption } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useAccount } from '../connection/account.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { useEngine, type Actor, type Item, type Status } from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import { lastSetters, type SignedProperty } from './activity.ts';
import { useActorGroups } from './actors.ts';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';
import { useItemTimeline } from './item-timeline.ts';
import PriorityMark from './PriorityMark.vue';
import PropertySignature from './PropertySignature.vue';
import { provenanceLens, toggleProvenanceLens } from './provenance-lens.ts';
import { useProjectReleases } from './releases.ts';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';
import { useShortcutScope } from './shortcut-scope.ts';

/**
 * The item's everyday properties as rows of the properties rail: a label and a value button
 * that opens a picker. S, A, P and L open the status, assignee, priority and label pickers.
 */
const props = defineProps<{ item: Item; statuses: Status[]; readOnly?: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const account = useAccount();

/** The id of the "none" choice (No cycle, Unassigned…). Real ids are UUIDs. */
const NONE = 'none';
const PRIORITIES = ['0', '1', '2', '3', '4'] as const;

const { groups: actorGroups, byId: actorsById } = useActorGroups();
const { byProject } = useItemLabels();
const labels = computed(() => byProject(props.item.project_id));
const cycles = useProjectCycles(() => props.item.project_id);
const releases = useProjectReleases(() => props.item.project_id);

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

const status = computed(() => props.statuses.find((s) => s.id === props.item.status_id));
const statusOptions = computed<PickerOption[]>(() =>
  props.statuses.map((s) => ({ id: s.id, label: statusName(i18n, s) })),
);
const statusOf = (option: PickerOption) => props.statuses.find((s) => s.id === option.id);

async function setStatus(value: unknown) {
  const next = props.statuses.find((s) => s.id === value);
  if (!next || next.id === props.item.status_id) return;
  await engine.mutate('setStatus', { item_id: props.item.id, status_id: next.id }, base());
  announce(t('item.statusChanged', { status: statusName(i18n, next) }));
}

const priority = computed(() => String(props.item.priority ?? 0));
const priorityName = (value: string) => t('items.priority', { priority: value });
const priorityOptions = computed<PickerOption[]>(() =>
  PRIORITIES.map((value) => ({ id: value, label: priorityName(value) })),
);

async function setPriority(value: unknown) {
  if (typeof value !== 'string' || value === priority.value) return;
  await engine.mutate(
    'updateItemFields',
    { item_id: props.item.id, fields: { priority: Number(value) } },
    base(),
  );
  announce(t('item.priorityChanged', { priority: priorityName(value) }));
}

const assignee = computed(() =>
  props.item.assignee_actor_id ? actorsById.value.get(props.item.assignee_actor_id) : undefined,
);
const assigneeOptions = computed<PickerOption[]>(() => [
  { id: NONE, label: t('item.unassigned') },
  ...actorGroups.value.flatMap((group) =>
    group.actors.map((actor) => ({
      id: actor.id,
      label: actor.display_name,
      group: t(`item.assigneeGroup.${group.kind}`),
    })),
  ),
]);

async function setAssignee(value: unknown) {
  const next = value === NONE ? null : actorsById.value.get(String(value));
  if (next === undefined) return;
  if ((props.item.assignee_actor_id ?? null) === (next?.id ?? null)) return;
  await engine.mutate(
    'assign',
    { item_id: props.item.id, assignee_actor_id: next?.id ?? null },
    base(),
  );
  announce(
    next ? t('item.assigned', { name: next.display_name }) : t('item.unassignedAnnouncement'),
  );
}

/** Assigns the item to the person signed in, and says so even when it already was. */
async function assignToMe(actorId: string) {
  const me = actorsById.value.get(actorId);
  if (!me) return;
  if (props.item.assignee_actor_id === actorId)
    announce(t('item.assigned', { name: me.display_name }));
  else await setAssignee(actorId);
}

const itemLabels = computed(() => {
  const chosen = new Set(props.item.label_ids ?? []);
  return labels.value.filter((label) => chosen.has(label.id));
});
const labelOptions = computed<PickerOption[]>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return labels.value
    .toSorted((a, b) => collator.compare(a.name, b.name))
    .map((label) => ({
      id: label.id,
      label: label.name,
      ...(label.description ? { description: label.description } : {}),
    }));
});
const labelOf = (option: PickerOption) => labels.value.find((l) => l.id === option.id);

async function setLabels(value: unknown) {
  if (!Array.isArray(value)) return;
  const before = new Set(props.item.label_ids ?? []);
  const after = new Set(value as string[]);
  // addLabel and removeLabel commute, so they need no base version.
  for (const label of labels.value) {
    const added = after.has(label.id) && !before.has(label.id);
    const removed = before.has(label.id) && !after.has(label.id);
    if (!added && !removed) continue;
    await engine.mutate(added ? 'addLabel' : 'removeLabel', {
      item_id: props.item.id,
      label_id: label.id,
    });
    announce(t(added ? 'item.labelAdded' : 'item.labelRemoved', { label: label.name }));
  }
}

const cycle = computed(() => cycles.value.find((c) => c.id === props.item.cycle_id));
const cycleOptions = computed<PickerOption[]>(() => [
  { id: NONE, label: t('item.noCycle') },
  ...cycles.value.map((c) => ({ id: c.id, label: c.name, description: cycleDates(i18n, c) })),
]);

async function setCycle(value: unknown) {
  const next = value === NONE ? null : cycles.value.find((c) => c.id === value);
  if (next === undefined || (props.item.cycle_id ?? null) === (next?.id ?? null)) return;
  await engine.mutate(
    'updateItemFields',
    { item_id: props.item.id, fields: { cycle_id: next?.id ?? null } },
    base(),
  );
  announce(next ? t('item.cycleSet', { name: next.name }) : t('item.cycleCleared'));
}

const allReleases = computed(() => [...releases.value.unreleased, ...releases.value.released]);
const release = computed(() => allReleases.value.find((r) => r.id === props.item.release_id));
const releaseOptions = computed<PickerOption[]>(() => [
  { id: NONE, label: t('item.noRelease') },
  ...releases.value.unreleased.map((r) => ({
    id: r.id,
    label: r.name,
    group: t('releases.unreleased'),
  })),
  ...releases.value.released.map((r) => ({
    id: r.id,
    label: r.name,
    group: t('releases.released'),
  })),
]);

async function setRelease(value: unknown) {
  const next = value === NONE ? null : allReleases.value.find((r) => r.id === value);
  if (next === undefined || (props.item.release_id ?? null) === (next?.id ?? null)) return;
  await engine.mutate(
    'updateItemFields',
    { item_id: props.item.id, fields: { release_id: next?.id ?? null } },
    base(),
  );
  announce(next ? t('item.releaseSet', { name: next.name }) : t('item.releaseCleared'));
}

// Who set each value comes from the item's timeline, which only a signed-in account can read.
const timeline = account
  ? useItemTimeline(
      () => props.item.id,
      () => props.item.updated_at,
    )
  : undefined;
type Shape = { kind: Actor['kind']; display_name: string };
const shapeOf = (ref: { id: string; kind: string }): Shape =>
  actorsById.value.get(ref.id) ?? {
    kind: ref.kind as Actor['kind'],
    display_name: t('activity.someone'),
  };
const signatures = computed(() => {
  const setters = lastSetters(timeline?.value?.events ?? []);
  const result: Partial<Record<SignedProperty, { actor: Shape; principal?: Shape; at: string }>> =
    {};
  for (const [property, event] of Object.entries(setters)) {
    const delegated = event.on_behalf_of && event.on_behalf_of.id !== event.actor.id;
    result[property as SignedProperty] = {
      actor: shapeOf(event.actor),
      principal: delegated ? shapeOf(event.on_behalf_of!) : undefined,
      at: event.occurred_at,
    };
  }
  return result;
});

type Picker = { show: () => void };
const pickers = ref<Record<string, Picker | null>>({});

/**
 * S, A, P and L open the status, assignee, priority and label pickers, as on a list row.
 * I assigns the item to the person signed in. Shift+C opens the cycle picker, and Shift+P turns
 * the provenance lens on or off.
 */
const KEYS: Record<string, string> = { s: 'status', a: 'assignee', p: 'priority', l: 'labels' };
const inScope = useShortcutScope();
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!inScope(event)) return;
  if (event.repeat || !singleKeyShortcuts.value) return;
  if (event.key === 'P' && event.shiftKey && timeline) {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
      return;
    event.preventDefault();
    announce(t(toggleProvenanceLens() ? 'item.lens.on' : 'item.lens.off'));
    return;
  }
  if (props.readOnly) return;
  const me = event.key === 'i' ? account?.account.actorId : undefined;
  const field = event.key === 'C' && event.shiftKey ? 'cycle' : KEYS[event.key];
  if (!field && !me) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  if (me) {
    event.preventDefault();
    void assignToMe(me);
    return;
  }
  if (!field) return;
  const picker = pickers.value[field];
  if (!picker) return;
  event.preventDefault();
  picker.show();
}
// On the window, so it runs after the document's handlers: the key after G belongs to a G
// sequence ("G then S" goes to settings), which marks it handled.
onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

const common = computed(() => ({
  variant: 'quiet' as const,
  disabled: props.readOnly,
  filterPlaceholder: t('item.picker.find'),
  emptyText: t('items.filter.noMatches'),
}));
</script>

<template>
  <div :class="['item-pickers', { lens: provenanceLens }]">
    <div class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.status') }}</span>
      <MbPicker
        :ref="(p) => (pickers.status = p as Picker | null)"
        v-bind="common"
        class="value"
        :label="t('item.field.status')"
        :options="statusOptions"
        :model-value="item.status_id"
        @update:model-value="setStatus"
      >
        <StatusGlyph v-if="status" :category="status.category" />
        <span>{{ status ? statusName(i18n, status) : '' }}</span>
        <template #option="{ option }">
          <StatusGlyph v-if="statusOf(option)" :category="statusOf(option)!.category" />
        </template>
      </MbPicker>
      <PropertySignature
        v-if="signatures.status"
        :class="{ unconfirmed: signatures.status.actor.kind !== 'human' }"
        v-bind="signatures.status"
      />
    </div>
    <div class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.priority') }}</span>
      <MbPicker
        :ref="(p) => (pickers.priority = p as Picker | null)"
        v-bind="common"
        class="value"
        :label="t('item.field.priority')"
        :options="priorityOptions"
        :model-value="priority"
        @update:model-value="setPriority"
      >
        <PriorityMark :priority="Number(priority)" />
        <span :class="{ empty: priority === '0' }">{{ priorityName(priority) }}</span>
        <template #option="{ option }">
          <PriorityMark :priority="Number(option.id)" />
        </template>
      </MbPicker>
      <PropertySignature
        v-if="signatures.priority"
        :class="{ unconfirmed: signatures.priority.actor.kind !== 'human' }"
        v-bind="signatures.priority"
      />
    </div>
    <div class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.assignee') }}</span>
      <MbPicker
        :ref="(p) => (pickers.assignee = p as Picker | null)"
        v-bind="common"
        class="value"
        :label="t('item.field.assignee')"
        :options="assigneeOptions"
        :model-value="item.assignee_actor_id ?? NONE"
        @update:model-value="setAssignee"
      >
        <ActorAvatar v-if="assignee" :actor="assignee" size="xs" />
        <span v-else class="unassigned" aria-hidden="true"></span>
        <span :class="{ empty: !assignee }">{{
          assignee ? assignee.display_name : t('item.unassigned')
        }}</span>
        <template #option="{ option }">
          <ActorAvatar
            v-if="actorsById.get(option.id)"
            :actor="actorsById.get(option.id)!"
            size="xs"
          />
          <span v-else class="unassigned" aria-hidden="true"></span>
        </template>
      </MbPicker>
      <PropertySignature
        v-if="signatures.assignee"
        :class="{ unconfirmed: signatures.assignee.actor.kind !== 'human' }"
        v-bind="signatures.assignee"
      />
    </div>
    <div v-if="labels.length > 0" class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.labels') }}</span>
      <MbPicker
        :ref="(p) => (pickers.labels = p as Picker | null)"
        v-bind="common"
        class="value"
        multiple
        :label="t('item.field.labels')"
        :options="labelOptions"
        :model-value="item.label_ids ?? []"
        :selected-text="(count: number) => t('items.filter.selected', { count })"
        :clear-label="t('items.filter.clearValues')"
        @update:model-value="setLabels"
      >
        <span v-if="itemLabels.length === 0" class="empty">{{ t('item.noLabels') }}</span>
        <span v-else class="chips">
          <span v-for="label in itemLabels" :key="label.id" class="chip">
            <span
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${label.color})` }"
              aria-hidden="true"
            ></span>
            {{ label.name }}
          </span>
        </span>
        <template #option="{ option }">
          <span
            v-if="labelOf(option)"
            class="swatch"
            :style="{ backgroundColor: `var(--mb-label-${labelOf(option)!.color})` }"
          ></span>
        </template>
      </MbPicker>
      <PropertySignature
        v-if="signatures.labels"
        :class="{ unconfirmed: signatures.labels.actor.kind !== 'human' }"
        v-bind="signatures.labels"
      />
    </div>
    <div class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.cycle') }}</span>
      <MbPicker
        v-bind="common"
        class="value"
        :ref="(p) => (pickers.cycle = p as Picker | null)"
        :label="t('item.field.cycle')"
        :options="cycleOptions"
        :model-value="item.cycle_id ?? NONE"
        @update:model-value="setCycle"
      >
        <MbIcon name="cycle" :class="{ empty: !cycle }" />
        <span :class="{ empty: !cycle }">{{ cycle ? cycle.name : t('item.noCycle') }}</span>
      </MbPicker>
      <PropertySignature
        v-if="signatures.cycle"
        :class="{ unconfirmed: signatures.cycle.actor.kind !== 'human' }"
        v-bind="signatures.cycle"
      />
    </div>
    <div class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.release') }}</span>
      <MbPicker
        v-bind="common"
        class="value"
        :label="t('item.field.release')"
        :options="releaseOptions"
        :model-value="item.release_id ?? NONE"
        @update:model-value="setRelease"
      >
        <MbIcon name="release" :class="{ empty: !release }" />
        <span :class="{ empty: !release }">{{ release ? release.name : t('item.noRelease') }}</span>
      </MbPicker>
      <PropertySignature
        v-if="signatures.release"
        :class="{ unconfirmed: signatures.release.actor.kind !== 'human' }"
        v-bind="signatures.release"
      />
    </div>
  </div>
</template>

<style scoped>
.item-pickers {
  display: flex;
  flex-direction: column;
}

/* A row: the label in a narrow column, the value button, and who set it at the end. */
.row {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.label {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  overflow-wrap: anywhere;
}

.value {
  min-inline-size: 0;
}

/*
 * Signatures stay out of the way until the row is hovered or focused, or the lens is on. A value
 * an agent or app set, which no person has set since, always shows who set it. Hidden ones stay
 * in the accessibility tree, so a screen reader can always read them.
 */
.row > .signature {
  opacity: 0;
}

.row:focus-within > .signature,
.lens .row > .signature,
.row > .signature.unconfirmed {
  opacity: 1;
}

@media (hover: hover) {
  .row:hover > .signature {
    opacity: 1;
  }
}

.value :deep(.mb-picker__trigger) {
  justify-content: flex-start;
  inline-size: 100%;
  border-radius: var(--mb-radius-sm);
  text-align: start;
}

.empty {
  color: var(--mb-color-text-subtle);
}

.unassigned {
  box-sizing: border-box;
  flex: none;
  inline-size: 1rem;
  block-size: 1rem;
  border: 1.5px dashed var(--mb-color-text-subtle);
  border-radius: 50%;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1);
  padding-block: 0.125rem;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding-block: 0.0625rem;
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  font-size: var(--mb-font-size-xs);
}

.swatch {
  flex: none;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
}

/* On a narrow screen the properties wrap as chips (glyph and value), two or three to a line,
   instead of a tall column of rows. Each button keeps its name ("Status, In progress"). */
@container item-page (width < 48rem) {
  .item-pickers {
    flex-direction: row;
    flex-wrap: wrap;
    gap: var(--mb-space-2);
  }

  .row {
    display: contents;
  }

  .row > .label {
    display: none;
  }

  /* On a phone, signatures only show with the lens, each after its property's pill. */
  .item-pickers:not(.lens) .row > .signature {
    display: none;
  }

  .value :deep(.mb-picker__trigger) {
    inline-size: auto;
    padding-inline: var(--mb-space-3);
    border-color: var(--mb-color-hairline);
    border-radius: var(--mb-radius-pill);
  }

  /* One pill per property: the labels inside it drop their own outline. */
  .chips {
    flex-wrap: nowrap;
    gap: var(--mb-space-2);
  }

  .chip {
    padding-inline: 0;
    border: 0;
    font-size: inherit;
  }
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
