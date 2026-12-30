<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { nextTick, ref } from 'vue';
import { useI18n } from '../i18n/index.ts';

/**
 * The button after a capped list (see `useShowMore`). It must follow the list directly: once
 * the next entries are shown, focus moves to the first of them, so reading goes on there.
 */
defineProps<{ count: number }>();
const emit = defineEmits<{ more: [] }>();
const { t } = useI18n();
const root = ref<HTMLElement>();

async function showMore() {
  const list = root.value?.previousElementSibling;
  const before = list?.children.length ?? 0;
  emit('more');
  await nextTick();
  list?.children[before]?.querySelector<HTMLElement>('a[href], [tabindex="-1"]')?.focus();
}
</script>

<template>
  <div v-if="count > 0" ref="root" class="show-more">
    <MbButton variant="secondary" size="sm" @click="showMore">{{
      t('list.showMore', { count })
    }}</MbButton>
  </div>
</template>

<style scoped>
.show-more {
  padding-block: var(--mb-space-2);
}
</style>
