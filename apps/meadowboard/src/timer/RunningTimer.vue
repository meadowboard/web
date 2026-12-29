<script setup lang="ts">
import { MbIcon, MbIconButton } from '@meadowboard/ui';
import { nextTick } from 'vue';
import { RouterLink } from 'vue-router';
import { useCommand } from '../commands.ts';
import { useI18n } from '../i18n/index.ts';
import { useTimer } from './timer.ts';

/** The running timer on every page: which item it is on, for how long, and Stop. */
const { t } = useI18n();
const { running, busy, duration, stop } = useTimer();

async function onStop(event?: MouseEvent) {
  const button = event?.currentTarget;
  const focused = button instanceof HTMLElement && button.contains(document.activeElement);
  if (!(await stop()) || !focused) return;
  // The button is gone with the timer, so focus moves on to the page.
  await nextTick();
  document.getElementById('main')?.focus();
}

useCommand({
  id: 'timer.stop',
  label: 'timer.stop',
  icon: 'stop',
  available: () => running.value !== undefined && !running.value.tooLong,
  run: () => void onStop(),
});
</script>

<template>
  <div
    v-if="running"
    class="running-timer"
    role="group"
    :aria-label="t('timer.shell')"
    data-running-timer
  >
    <component
      :is="running.project ? RouterLink : 'span'"
      class="where"
      v-bind="
        running.project
          ? {
              to: {
                name: 'item',
                params: { projectKey: running.project.key, itemId: running.itemId },
              },
            }
          : {}
      "
    >
      <MbIcon name="clock" />
      <template v-if="running.reference">
        <span class="reference" translate="no" aria-hidden="true">{{ running.reference }}</span>
        <span class="mb-visually-hidden">{{
          t('timer.onItem', {
            item: running.reference,
            title: running.item?.title ?? '',
            duration: duration(running.minutes),
          })
        }}</span>
      </template>
      <span v-else class="reference">{{ t('timer.running') }}</span>
      <span class="elapsed" :aria-hidden="running.reference ? 'true' : undefined">{{
        duration(running.minutes)
      }}</span>
    </component>
    <MbIconButton
      v-if="!running.tooLong"
      icon="stop"
      size="sm"
      :label="t('timer.stop')"
      :unavailable="busy"
      @click="onStop"
    />
  </div>
</template>

<style scoped>
.running-timer {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
  padding-inline: var(--mb-space-2) var(--mb-space-1);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-accent-soft);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
}

.where {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--mb-space-2);
  min-inline-size: 0;
  min-block-size: var(--mb-control-md);
  color: inherit;
  text-decoration: none;
}

@media (hover: hover) {
  a.where:hover .reference {
    text-decoration: underline;
  }
}

.reference {
  font-weight: 600;
  white-space: nowrap;
}

.elapsed {
  margin-inline-start: auto;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* In the phone's top bar the timer gets a line of its own. */
@media (width < 40rem) {
  .running-timer {
    flex-basis: 100%;
    order: 1;
  }
}
</style>
