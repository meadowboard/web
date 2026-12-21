<script setup lang="ts">
import { useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import type { ProjectMethod } from '../workspace/index.ts';

/**
 * The choice of how a project's work is planned: Relay (agents build, people shape and review),
 * Kanban or Scrum. Native radio buttons in a fieldset, each with a one-line description.
 */
defineProps<{ description?: string; disabled?: boolean }>();
const method = defineModel<ProjectMethod>({ required: true });

const { t } = useI18n();
const id = useId();
const METHODS: ProjectMethod[] = ['relay', 'kanban', 'scrum'];
</script>

<template>
  <fieldset class="methods" :aria-describedby="description ? `${id}-help` : undefined">
    <legend>{{ t('project.method.legend') }}</legend>
    <p v-if="description" :id="`${id}-help`" class="help">{{ description }}</p>
    <label v-for="value in METHODS" :key="value" class="choice">
      <input
        v-model="method"
        type="radio"
        :name="`${id}-method`"
        :value="value"
        :disabled="disabled"
        :aria-describedby="`${id}-${value}`"
        :data-method="value"
      />
      <span class="text">
        <span class="name">{{ t(`project.method.${value}`) }}</span>
        <span :id="`${id}-${value}`" class="about">{{ t(`project.method.${value}.about`) }}</span>
      </span>
    </label>
  </fieldset>
</template>

<style scoped>
.methods {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  border: 0;
  min-inline-size: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.text {
  display: grid;
}

.name {
  font-weight: 600;
}

.about {
  color: var(--mb-color-text-muted);
}
</style>
