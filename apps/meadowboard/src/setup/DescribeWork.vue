<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { computed, ref, useId } from 'vue';
import { useRouter } from 'vue-router';
import type { ModelProvider } from '../connection/models.ts';
import { useI18n } from '../i18n/index.ts';
import { handOverToAssistant } from './assistant-handover.ts';

/**
 * "How does your team work?": a description that opens the setup assistant as its first
 * message. Shown to owners and admins when the workspace has a chat model.
 */
const props = withDefaults(
  defineProps<{
    chat: ModelProvider;
    /** Whether Start setup is the page's main action; a draft to continue takes that place. */
    primary?: boolean;
  }>(),
  { primary: true },
);

const { t } = useI18n();
const router = useRouter();
const id = useId();

const disclosure = computed(() => {
  let host = props.chat.base_url;
  try {
    host = new URL(props.chat.base_url).host;
  } catch {
    // Not a URL: show it as stored.
  }
  return t('assistant.disclosure', { model: props.chat.model, host });
});

const description = ref('');
const missing = ref(false);
const field = ref<HTMLTextAreaElement>();

async function start() {
  const text = description.value.trim();
  missing.value = text === '';
  if (missing.value) {
    field.value?.focus();
    return;
  }
  handOverToAssistant(text);
  await router.push({ name: 'setup-assistant' });
}
</script>

<template>
  <form class="describe" novalidate @submit.prevent="start">
    <label :for="`${id}-describe`">{{ t('firstRun.describe.label') }}</label>
    <textarea
      :id="`${id}-describe`"
      ref="field"
      v-model="description"
      rows="4"
      :aria-describedby="`${id}-example${missing ? ` ${id}-missing` : ''}`"
      :aria-invalid="missing || undefined"
      @input="missing = false"
    ></textarea>
    <p :id="`${id}-example`" class="hint">{{ t('firstRun.describe.example') }}</p>
    <p v-if="missing" :id="`${id}-missing`" class="error">
      {{ t('firstRun.describe.missing') }}
    </p>
    <div class="start">
      <MbButton type="submit" :variant="primary ? 'highlight' : 'secondary'">{{
        t('firstRun.describe.start')
      }}</MbButton>
      <p class="hint">{{ disclosure }}</p>
    </div>
  </form>
</template>

<style scoped>
.describe {
  display: grid;
  gap: var(--mb-space-2);
  max-inline-size: 42rem;
  margin-block-end: var(--mb-space-6);
}

.describe label {
  font-weight: 600;
}

.describe textarea {
  display: block;
  box-sizing: border-box;
  inline-size: 100%;
  resize: vertical;
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.start {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
}
</style>
