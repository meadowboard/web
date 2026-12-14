<script setup lang="ts">
import { announce, MbButton, MbIcon, MbPicker, type PickerOption } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Item } from '../workspace/index.ts';

/**
 * Who can see the item, as two rows of the properties rail: Visibility (everyone in the project,
 * or confidential) opens a picker; Embargo shows the date and opens a small editor below it.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const id = useId();

const PROJECT = 'project';
const CONFIDENTIAL = 'confidential';
const visibility = computed(() => (props.item.confidential ? CONFIDENTIAL : PROJECT));
const options = computed<PickerOption[]>(() => [
  { id: PROJECT, label: t('item.visibility.project') },
  { id: CONFIDENTIAL, label: t('item.field.confidential') },
]);

const formatTime = (iso: string) =>
  i18n.d(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

async function save(confidential: boolean, embargoUntil: string | null): Promise<boolean> {
  const current = props.item;
  if (
    Boolean(current.confidential) === confidential &&
    (current.embargo_until ?? null) === embargoUntil
  )
    return false;
  await engine.mutate(
    'setConfidential',
    { item_id: current.id, confidential, embargo_until: embargoUntil },
    base(),
  );
  return true;
}

async function setVisibility(value: unknown) {
  const confidential = value === CONFIDENTIAL;
  if (!(await save(confidential, props.item.embargo_until ?? null))) return;
  announce(t(confidential ? 'item.confidentialSet' : 'item.confidentialCleared'));
}

/** The embargo as a `datetime-local` value, in the device's time zone. */
const embargoInput = computed(() => {
  const at = props.item.embargo_until;
  if (!at) return '';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
});
const embargoShown = computed(() =>
  props.item.embargo_until ? formatTime(props.item.embargo_until) : t('item.embargo.none'),
);

const editing = ref(false);
const editor = ref<HTMLElement>();
const opener = ref<HTMLElement>();
async function openEditor() {
  editing.value = !editing.value;
  if (!editing.value) return;
  await nextTick();
  editor.value?.querySelector<HTMLInputElement>('input')?.focus();
}
async function closeEditor() {
  editing.value = false;
  await nextTick();
  opener.value?.querySelector<HTMLElement>('button')?.focus();
}

async function setEmbargo(value: string) {
  const date = value ? new Date(value) : null;
  if (date && Number.isNaN(date.getTime())) return;
  const embargoUntil = date ? date.toISOString() : null;
  if (embargoUntil && props.item.embargo_until && embargoInput.value === value) return;
  if (!(await save(Boolean(props.item.confidential), embargoUntil))) return;
  announce(
    embargoUntil
      ? t('item.embargoSet', { date: formatTime(embargoUntil) })
      : t('item.embargoCleared'),
  );
}
async function removeEmbargo() {
  await setEmbargo('');
  await closeEditor();
}
</script>

<template>
  <div class="item-visibility">
    <div class="row">
      <span class="label" aria-hidden="true">{{ t('item.field.visibility') }}</span>
      <MbPicker
        variant="quiet"
        class="value"
        :disabled="readOnly"
        :label="t('item.field.visibility')"
        :options="options"
        :model-value="visibility"
        :filter-placeholder="t('item.picker.find')"
        :empty-text="t('items.filter.noMatches')"
        @update:model-value="setVisibility"
      >
        <MbIcon :name="item.confidential ? 'lock' : 'people'" />
        <span>{{ options.find((o) => o.id === visibility)!.label }}</span>
      </MbPicker>
    </div>
    <p v-if="item.confidential" class="note">{{ t('item.confidentialHelp') }}</p>
    <div ref="opener" class="row">
      <span class="label" aria-hidden="true">{{ t('item.embargo.label') }}</span>
      <MbButton
        variant="quiet"
        class="value embargo-value"
        :disabled="readOnly"
        :aria-expanded="editing ? 'true' : 'false'"
        :aria-controls="editing ? `${id}-editor` : undefined"
        data-embargo-open
        @click="openEditor"
      >
        <MbIcon name="calendar" :class="{ empty: !item.embargo_until }" />
        <span :class="{ empty: !item.embargo_until }" aria-hidden="true">{{ embargoShown }}</span>
        <span class="mb-visually-hidden">{{
          t('item.embargo.button', { value: embargoShown })
        }}</span>
      </MbButton>
    </div>
    <div v-if="editing" :id="`${id}-editor`" ref="editor" class="editor">
      <label :for="`${id}-embargo`">{{ t('item.field.embargo') }}</label>
      <p :id="`${id}-embargo-help`" class="note">{{ t('item.embargoHelp') }}</p>
      <input
        :id="`${id}-embargo`"
        type="datetime-local"
        :value="embargoInput"
        :aria-describedby="`${id}-embargo-help`"
        @change="setEmbargo(($event.target as HTMLInputElement).value)"
        @keydown.esc.prevent="closeEditor"
      />
      <div class="actions">
        <MbButton v-if="item.embargo_until" variant="quiet" @click="removeEmbargo">{{
          t('item.embargo.remove')
        }}</MbButton>
        <MbButton variant="quiet" @click="closeEditor">{{ t('item.embargo.done') }}</MbButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.item-visibility {
  display: flex;
  flex-direction: column;
}

/* The same rows as the other properties: a narrow label column and the value button. */
.row {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.label {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  overflow-wrap: anywhere;
}

.value {
  min-inline-size: 0;
}

.value :deep(.mb-picker__trigger),
.embargo-value {
  justify-content: flex-start;
  inline-size: 100%;
  border-radius: var(--mb-radius-sm);
  text-align: start;
}

/* A value, not an action: it reads like the picker values above it. */
.embargo-value {
  font-weight: inherit;
}

.empty {
  color: var(--mb-color-text-subtle);
}

.note {
  margin-block: 0 var(--mb-space-2);
  margin-inline-start: calc(5.5rem + var(--mb-space-2));
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.editor {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  margin-block: var(--mb-space-1) var(--mb-space-2);
}

.editor label {
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.editor .note {
  margin: 0;
}

.editor input {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
}

.editor input:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}
</style>
