<script setup lang="ts">
import { computed, useId } from 'vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** Visible label. Required: placeholders are not labels. */
    label: string;
    type?: 'text' | 'email' | 'search' | 'url' | 'password' | 'tel' | 'date';
    /** Help text shown under the label. */
    description?: string;
    /** Validation message. Setting it marks the field invalid. */
    error?: string;
    required?: boolean;
    disabled?: boolean;
    autocomplete?: string;
  }>(),
  { type: 'text', description: undefined, error: undefined, autocomplete: undefined },
);

const model = defineModel<string>({ default: '' });

const id = useId();
const descriptionId = `${id}-description`;
const errorId = `${id}-error`;
const describedBy = computed(
  () =>
    [props.description ? descriptionId : null, props.error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined,
);
</script>

<template>
  <div class="mb-text-field" :class="{ 'mb-text-field--invalid': error }">
    <label class="mb-text-field__label" :for="id">{{ label }}</label>
    <p v-if="description" :id="descriptionId" class="mb-text-field__description">
      {{ description }}
    </p>
    <input
      v-bind="$attrs"
      :id="id"
      v-model="model"
      class="mb-text-field__input"
      :type="type"
      :required="required"
      :disabled="disabled"
      :autocomplete="autocomplete"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
    />
    <p v-if="error" :id="errorId" class="mb-text-field__error">{{ error }}</p>
  </div>
</template>

<style scoped>
.mb-text-field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  max-inline-size: 100%;
}

.mb-text-field__label {
  font-weight: 600;
  font-size: var(--mb-font-size-sm);
}

.mb-text-field__description {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mb-text-field__input {
  box-sizing: border-box;
  min-block-size: var(--mb-target-size);
  inline-size: 100%;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.mb-text-field__input:disabled {
  border-style: dashed;
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  cursor: not-allowed;
}

.mb-text-field--invalid .mb-text-field__input {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.mb-text-field__error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

@media (forced-colors: active) {
  .mb-text-field__input {
    border-color: FieldText;
  }

  .mb-text-field--invalid .mb-text-field__input {
    border-color: Mark;
  }
}
</style>
