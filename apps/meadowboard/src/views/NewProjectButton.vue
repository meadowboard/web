<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Project, type ProjectMethod } from '../workspace/index.ts';
import ProjectMethodField from './ProjectMethodField.vue';

const { t } = useI18n();
const engine = useEngine();
const projects = useRecords<Project>('project');

/** From the createProject spec: 2–10 upper-case letters or digits, starting with a letter. */
const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;
const MAX_NAME = 200;

const open = ref(false);
const name = ref('');
const key = ref('');
/** Relay is preselected; the other methods are always offered. */
const method = ref<ProjectMethod>('relay');
const nameError = ref<string>();
const keyError = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

function start() {
  name.value = '';
  key.value = '';
  method.value = 'relay';
  nameError.value = undefined;
  keyError.value = undefined;
  open.value = true;
}

async function submit() {
  const newName = name.value.trim();
  const newKey = key.value.trim().toUpperCase();
  nameError.value =
    newName.length === 0
      ? t('newProject.error.nameRequired')
      : newName.length > MAX_NAME
        ? t('newProject.error.nameTooLong', { max: MAX_NAME })
        : undefined;
  keyError.value = !KEY_PATTERN.test(newKey)
    ? t('newProject.error.keyInvalid')
    : // Archived projects keep their keys too.
      projects.value.some((p) => p.key === newKey)
      ? t('newProject.error.keyTaken', { key: newKey })
      : undefined;
  if (nameError.value || keyError.value) {
    // Focus the first invalid field, so its error is read out.
    form.value?.querySelectorAll('input')[nameError.value ? 0 : 1]?.focus();
    return;
  }
  await engine.mutate('createProject', {
    project_id: uuidv7(),
    key: newKey,
    name: newName,
    method: method.value,
  });
  open.value = false;
  announce(t('newProject.created', { name: newName }));
}
</script>

<template>
  <MbButton variant="highlight" @click="start">
    <MbIcon name="plus" />
    {{ t('newProject.button') }}
  </MbButton>
  <MbDialog v-model:open="open" :title="t('newProject.title')" :close-label="t('newProject.close')">
    <form :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('newProject.field.name')"
        :error="nameError"
        required
        autocomplete="off"
        autocapitalize="words"
        enterkeyhint="done"
      />
      <MbTextField
        v-model="key"
        :label="t('newProject.field.key')"
        :description="t('newProject.field.keyHelp')"
        :error="keyError"
        required
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        translate="no"
        enterkeyhint="done"
      />
      <ProjectMethodField v-model="method" :description="t('newProject.field.methodHelp')" />
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('newProject.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('newProject.submit') }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}
</style>
