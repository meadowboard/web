<script setup lang="ts">
import { MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { nextTick, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { offerUndo } from '../undo.ts';
import { useEngine, type Item } from '../workspace/index.ts';

/** Renames `item` from a list, where its title is a link. `reference` names it (WEB-12). */
const props = defineProps<{ item: Item; reference: string }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();
const MAX_TITLE = 500;

const title = ref('');
const error = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

watch(
  open,
  async (isOpen) => {
    if (!isOpen) return;
    title.value = props.item.title;
    error.value = undefined;
    // The whole title is selected, so typing replaces it.
    await nextTick();
    form.value?.querySelector('input')?.select();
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

async function submit() {
  const next = title.value.trim();
  error.value =
    next.length === 0
      ? t('item.error.titleRequired')
      : next.length > MAX_TITLE
        ? t('item.error.titleTooLong', { max: MAX_TITLE })
        : undefined;
  if (error.value) {
    form.value?.querySelector('input')?.focus();
    return;
  }
  open.value = false;
  const before = props.item.title;
  if (next === before) return;
  const id = props.item.id;
  const rename = (value: string, options = {}) =>
    engine.mutate('updateItemFields', { item_id: id, fields: { title: value } }, options);
  const offer = () =>
    offerUndo(t, t('items.rename.done', { title: next }), {
      undo: () => rename(before),
      redo: async () => {
        await rename(next);
        offer();
      },
    });
  await rename(next, base());
  offer();
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('items.rename.title', { reference })"
    :close-label="t('labelDialog.close')"
  >
    <form :id="formId" ref="form" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="title"
        :label="t('items.rename.field')"
        :error="error"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('labelDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('items.rename.save') }}</MbButton>
    </template>
  </MbDialog>
</template>
