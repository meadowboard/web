<script setup lang="ts">
import { MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { nextTick, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { offerUndo } from '../undo.ts';
import { useEngine, type Item } from '../workspace/index.ts';
import { formatDay } from './releases.ts';

/** Sets or clears the due date of `item` from a list. `reference` names it (WEB-12). */
const props = defineProps<{ item: Item; reference: string }>();
const open = defineModel<boolean>('open', { required: true });

const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();

const day = ref('');
const error = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

watch(
  open,
  async (isOpen) => {
    if (!isOpen) return;
    day.value = props.item.due_on ?? '';
    error.value = undefined;
    await nextTick();
    form.value?.querySelector('input')?.focus();
  },
  { immediate: true },
);

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

const message = (value: string | null) =>
  value ? t('item.dueSet', { day: formatDay(i18n, value) }) : t('item.dueCleared');

async function save(value: string | null) {
  const start = props.item.start_on ?? null;
  if (value && start && value < start) {
    error.value = t('item.dueBeforeStart');
    form.value?.querySelector('input')?.focus();
    return;
  }
  open.value = false;
  const before = props.item.due_on ?? null;
  if (value === before) return;
  const id = props.item.id;
  const setDue = (due: string | null, options = {}) =>
    engine.mutate('updateItemFields', { item_id: id, fields: { due_on: due } }, options);
  const offer = () =>
    offerUndo(t, message(value), {
      undo: () => setDue(before),
      redo: async () => {
        await setDue(value);
        offer();
      },
    });
  await setDue(value, base());
  offer();
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('items.due.title', { reference })"
    :close-label="t('labelDialog.close')"
  >
    <form :id="formId" ref="form" novalidate @submit.prevent="save(day || null)">
      <MbTextField v-model="day" type="date" :label="t('items.due.field')" :error="error" />
    </form>
    <template #actions>
      <MbButton v-if="item.due_on" variant="quiet" @click="save(null)">{{
        t('items.due.clear')
      }}</MbButton>
      <MbButton variant="secondary" @click="open = false">{{ t('labelDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('items.due.save') }}</MbButton>
    </template>
  </MbDialog>
</template>
