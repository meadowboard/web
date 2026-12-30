<script setup lang="ts">
import { MbHelpTip } from '@meadowboard/ui';
import { useI18n } from '../i18n/index.ts';

/**
 * The heading row of a top-level page: its name, an optional explanation behind a help button,
 * and the page's main action (the default slot) at the end.
 */
defineProps<{
  heading: string;
  /** What the page is for, only when its name and content don't say it. */
  help?: string;
}>();

const { t } = useI18n();
</script>

<template>
  <div class="page-heading">
    <h1 tabindex="-1">{{ heading }}</h1>
    <MbHelpTip v-if="help" :label="t('help.about', { topic: heading })" :text="help" />
    <div v-if="$slots.default" class="actions"><slot /></div>
  </div>
</template>

<style scoped>
.page-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block-end: var(--mb-space-5);
}

.page-heading h1 {
  min-inline-size: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
}

/* On a phone the action often wraps below the heading, where it lines up with the text. */
@media (width >= 40rem) {
  .actions {
    margin-inline-start: auto;
  }
}
</style>
