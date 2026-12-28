<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import {
  useEngine,
  useRecords,
  type Cycle,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { offerUndo } from '../undo.ts';
import CycleDialog from './CycleDialog.vue';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { localToday } from './releases.ts';
import { useFavorites } from './favorites.ts';
import { useProgress } from './progress.ts';

/**
 * A project's cycles. In settings it is one section; with `page` (the Cycles page) it is the
 * page's content, grouped into current, upcoming and past cycles under the page's heading.
 */
const props = defineProps<{ project: Project; readOnly: boolean; page?: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();

const cycles = useProjectCycles(() => props.project.id);
const favorites = useFavorites();
const progress = useProgress((item) => item.cycle_id);
function progressText(cycle: Cycle): string {
  const counts = progress.value.get(cycle.id);
  return counts && counts.open + counts.done > 0
    ? t('settings.cycles.progress', { ...counts })
    : t('settings.cycles.progressEmpty');
}
const today = localToday();
const groups = computed(() => {
  if (!props.page) return [{ key: 'all', heading: '', list: cycles.value }];
  const past = cycles.value.filter((c) => c.ends_on < today).toReversed();
  const current = cycles.value.filter((c) => c.starts_on <= today && c.ends_on >= today);
  const upcoming = cycles.value.filter((c) => c.starts_on > today);
  return [
    { key: 'current', heading: t('cycles.current'), list: current },
    { key: 'upcoming', heading: t('cycles.upcoming'), list: upcoming },
    { key: 'past', heading: t('cycles.past'), list: past },
  ].filter((group) => group.list.length > 0);
});
/** Velocity compares cycles that have started, so it is linked once one has. */
const hasStarted = computed(() => cycles.value.some((c) => c.starts_on <= today));
const section = ref<HTMLElement>();
const headingId = useId();
const editing = ref(false);
const editingCycle = ref<Cycle>();
const deleting = ref<Cycle>();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (open) => {
    if (!open) deleting.value = undefined;
  },
});

function startCreate() {
  editingCycle.value = undefined;
  editing.value = true;
}

/** The cycle that starts next after `cycle`, which unfinished work moves on to. */
function nextCycle(cycle: Cycle): Cycle | undefined {
  return cycles.value.find((c) => c.starts_on > cycle.starts_on);
}
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
/** The items of a cycle that are neither done nor cancelled. */
function openItems(cycle: Cycle): Item[] {
  const closed = new Set(
    statuses.value
      .filter((s) => s.category === 'done' || s.category === 'cancelled')
      .map((s) => s.id),
  );
  return items.value.filter(
    (item) => item.cycle_id === cycle.id && !item.archived_at && !closed.has(item.status_id),
  );
}

function rowActions(cycle: Cycle) {
  const next = nextCycle(cycle);
  const open = progress.value.get(cycle.id)?.open ?? 0;
  return [
    { id: 'edit', label: t('settings.cycles.edit') },
    ...(next && open > 0
      ? [{ id: 'carry', label: t('settings.cycles.carryOver', { count: open, name: next.name }) }]
      : []),
    { id: 'delete', label: t('settings.cycles.delete'), icon: 'trash' as const, danger: true },
  ];
}

/**
 * Moves a cycle's unfinished items on to the next cycle, as teams do when a cycle ends, with one
 * Undo for all of them.
 */
async function carryOver(cycle: Cycle) {
  const next = nextCycle(cycle);
  if (!next) return;
  const moving = openItems(cycle);
  const move = async (cycleId: string) => {
    for (const item of moving) {
      const confirmed = engine.getConfirmed('item', item.id);
      await engine.mutate(
        'updateItemFields',
        { item_id: item.id, fields: { cycle_id: cycleId } },
        typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {},
      );
    }
  };
  const message = t('settings.cycles.carriedOver', { count: moving.length, name: next.name });
  const offer = () =>
    offerUndo(t, message, {
      undo: async () => {
        for (const item of moving)
          await engine.mutate('updateItemFields', {
            item_id: item.id,
            fields: { cycle_id: cycle.id },
          });
      },
      redo: async () => {
        await move(next.id);
        offer();
      },
    });
  await move(next.id);
  offer();
}

function act(cycle: Cycle, action: string) {
  if (action === 'edit') {
    editingCycle.value = cycle;
    editing.value = true;
  } else if (action === 'carry') {
    void carryOver(cycle);
  } else if (action === 'delete') {
    deleting.value = cycle;
  }
}

async function deleteCycle() {
  const cycle = deleting.value;
  if (!cycle) return;
  const index = cycles.value.findIndex((c) => c.id === cycle.id);
  deleting.value = undefined;
  await engine.mutate('deleteCycle', { cycle_id: cycle.id });
  announce(t('settings.cycles.deleted', { name: cycle.name }));
  // Focus the next cycle's More button, or the New cycle button when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>(
    '[data-cycle-actions] [aria-haspopup="menu"]',
  );
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? section.value?.querySelector<HTMLElement>('[data-cycle-new]'))?.focus();
}
</script>

