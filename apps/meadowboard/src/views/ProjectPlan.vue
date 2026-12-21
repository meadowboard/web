<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import { computed, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import {
  projectMethod,
  useEngine,
  type EstimateScale,
  type Project,
  type ProjectMethod,
  type ProjectState,
} from '../workspace/index.ts';
import ProjectMethodField from './ProjectMethodField.vue';
import { formatDay } from './releases.ts';

/**
 * A project's method, state, planned dates and estimate scale, each saved as soon as it changes.
 */
const props = defineProps<{ project: Project; readOnly?: boolean }>();

const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const id = useId();

const STATES: ProjectState[] = ['planned', 'active', 'paused', 'completed', 'cancelled'];
const SCALES: EstimateScale[] = ['points', 'fibonacci', 'tshirt', 'hours'];

const state = computed(() => props.project.state ?? 'active');
const scale = computed(() => props.project.estimate_scale ?? 'points');
const dateError = ref<string>();

async function update(fields: Record<string, unknown>) {
  await engine.mutate('updateProject', { project_id: props.project.id, fields });
}

const method = computed({
  get: () => projectMethod(props.project),
  set: async (value: ProjectMethod) => {
    if (value === projectMethod(props.project)) return;
    await update({ method: value });
    announce(t('settings.method.set', { method: t(`project.method.${value}`) }));
  },
});

async function setState(event: Event) {
  const value = (event.target as HTMLSelectElement).value as ProjectState;
  if (value === state.value) return;
  await update({ state: value });
  announce(t('settings.plan.stateSet', { state: t(`project.state.${value}`) }));
}

async function setScale(event: Event) {
  const value = (event.target as HTMLSelectElement).value as EstimateScale;
  if (value === scale.value) return;
  await update({ estimate_scale: value });
  announce(t('settings.plan.scaleSet', { scale: t(`settings.plan.scale.${value}`) }));
}

async function setDay(field: 'starts_on' | 'target_on', event: Event) {
  const input = event.target as HTMLInputElement;
  // Half-typed dates are empty with badInput; wait until the date is whole.
  if (input.validity.badInput) return;
  const day = input.value || null;
  const starts = field === 'starts_on' ? day : (props.project.starts_on ?? null);
  const target = field === 'target_on' ? day : (props.project.target_on ?? null);
  if (starts && target && target < starts) {
    dateError.value = t('settings.plan.targetBeforeStart');
    return;
  }
  dateError.value = undefined;
  if (day === (props.project[field] ?? null)) return;
  await update({ [field]: day });
  const key = field === 'starts_on' ? 'settings.plan.start' : 'settings.plan.target';
  announce(day ? t(`${key}Set`, { day: formatDay(i18n, day) }) : t(`${key}Cleared`));
}
</script>

<template>
  <div class="plan">
    <ProjectMethodField
      v-model="method"
      :description="t('settings.method.help')"
      :disabled="readOnly"
    />
    <div class="field">
      <label :for="`${id}-state`">{{ t('settings.plan.stateLabel') }}</label>
      <select
        :id="`${id}-state`"
        :value="state"
        :disabled="readOnly"
        :aria-describedby="`${id}-state-help`"
        data-project-state
        @change="setState"
      >
        <option v-for="value in STATES" :key="value" :value="value">
          {{ t(`project.state.${value}`) }}
        </option>
      </select>
      <p :id="`${id}-state-help`" class="help">{{ t('settings.plan.stateHelp') }}</p>
    </div>
    <fieldset class="dates">
      <legend>{{ t('settings.plan.datesLabel') }}</legend>
      <div v-for="field in ['starts_on', 'target_on'] as const" :key="field" class="field">
        <label :for="`${id}-${field}`">{{
          t(field === 'starts_on' ? 'settings.plan.startLabel' : 'settings.plan.targetLabel')
        }}</label>
        <input
          :id="`${id}-${field}`"
          type="date"
          :value="project[field] ?? ''"
          :min="field === 'target_on' ? (project.starts_on ?? undefined) : undefined"
          :max="field === 'starts_on' ? (project.target_on ?? undefined) : undefined"
          :disabled="readOnly"
          :aria-invalid="field === 'target_on' && dateError ? 'true' : undefined"
          :aria-describedby="field === 'target_on' && dateError ? `${id}-date-error` : undefined"
          @change="setDay(field, $event)"
        />
      </div>
      <p v-if="dateError" :id="`${id}-date-error`" class="error">{{ dateError }}</p>
    </fieldset>
    <div class="field">
      <label :for="`${id}-scale`">{{ t('settings.plan.scaleLabel') }}</label>
      <select
        :id="`${id}-scale`"
        :value="scale"
        :disabled="readOnly"
        :aria-describedby="`${id}-scale-help`"
        data-project-scale
        @change="setScale"
      >
        <option v-for="value in SCALES" :key="value" :value="value">
          {{ t(`settings.plan.scale.${value}`) }}
        </option>
      </select>
      <p :id="`${id}-scale-help`" class="help">{{ t('settings.plan.scaleHelp') }}</p>
    </div>
  </div>
</template>

<style scoped>
.plan {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
  margin-block-start: var(--mb-space-5);
}

.field {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-1);
}

label,
legend {
  font-weight: 600;
}

select {
  min-inline-size: min(20rem, 100%);
}

select:focus-visible,
input:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.dates {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3) var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.dates legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
}

.dates label {
  font-weight: normal;
}

.help,
.error {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--mb-font-size-sm);
}

.help {
  color: var(--mb-color-text-muted);
}

.error {
  color: var(--mb-color-danger);
}
</style>
