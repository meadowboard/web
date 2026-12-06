<script setup lang="ts">
import { announce, MbButton, MbIconButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { addEntries, ENTRY_MAX, LIST_MAX_ENTRIES, type AnswerError } from './answers.ts';

const props = defineProps<{
  label: string;
  /** Help text from the question, shown above the limits. */
  help?: string;
  /** An error from the form, such as a missing required answer. */
  error?: string;
}>();
const model = defineModel<string[]>({ required: true });

const { t } = useI18n();
const id = useId();
const draft = ref('');
const ownError = ref<AnswerError>();
const input = useTemplateRef<HTMLInputElement>('input');
const entryList = useTemplateRef<HTMLUListElement>('entryList');

const errorText = computed(() =>
  ownError.value ? t(ownError.value.key, ownError.value.values) : props.error,
);
const limits = computed(() => t('setup.list.limits', { max: LIST_MAX_ENTRIES, length: ENTRY_MAX }));
const describedBy = computed(() =>
  [props.help ? `${id}-help` : null, `${id}-limits`, errorText.value ? `${id}-error` : null]
    .filter(Boolean)
    .join(' '),
);

function add(text: string): boolean {
  const result = addEntries(model.value, text);
  if (!result.ok) {
    ownError.value = result.error;
    return false;
  }
  ownError.value = undefined;
  model.value = result.list;
  announce(
    t('setup.list.added', {
      entries: result.added.join(', '),
      count: result.list.length,
    }),
  );
  return true;
}

function submit() {
  if (add(draft.value)) draft.value = '';
}

function onPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text') ?? '';
  if (!/[,\n\r]/u.test(text)) return;
  event.preventDefault();
  add(`${draft.value}${text}`);
  if (!ownError.value) draft.value = '';
}

async function remove(index: number) {
  const entry = model.value[index]!;
  model.value = model.value.filter((_, i) => i !== index);
  ownError.value = undefined;
  announce(t('setup.list.removed', { entry, count: model.value.length }));
  await nextTick();
  const buttons = entryList.value?.querySelectorAll<HTMLButtonElement>('button') ?? [];
  const next = buttons[Math.min(index, buttons.length - 1)];
  if (next) next.focus();
  else input.value?.focus();
}

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="text-list" :class="{ invalid: errorText }">
    <label class="label" :for="id">{{ label }}</label>
    <p v-if="help" :id="`${id}-help`" class="hint">{{ help }}</p>
    <p :id="`${id}-limits`" class="hint">{{ limits }}</p>
    <div class="add">
      <input
        :id="id"
        ref="input"
        v-model="draft"
        class="input"
        type="text"
        enterkeyhint="done"
        :aria-invalid="errorText ? 'true' : undefined"
        :aria-describedby="describedBy"
        @keydown.enter.prevent="submit"
        @paste="onPaste"
        @input="ownError = undefined"
      />
      <MbButton variant="secondary" type="button" @click="submit">
        {{ t('setup.list.add') }}
      </MbButton>
    </div>
    <p v-if="errorText" :id="`${id}-error`" class="error">{{ errorText }}</p>
    <ul v-if="model.length > 0" ref="entryList" class="entries" :aria-label="label">
      <li v-for="(entry, index) in model" :key="entry">
        <span class="entry" translate="no">{{ entry }}</span>
        <MbIconButton
          icon="close"
          size="sm"
          :label="t('setup.list.remove', { entry })"
          @click="remove(index)"
        />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.text-list {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.label {
  font-weight: 600;
  font-size: var(--mb-font-size-sm);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.add {
  display: flex;
  gap: var(--mb-space-2);
}

.input {
  box-sizing: border-box;
  flex: 1;
  min-inline-size: 0;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.invalid .input {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

@media (forced-colors: active) {
  .input {
    border-color: FieldText;
  }

  .invalid .input {
    border-color: Mark;
  }
}

.entries {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: var(--mb-space-1) 0 0;
  padding: 0;
  list-style: none;
}

.entries li {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  padding-inline: var(--mb-space-3) var(--mb-space-1);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-surface);
}

.entry {
  overflow-wrap: anywhere;
}
</style>
