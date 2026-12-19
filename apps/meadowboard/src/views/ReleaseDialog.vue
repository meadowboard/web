<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Project, type Release } from '../workspace/index.ts';

/** Creates a release in `project`, or edits `release` when given. */
const props = defineProps<{ project: Project; release?: Release }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();

/** The createRelease and updateRelease specs allow 1–100 characters. */
const MAX_NAME = 100;

const name = ref('');
const startsOn = ref('');
const targetOn = ref('');
const nameError = ref<string>();
const targetError = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.release?.name ?? '';
  startsOn.value = props.release?.starts_on ?? '';
  targetOn.value = props.release?.target_on ?? '';
  nameError.value = targetError.value = undefined;
});

/** Dates are optional; an empty field means none. */
const day = (value: string) => value || null;

async function submit() {
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('releaseDialog.error.nameRequired')
      : newName.length > MAX_NAME
        ? t('releaseDialog.error.nameTooLong', { max: MAX_NAME })
        : undefined;
  targetError.value =
    startsOn.value && targetOn.value && targetOn.value < startsOn.value
      ? t('releaseDialog.error.targetBeforeStart')
      : undefined;
  if (nameError.value || targetError.value) {
    const inputs = form.value?.querySelectorAll('input');
    (nameError.value ? inputs?.[0] : inputs?.[2])?.focus();
    return;
  }
  if (props.release) {
    const fields: Record<string, unknown> = {};
    if (newName !== props.release.name) fields.name = newName;
    if (day(startsOn.value) !== props.release.starts_on) fields.starts_on = day(startsOn.value);
    if (day(targetOn.value) !== props.release.target_on) fields.target_on = day(targetOn.value);
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateRelease', { release_id: props.release.id, fields });
    }
    announce(t('releaseDialog.saved', { name: newName }));
  } else {
    await engine.mutate('createRelease', {
      release_id: uuidv7(),
      project_id: props.project.id,
      name: newName,
      starts_on: day(startsOn.value),
      target_on: day(targetOn.value),
    });
    announce(t('releaseDialog.created', { name: newName }));
  }
  open.value = false;
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="
      release ? t('releaseDialog.editTitle', { name: release.name }) : t('releaseDialog.newTitle')
    "
    :close-label="t('releaseDialog.close')"
  >
    <form :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('releaseDialog.field.name')"
        :description="t('releaseDialog.field.nameHelp')"
        :error="nameError"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <div class="dates">
        <MbTextField v-model="startsOn" type="date" :label="t('releaseDialog.field.startsOn')" />
        <MbTextField
          v-model="targetOn"
          type="date"
          :label="t('releaseDialog.field.targetOn')"
          :description="t('releaseDialog.field.targetOnHelp')"
          :error="targetError"
        />
      </div>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('releaseDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{
        release ? t('releaseDialog.save') : t('releaseDialog.create')
      }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.dates {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
  gap: var(--mb-space-4);
}
</style>
