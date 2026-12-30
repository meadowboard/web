<script setup lang="ts">
import { MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { useCommand } from '../commands.ts';
import { useI18n } from '../i18n/index.ts';
import { MAX_NOTE, useTimer } from './timer.ts';

/** The timer on an item's page: start it, or note what the time goes into and stop it. */
const props = defineProps<{ itemId: string }>();
const { t } = useI18n();
const id = useId();
const { supported, running, note, busy, duration, start, stop, discard } = useTimer();
const here = computed(() => (running.value?.itemId === props.itemId ? running.value : undefined));
const other = computed(() => (here.value ? undefined : running.value));

const focus = async (selector: string) => {
  await nextTick();
  document.getElementById(`${id}-${selector}`)?.focus();
};
async function onStart() {
  if (await start(props.itemId)) await focus('stop');
}
async function onStop() {
  if (await stop()) await focus('start');
}

const confirming = ref(false);
/** Asks first: the time can't be brought back. Under a minute there is nothing to lose. */
function onDiscard() {
  if (here.value && here.value.minutes > 0) confirming.value = true;
  else void discardNow();
}
async function discardNow() {
  confirming.value = false;
  if (await discard()) await focus('start');
}

useCommand({
  id: 'timer.start',
  label: 'timer.start',
  icon: 'play',
  available: () => supported.value && !here.value,
  run: () => void onStart(),
});
</script>

<template>
  <div v-if="here" class="running" role="group" :aria-labelledby="`${id}-label`" data-item-timer>
    <p class="elapsed">
      <span :id="`${id}-label`">{{ t('timer.running') }}</span>
      <strong>{{ duration(here.minutes) }}</strong>
    </p>
    <p v-if="here.tooLong" class="help">{{ t('timer.tooLongHere') }}</p>
    <div v-else class="note">
      <label :for="`${id}-note`">{{ t('worklog.note') }}</label>
      <input
        :id="`${id}-note`"
        v-model="note"
        type="text"
        :maxlength="MAX_NOTE"
        autocomplete="off"
        :aria-describedby="`${id}-note-help`"
        data-timer-note
        @keydown.enter.prevent="!$event.isComposing && onStop()"
      />
      <span :id="`${id}-note-help`" class="help">{{ t('worklog.noteHelp') }}</span>
    </div>
    <div class="actions">
      <MbButton
        variant="secondary"
        v-if="!here.tooLong"
        :id="`${id}-stop`"
        icon="stop"
        size="sm"
        :unavailable="busy"
        data-timer-stop
        @click="onStop"
        >{{ t('timer.stop') }}</MbButton
      >
      <MbButton
        variant="quiet"
        size="sm"
        :unavailable="busy"
        data-timer-discard
        @click="onDiscard"
        >{{ t('timer.discard') }}</MbButton
      >
    </div>
  </div>
  <template v-else-if="supported">
    <MbButton
      :id="`${id}-start`"
      icon="play"
      variant="secondary"
      size="sm"
      :unavailable="busy"
      :aria-describedby="other ? `${id}-other` : undefined"
      data-timer-start
      @click="onStart"
      >{{ t('timer.start') }}</MbButton
    >
    <p v-if="other" :id="`${id}-other`" class="help other">
      {{ t('timer.onOther', { item: other.reference ?? t('timer.otherItem') }) }}
    </p>
  </template>
  <MbDialog
    v-model:open="confirming"
    :title="t('timer.discardTitle')"
    :description="t('timer.discardHelp', { duration: duration(here?.minutes ?? 0) })"
    :close-label="t('timer.keep')"
  >
    <template #actions>
      <MbButton variant="secondary" autofocus @click="confirming = false">{{
        t('timer.keep')
      }}</MbButton>
      <MbButton variant="danger" data-timer-discard-confirm @click="discardNow">{{
        t('timer.discardConfirm')
      }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.running {
  display: flex;
  flex-direction: column;
  flex-basis: 100%;
  gap: var(--mb-space-2);
  padding: var(--mb-space-3);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-accent-soft);
  font-size: var(--mb-font-size-sm);
}

.elapsed {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 var(--mb-space-2);
  margin: 0;
}

.elapsed strong {
  font-variant-numeric: tabular-nums;
}

.note {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.note input {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font-size: max(1rem, 16px);
}

.note input:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.other {
  flex-basis: 100%;
  order: 1;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}
</style>
