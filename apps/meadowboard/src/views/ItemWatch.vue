<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { ref, useId, watch } from 'vue';
import { readWatching, submitWatch } from '../connection/watch.ts';
import { useI18n } from '../i18n/index.ts';

/**
 * Watch or stop watching an item, to be notified about its comments and status changes.
 * Shown once the server has said whether the person watches it.
 */
const props = defineProps<{ itemId: string }>();
const { t } = useI18n();
const id = useId();

const watching = ref<boolean>();
const busy = ref(false);
const problem = ref<string>();

watch(
  () => props.itemId,
  async (itemId) => {
    watching.value = undefined;
    problem.value = undefined;
    const answer = await readWatching(itemId);
    // The page may have moved on to another item meanwhile.
    if (itemId === props.itemId) watching.value = answer;
  },
  { immediate: true },
);

async function toggle(next: boolean) {
  if (busy.value) return;
  busy.value = true;
  problem.value = undefined;
  const result = await submitWatch(props.itemId, next);
  busy.value = false;
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'problem.unreachable' ? 'item.watch.unreachable' : 'item.watch.failed',
    );
    return;
  }
  watching.value = next;
  announce(t(next ? 'item.watch.on' : 'item.watch.off'));
}
</script>

<template>
  <div v-if="watching !== undefined" class="watch">
    <MbButton
      variant="secondary"
      :pressed="watching"
      :aria-describedby="`${id}-help`"
      @update:pressed="toggle"
    >
      {{ t('item.watch.button') }}
    </MbButton>
    <p :id="`${id}-help`" class="help">
      {{ t(watching ? 'item.watch.helpOn' : 'item.watch.helpOff') }}
    </p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </div>
</template>

<style scoped>
.watch {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-1);
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}
</style>
