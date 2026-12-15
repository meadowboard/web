<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { nextTick, onErrorCaptured, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from './i18n/index.ts';
import EmptyState from './views/EmptyState.vue';

/**
 * Catches an error while showing the page in its slot and shows a short message in its place,
 * so the rest of the app (the sidebar, search, New item) keeps working. Going to another page
 * tries again.
 */
const { t } = useI18n();
const route = useRoute();
const failure = ref<string>();
const root = ref<HTMLElement>();

onErrorCaptured((error) => {
  failure.value =
    error instanceof Error
      ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
      : String(error);
  console.error(error);
  announce(t('crash.heading'), { politeness: 'assertive' });
  void nextTick(() => root.value?.querySelector<HTMLElement>('h1')?.focus());
  return false;
});

watch(
  () => route.fullPath,
  () => {
    failure.value = undefined;
  },
);

function reload() {
  location.reload();
}

async function copyDetails() {
  const details = [failure.value, `${location.pathname}${location.search}`, navigator.userAgent]
    .filter(Boolean)
    .join('\n\n');
  try {
    await navigator.clipboard.writeText(details);
    announce(t('crash.copied'));
  } catch {
    announce(t('crash.notCopied'));
  }
}
</script>

<template>
  <div v-if="failure" ref="root" class="crash" data-crash>
    <EmptyState :heading="t('crash.heading')" :level="1">
      {{ t('crash.body') }}
      <template #actions>
        <MbButton variant="secondary" @click="reload">{{ t('crash.reload') }}</MbButton>
        <MbButton variant="quiet" @click="copyDetails">{{ t('crash.copy') }}</MbButton>
      </template>
    </EmptyState>
  </div>
  <slot v-else />
</template>
