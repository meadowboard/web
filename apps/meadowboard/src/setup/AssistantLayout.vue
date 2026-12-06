<script setup lang="ts">
import { MbTabs } from '@meadowboard/ui';
import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * The conversation and the draft side by side when there is room (64rem), and as two tabs
 * below that. The slots stay mounted in the tabs, so switching keeps what is typed.
 */
defineProps<{
  /** The tab list's accessible name. */
  label: string;
  conversationLabel: string;
  draftLabel: string;
}>();

const WIDE_REM = 64;
const root = ref<HTMLElement>();
const wide = ref(false);
const tab = defineModel<'conversation' | 'draft'>('tab', { default: 'conversation' });

function measure(width: number) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  wide.value = width >= WIDE_REM * rem;
}
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!root.value) return;
  measure(root.value.clientWidth);
  if (typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(([entry]) => entry && measure(entry.contentRect.width));
  observer.observe(root.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="root" class="assistant-layout" :data-arrangement="wide ? 'wide' : 'tabs'">
    <div v-if="wide" class="columns">
      <div class="conversation"><slot name="conversation" /></div>
      <div class="draft"><slot name="draft" /></div>
    </div>
    <MbTabs
      v-else
      v-model="tab"
      :label="label"
      :tabs="[
        { id: 'conversation', label: conversationLabel },
        { id: 'draft', label: draftLabel },
      ]"
    >
      <template #conversation><slot name="conversation" /></template>
      <template #draft><slot name="draft" /></template>
    </MbTabs>
  </div>
</template>

<style scoped>
.columns {
  display: grid;
  grid-template-columns: minmax(0, 36rem) minmax(0, 1fr);
  gap: var(--mb-space-8);
  align-items: start;
}

.draft {
  padding-inline-start: var(--mb-space-6);
  border-inline-start: 1px solid var(--mb-color-hairline);
}

.assistant-layout :deep(.mb-tabs__panel) {
  padding-block-start: var(--mb-space-4);
}
</style>
