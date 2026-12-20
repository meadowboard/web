<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import { ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Project } from '../workspace/index.ts';

/**
 * A project's emoji, shown next to its name. One emoji (a flag or a skin-tone variant counts as
 * one), or empty for none. Saved when the field changes; the server checks it again.
 */
const props = defineProps<{ project: Project; readOnly?: boolean }>();
const { t } = useI18n();
const engine = useEngine();
const id = useId();

const value = ref<string>(props.project.icon ?? '');
const error = ref<string>();
watch(
  () => props.project.icon,
  (icon) => {
    value.value = icon ?? '';
    error.value = undefined;
  },
);

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

/** Whether the text is exactly one emoji. */
function isOneEmoji(text: string): boolean {
  const graphemes = [...segmenter.segment(text)];
  return graphemes.length === 1 && EMOJI.test(text);
}

async function save() {
  const icon = value.value.trim();
  if (icon && !isOneEmoji(icon)) {
    error.value = t('settings.icon.invalid');
    return;
  }
  error.value = undefined;
  if (icon === (props.project.icon ?? '')) return;
  await engine.mutate('updateProject', {
    project_id: props.project.id,
    fields: { icon: icon || null },
  });
  announce(icon ? t('settings.icon.set', { icon }) : t('settings.icon.cleared'));
}
</script>

<template>
  <div class="icon-field">
    <label :for="`${id}-icon`">{{ t('settings.icon.label') }}</label>
    <input
      :id="`${id}-icon`"
      v-model="value"
      type="text"
      inputmode="text"
      autocomplete="off"
      spellcheck="false"
      maxlength="32"
      :readonly="readOnly"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="error ? `${id}-icon-error ${id}-icon-help` : `${id}-icon-help`"
      data-project-icon
      @change="save"
    />
    <p :id="`${id}-icon-help`" class="help">{{ t('settings.icon.help') }}</p>
    <p v-if="error" :id="`${id}-icon-error`" class="error">{{ error }}</p>
  </div>
</template>

<style scoped>
.icon-field {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-1);
  margin-block-start: var(--mb-space-5);
}

label {
  font-weight: 600;
}

input {
  inline-size: 5rem;
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font-size: max(1rem, 16px);
  text-align: center;
}

input:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}
</style>
