<script setup lang="ts">
import { computed, useId } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Cycle, type Project } from '../workspace/index.ts';
import { cycleDates } from './cycles.ts';
import { useProgress } from './progress.ts';

/**
 * While a list or board shows one cycle (`?cycle=<id>`), what the cycle is: its name, dates,
 * goal and progress, with links to its burn-up chart and to all of the project's cycles.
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
</script>

<template>
  <section v-if="cycle" class="cycle-summary" :aria-labelledby="`${id}-name`">
    <div class="text">
      <h2 :id="`${id}-name`" translate="no">{{ cycle.name }}</h2>
      <p class="meta">
        <span>{{ cycleDates(i18n, cycle) }}</span>
        <span>{{ progressText }}</span>
      </p>
      <p v-if="cycle.goal" class="goal">{{ cycle.goal }}</p>
    </div>
    <p class="links">
      <RouterLink
        :to="{ name: 'insights', params: { projectKey: project.key }, query: { cycle: cycle.id } }"
        :aria-label="t('cycles.burnUpFor', { name: cycle.name })"
        >{{ t('cycles.burnUp') }}</RouterLink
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

.links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3);
  margin: 0;
  font-size: var(--mb-font-size-sm);
}
</style>
