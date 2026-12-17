<script setup lang="ts">
import { MbButton, MbDialog } from '@meadowboard/ui';
import { nextTick, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';

/**
 * Asks the reviewer why they reject a proposal before rejecting it. The reason is optional and
 * goes to the proposer with the decision. Emits the reason (empty when none was given).
 */
defineProps<{ change: string }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ reject: [reason: string] }>();

const { t } = useI18n();
const MAX_REASON = 20_000;
const reason = ref('');
const error = ref<string>();
const field = ref<HTMLTextAreaElement>();
const formId = useId();
const id = useId();

watch(
  open,
  async (isOpen) => {
    if (!isOpen) return;
    reason.value = '';
    error.value = undefined;
    await nextTick();
    field.value?.focus();
  },
  { immediate: true },
);

function submit() {
  const text = reason.value.trim();
  if (text.length > MAX_REASON) {
    error.value = t('inbox.review.rejectReason.tooLong', { max: MAX_REASON });
    field.value?.focus();
    return;
  }
  // Reject first: closing the dialog lets the caller forget which proposal it was.
  emit('reject', text);
  open.value = false;
}

/** Ctrl/⌘+Enter rejects from the text field, as Enter does elsewhere in forms. */
function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    submit();
  }
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('inbox.review.rejectReason.title')"
    :close-label="t('labelDialog.close')"
  >
    <p class="change">{{ change }}</p>
    <form :id="formId" novalidate @submit.prevent="submit">
      <label :for="`${id}-reason`" class="label">{{ t('inbox.review.rejectReason.field') }}</label>
      <textarea
        :id="`${id}-reason`"
        ref="field"
        v-model="reason"
        rows="3"
        autocapitalize="sentences"
        aria-keyshortcuts="Control+Enter Meta+Enter"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? `${id}-error ${id}-hint` : `${id}-hint`"
        @keydown="onKey"
      ></textarea>
      <p :id="`${id}-hint`" class="hint">{{ t('inbox.review.rejectReason.hint') }}</p>
      <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('labelDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('inbox.review.rejectReason.reject') }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.change {
  margin-block: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
}

.label {
  display: block;
  margin-block-end: var(--mb-space-1);
  font-weight: 600;
}

textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: 5rem;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  resize: vertical;
}

textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

textarea[aria-invalid='true'] {
  border-color: var(--mb-color-danger);
}

.hint,
.error {
  margin-block: var(--mb-space-1) 0;
  font-size: var(--mb-font-size-sm);
}

.hint {
  color: var(--mb-color-text-muted);
}

.error {
  color: var(--mb-color-danger);
}
</style>
