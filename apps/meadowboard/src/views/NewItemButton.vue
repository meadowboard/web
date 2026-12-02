<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Project } from '../workspace/index.ts';

const props = defineProps<{ project: Project }>();
const { t } = useI18n();
const engine = useEngine();

/** The createItem spec allows 1–500 characters after trimming. */
const MAX_TITLE = 500;

const open = ref(false);
const title = ref('');
const error = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

function start() {
  title.value = '';
  error.value = undefined;
  open.value = true;
}

function validate(value: string): string | undefined {
  if (value.length === 0) return t('newItem.error.required');
  if (value.length > MAX_TITLE) return t('newItem.error.tooLong', { max: MAX_TITLE });
  return undefined;
}

async function submit() {
  const value = title.value.trim();
  error.value = validate(value);
  if (error.value) {
    // Focus the field so the error, which it references, is read out.
    form.value?.querySelector('input')?.focus();
    return;
  }
  await engine.mutate('createItem', {
    item_id: uuidv7(),
    project_id: props.project.id,
    title: value,
  });
  open.value = false;
  announce(t('newItem.created', { title: value }));
}
</script>

<template>
  <MbButton @click="start">{{ t('newItem.button') }}</MbButton>
  <MbDialog
    v-model:open="open"
    :title="t('newItem.title', { project: project.name })"
    :close-label="t('newItem.close')"
  >
    <form :id="formId" ref="form" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="title"
        :label="t('newItem.field.title')"
        :error="error"
        required
        autocomplete="off"
      />
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('newItem.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('newItem.submit') }}</MbButton>
    </template>
  </MbDialog>
</template>