<template>
  <component
    :is="page ? 'div' : 'section'"
    ref="section"
    class="cycles"
    :aria-labelledby="page ? undefined : headingId"
  >
    <div v-if="!page" class="section-head">
      <h2 :id="headingId">{{ t('settings.cycles.heading') }}</h2>
      <MbButton v-if="!readOnly" variant="secondary" data-cycle-new @click="startCreate">{{
        t('settings.cycles.new')
      }}</MbButton>
    </div>
    <p v-if="!page" class="help">{{ t('settings.cycles.help') }}</p>
    <div v-else class="intro">
      <p class="help">{{ t('settings.cycles.help') }}</p>
      <span class="intro-actions">
        <RouterLink
          v-if="hasStarted"
          class="velocity-link"
          :to="{
            name: 'insights',
            params: { projectKey: project.key },
            query: { chart: 'velocity' },
          }"
          >{{ t('cycles.velocity') }}</RouterLink
        >
        <MbButton v-if="!readOnly" variant="highlight" data-cycle-new @click="startCreate">
          <MbIcon name="plus" />
          {{ t('settings.cycles.new') }}
        </MbButton>
      </span>
    </div>
    <p v-if="cycles.length === 0" class="empty">{{ t('settings.cycles.empty') }}</p>
    <component
      :is="page ? 'section' : 'div'"
      v-for="group in groups"
      v-else
      :key="group.key"
      class="group"
      :aria-labelledby="page ? `${headingId}-${group.key}` : undefined"
    >
      <h2 v-if="page" :id="`${headingId}-${group.key}`">{{ group.heading }}</h2>
      <ul class="list">
        <li v-for="cycle in group.list" :key="cycle.id" class="cycle" :data-cycle="cycle.id">
          <span class="summary">
            <span class="name">
              <RouterLink
                :to="{
                  name: 'project',
                  params: { projectKey: project.key },
                  query: { cycle: cycle.id },
                }"
                :aria-describedby="`${headingId}-${cycle.id}-dates ${headingId}-${cycle.id}-progress`"
                >{{ cycle.name }}</RouterLink
              >{{ ' ' }}
              <span :id="`${headingId}-${cycle.id}-dates`" class="dates">{{
                cycleDates(i18n, cycle)
              }}</span>
            </span>
            <span v-if="cycle.goal" class="goal">{{ cycle.goal }}</span>
            <span :id="`${headingId}-${cycle.id}-progress`" class="progress">{{
              progressText(cycle)
            }}</span>
          </span>
          <span class="actions">
            <RouterLink
              v-if="page"
              class="chart-link"
              :to="{
                name: 'insights',
                params: { projectKey: project.key },
                query: { cycle: cycle.id },
              }"
              :aria-label="t('cycles.burnUpFor', { name: cycle.name })"
              >{{ t('cycles.burnUp') }}</RouterLink
            >
            <MbIconButton
              v-if="!project.archived_at"
              icon="star"
              size="sm"
              :label="t('settings.cycles.favorite', { name: cycle.name })"
              :pressed="favorites.isFavorite('cycle', cycle.id)"
              @update:pressed="favorites.setFavorite('cycle', cycle.id, $event, cycle.name)"
            />
            <MbMenuButton
              v-if="!readOnly"
              :items="rowActions(cycle)"
              variant="quiet"
              align="end"
              data-cycle-actions
              @select="(action: string) => act(cycle, action)"
            >
              <MbIcon name="more" />
              <span class="mb-visually-hidden">{{
                t('settings.cycles.actionsLabel', { name: cycle.name })
              }}</span>
            </MbMenuButton>
          </span>
        </li>
      </ul>
    </component>
    <CycleDialog v-model:open="editing" :project="project" :cycle="editingCycle" />
    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('settings.cycles.deleteTitle', { name: deleting?.name ?? '' })"
      :description="t('settings.cycles.deleteDescription')"
      :close-label="t('settings.cycles.deleteClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleting = undefined">{{
          t('settings.cycles.deleteCancel')
        }}</MbButton>
        <MbButton @click="deleteCycle">{{ t('settings.cycles.deleteConfirm') }}</MbButton>
      </template>
    </MbDialog>
  </component>
</template>

<style scoped>
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-3);
}

.section-head h2 {
  margin: 0;
}

.help,
.empty,
.dates {
  color: var(--mb-color-text-muted);
}

.help {
  max-inline-size: 40rem;
  margin-block: 0 var(--mb-space-3);
}

.intro {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-4);
}

.intro .help {
  margin: 0;
}

.intro-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-4);
}

.velocity-link {
  display: inline-flex;
  align-items: center;
  min-block-size: 24px;
}

.group + .group {
  margin-block-start: var(--mb-space-5);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-border);
}

.cycle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-border);
}

.name {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-2);
  min-inline-size: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
}

.dates {
  font-size: var(--mb-font-size-sm);
  font-weight: normal;
}

.goal {
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.summary {
  display: grid;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

.actions {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.chart-link {
  margin-inline-end: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.progress {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
