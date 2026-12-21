<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import { computed, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Item, type RecurrenceFrequency } from '../workspace/index.ts';

/**
 * The Repeat row under the due date: how often the item comes back. The schedule counts from the
 * due date, so without one the row stays disabled and says why. When a repeating item is done,
 * the server creates the next occurrence.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const { t } = useI18n();
const engine = useEngine();
const id = useId();

const FREQUENCIES: RecurrenceFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];
const MAX_INTERVAL = 99;

const recurrence = computed(() => props.item.recurrence ?? null);
const hasDue = computed(() => !!props.item.due_on);
/** An item that already repeats can still be stopped, even if its due date went away. */
const disabled = computed(() => props.readOnly || (!hasDue.value && !recurrence.value));

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

async function save(frequency: RecurrenceFrequency | null, interval: number) {
  const current = recurrence.value;
  if (!frequency && !current) return;
  if (frequency && current?.frequency === frequency && current.interval === interval) return;
  await engine.mutate(
    'setItemRecurrence',
    { item_id: props.item.id, recurrence: frequency ? { frequency, interval } : null },
    base(),
  );
  announce(frequency ? t('item.repeat.set', { frequency, interval }) : t('item.repeat.cleared'));
}

function setFrequency(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const frequency = FREQUENCIES.find((f) => f === value) ?? null;
  void save(frequency, recurrence.value?.interval ?? 1);
}

function setInterval(event: Event) {
  const input = event.target as HTMLInputElement;
  const current = recurrence.value;
  if (!current) return;
  const interval = Number(input.value);
  if (input.validity.badInput || !Number.isInteger(interval) || interval < 1) {
    input.value = String(current.interval);
    return;
  }
  void save(current.frequency, Math.min(interval, MAX_INTERVAL));
}
</script>

<template>
  <div class="repeat">
    <label :for="`${id}-frequency`">{{ t('item.field.repeat') }}</label>
    <div class="controls">
      <select
        :id="`${id}-frequency`"
        :value="recurrence?.frequency ?? ''"
        :disabled="disabled"
        :aria-describedby="`${id}-hint`"
        @change="setFrequency"
      >
        <option value="">{{ t('item.repeat.none') }}</option>
        <option v-for="frequency in FREQUENCIES" :key="frequency" :value="frequency">
          {{ t('item.repeat.frequency', { frequency }) }}
        </option>
      </select>
      <input
        v-if="recurrence"
        type="number"
        inputmode="numeric"
        min="1"
        :max="MAX_INTERVAL"
        step="1"
        class="interval"
        :value="recurrence.interval"
        :disabled="readOnly"
        :aria-label="t('item.repeat.interval', { frequency: recurrence.frequency })"
        @change="setInterval"
      />
    </div>
    <p :id="`${id}-hint`" class="hint">
      {{ t(hasDue || recurrence ? 'item.repeat.hint' : 'item.repeat.needsDue') }}
    </p>
  </div>
</template>

<style scoped>
/* Laid out like the date rows above it: the label in a narrow column, the field beside it. */
.repeat {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

label {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  overflow-wrap: anywhere;
}

.controls {
  display: flex;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

select,
input {
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: var(--mb-space-2);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-sm);
  background-color: transparent;
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
}

select {
  flex: 1 1 auto;
  min-inline-size: 0;
}

.interval {
  flex: 0 0 4.5rem;
  inline-size: 4.5rem;
}

@media (hover: hover) {
  select:hover:not(:disabled),
  input:hover:not(:disabled) {
    background-color: var(--mb-color-hover);
  }
}

select:focus-visible,
input:focus-visible {
  border-color: var(--mb-color-border);
  background-color: var(--mb-color-raised);
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

@media (forced-colors: active) {
  select,
  input {
    border-color: FieldText;
  }
}

.hint {
  grid-column: 2;
  margin: 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}
</style>
