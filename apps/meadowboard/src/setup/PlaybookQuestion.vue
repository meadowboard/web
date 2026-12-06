<script setup lang="ts">
import { MbTextField } from '@meadowboard/ui';
import { computed, useId, useTemplateRef } from 'vue';
import type { PlaybookQuestion } from '../connection/playbooks.ts';
import { useI18n } from '../i18n/index.ts';
import { TEXT_MAX, type FormAnswers } from './answers.ts';
import TextListField from './TextListField.vue';

/** Above this many options, a choice is a select rather than radios. */
const RADIO_MAX = 7;

const props = defineProps<{
  question: PlaybookQuestion;
  /** Why the answer doesn't fit, already translated. */
  error?: string;
}>();
const model = defineModel<FormAnswers[string]>({ required: true });
const emit = defineEmits<{ blur: [] }>();

const { t } = useI18n();
const id = useId();
const root = useTemplateRef<HTMLElement>('root');
const list = useTemplateRef<InstanceType<typeof TextListField>>('list');

const label = computed(() =>
  props.question.required
    ? t('setup.question.required', { label: props.question.label })
    : props.question.label,
);
const text = computed({
  get: () => (typeof model.value === 'string' ? model.value : ''),
  set: (value: string) => (model.value = value),
});
const entries = computed({
  get: () => (Array.isArray(model.value) ? model.value : []),
  set: (value: string[]) => (model.value = value),
});
const describedBy = computed(
  () =>
    [props.question.help ? `${id}-help` : null, props.error ? `${id}-error` : null]
      .filter(Boolean)
      .join(' ') || undefined,
);

/** Moves focus to the question's first control. */
function focus() {
  if (props.question.type === 'text_list') return list.value?.focus();
  const control = root.value?.querySelector<HTMLElement>(
    'input:checked, input:not([type="radio"]), select',
  );
  (control ?? root.value?.querySelector<HTMLElement>('input'))?.focus();
}
defineExpose({ focus });
</script>

<template>
  <div ref="root" class="question" :data-question="question.id">
    <MbTextField
      v-if="question.type === 'text'"
      v-model="text"
      :label="label"
      :description="question.help"
      :error="error"
      :required="question.required"
      :maxlength="TEXT_MAX"
      autocomplete="off"
      @blur="emit('blur')"
    />
    <TextListField
      v-else-if="question.type === 'text_list'"
      ref="list"
      v-model="entries"
      :label="label"
      :help="question.help"
      :error="error"
    />
    <fieldset
      v-else-if="question.type === 'boolean' || (question.options?.length ?? 0) <= RADIO_MAX"
      class="choices"
      :aria-describedby="describedBy"
      :aria-invalid="error ? 'true' : undefined"
    >
      <legend>{{ label }}</legend>
      <p v-if="question.help" :id="`${id}-help`" class="hint">{{ question.help }}</p>
      <template v-if="question.type === 'boolean'">
        <label class="choice">
          <input v-model="model" type="radio" :name="id" :value="true" />
          {{ t('setup.question.yes') }}
        </label>
        <label class="choice">
          <input v-model="model" type="radio" :name="id" :value="false" />
          {{ t('setup.question.no') }}
        </label>
      </template>
      <template v-else>
        <label v-for="option in question.options" :key="option.id" class="choice">
          <input v-model="model" type="radio" :name="id" :value="option.id" />
          {{ option.label }}
        </label>
      </template>
      <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>
    </fieldset>
    <div v-else class="select">
      <label :for="id">{{ label }}</label>
      <p v-if="question.help" :id="`${id}-help`" class="hint">{{ question.help }}</p>
      <select
        :id="id"
        v-model="model"
        :aria-describedby="describedBy"
        :aria-invalid="error ? 'true' : undefined"
      >
        <option :value="null" disabled>{{ t('setup.question.choose') }}</option>
        <option v-for="option in question.options" :key="option.id" :value="option.id">
          {{ option.label }}
        </option>
      </select>
      <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>
    </div>
  </div>
</template>

<style scoped>
.choices {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  border: 0;
}

legend,
.select label {
  padding: 0;
  margin-block-end: var(--mb-space-1);
  font-weight: 600;
  font-size: var(--mb-font-size-sm);
}

.select {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

select {
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-target-size);
}

.choice input {
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.hint {
  margin: 0 0 var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}
</style>
