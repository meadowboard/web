<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import {
  useRecords,
  type Cycle,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { useCarryOver } from './carry-over.ts';
import { cycleDates } from './cycles.ts';
import { useProgress } from './progress.ts';
import { localToday } from './releases.ts';
import { averageVelocity, plannedWork, velocityPoints } from './velocity.ts';

/**
 * While a list or board shows one cycle (`?cycle=<id>`), what the cycle is: its name, dates,
 * goal and progress, with links to its burn-up chart and to all of the project's cycles. While
 * the cycle is still to come or running, it also compares the work planned in it with what recent
 * cycles finished, to help plan it. Once the cycle has ended, it offers to move its open items on
 * to the next cycle.
 */
const props = defineProps<{ project: Project }>();
const i18n = useI18n();
const { t } = i18n;
const route = useRoute();
const id = useId();

const cycles = useRecords<Cycle>('cycle');
const cycle = computed(() => {
  const wanted = route.query.cycle;
  return typeof wanted === 'string'
    ? cycles.value.find((c) => c.id === wanted && c.project_id === props.project.id)
    : undefined;
});
const progress = useProgress((item) => item.cycle_id);
const progressText = computed(() => {
  const counts = cycle.value && progress.value.get(cycle.value.id);
  return counts && counts.open + counts.done > 0
    ? t('settings.cycles.progress', { ...counts })
    : t('settings.cycles.progressEmpty');
});

const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const today = localToday();
/** Projects that estimate their work plan in estimate points; others in items. */
const measure = computed(() =>
  props.project.features?.includes('estimates') ? ('estimate' as const) : ('count' as const),
);
const planText = computed(() => {
  const current = cycle.value;
  if (!current || current.ends_on < today) return '';
  const average = averageVelocity(
    velocityPoints(
      cycles.value,
      items.value,
      statuses.value,
      props.project.id,
      measure.value,
      today,
    ),
  );
  if (!average) return '';
  return t(measure.value === 'estimate' ? 'cycles.planHint.estimate' : 'cycles.planHint', {
    planned: plannedWork(items.value, statuses.value, current.id, measure.value),
    average: average.value,
  });
});

const { nextCycle, openItems, carryOver } = useCarryOver(() => props.project.id, t);
/** The carry-over button's label, once the cycle has ended with open items and a next cycle. */
const carryText = computed(() => {
  const current = cycle.value;
  if (!current || current.ends_on >= today || props.project.archived_at) return '';
  const next = nextCycle(current);
  const open = openItems(current).length;
  return next && open > 0 ? t('settings.cycles.carryOver', { count: open, name: next.name }) : '';
});
const heading = ref<HTMLElement>();
/** Moves the open items; the button goes away, so focus moves to the cycle's heading. */
async function carry() {
  if (!cycle.value) return;
  await carryOver(cycle.value);
  await nextTick();
  heading.value?.focus();
}
</script>

<template>
  <section v-if="cycle" class="cycle-summary" :aria-labelledby="`${id}-name`">
    <div class="text">
      <h2 :id="`${id}-name`" ref="heading" tabindex="-1" translate="no">{{ cycle.name }}</h2>
      <p class="meta">
        <span>{{ cycleDates(i18n, cycle) }}</span>
        <span>{{ progressText }}</span>
      </p>
      <p v-if="cycle.goal" class="goal">{{ cycle.goal }}</p>
      <p v-if="planText" class="plan">{{ planText }}</p>
      <p v-if="carryText" class="carry">
        <MbButton size="sm" @click="carry">{{ carryText }}</MbButton>
      </p>
    </div>
    <p class="links">
      <RouterLink
        :to="{ name: 'insights', params: { projectKey: project.key }, query: { cycle: cycle.id } }"
        :aria-label="t('cycles.burnUpFor', { name: cycle.name })"
        >{{ t('cycles.burnUp') }}</RouterLink
      >
      <RouterLink
        v-if="planText"
        :to="{
          name: 'insights',
          params: { projectKey: project.key },
          query: { chart: 'velocity' },
        }"
        >{{ t('cycles.velocity') }}</RouterLink
      >
      <RouterLink :to="{ name: 'cycles', params: { projectKey: project.key } }">{{
        t('cycles.all')
      }}</RouterLink>
    </p>
  </section>
</template>

<style scoped>
.cycle-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  margin-block-end: var(--mb-space-3);
  padding: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
}

h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
  overflow-wrap: anywhere;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.goal {
  margin: var(--mb-space-2) 0 0;
  max-inline-size: 40rem;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.plan,
.carry {
  margin: var(--mb-space-2) 0 0;
  font-size: var(--mb-font-size-sm);
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3);
  margin: 0;
  font-size: var(--mb-font-size-sm);
}
</style>
