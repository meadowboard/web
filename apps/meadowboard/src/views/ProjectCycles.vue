<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Cycle, type Project } from '../workspace/index.ts';
import CycleDialog from './CycleDialog.vue';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { useFavorites } from './favorites.ts';
import { useProgress } from './progress.ts';

const props = defineProps<{ project: Project; readOnly: boolean }>();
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

const rowActions = computed(() => [
  { id: 'edit', label: t('settings.cycles.edit') },
  { id: 'delete', label: t('settings.cycles.delete'), icon: 'trash' as const, danger: true },
]);

function act(cycle: Cycle, action: string) {
  if (action === 'edit') {
    editingCycle.value = cycle;
    editing.value = true;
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
  <section ref="section" class="cycles" :aria-labelledby="headingId">
    <div class="section-head">
      <h2 :id="headingId">{{ t('settings.cycles.heading') }}</h2>
      <MbButton v-if="!readOnly" variant="secondary" data-cycle-new @click="startCreate">{{
        t('settings.cycles.new')
      }}</MbButton>
    </div>
    <p class="help">{{ t('settings.cycles.help') }}</p>
    <p v-if="cycles.length === 0" class="empty">{{ t('settings.cycles.empty') }}</p>
    <ul v-else class="list">
      <li v-for="cycle in cycles" :key="cycle.id" class="cycle">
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
          :items="rowActions"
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
      </li>
    </ul>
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
  </section>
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

.progress {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
