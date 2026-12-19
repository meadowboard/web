<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Cycle, type Project } from '../workspace/index.ts';

/** Creates a cycle in `project`, or edits `cycle` when given. */
const props = defineProps<{ project: Project; cycle?: Cycle }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();

/** The createCycle and updateCycle specs allow 1–100 characters. */
const MAX_NAME = 100;
/** A new cycle lasts two weeks unless changed. */
const DEFAULT_DAYS = 14;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const name = ref('');
const startsOn = ref('');
const endsOn = ref('');
const nameError = ref<string>();
const startError = ref<string>();
const endError = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

/** The local calendar date `days` from today, as YYYY-MM-DD. */
function localDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.cycle?.name ?? '';
  startsOn.value = props.cycle?.starts_on ?? localDate(0);
  endsOn.value = props.cycle?.ends_on ?? localDate(DEFAULT_DAYS - 1);
  nameError.value = startError.value = endError.value = undefined;
});

async function submit() {
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('cycleDialog.error.nameRequired')
      : newName.length > MAX_NAME
        ? t('cycleDialog.error.nameTooLong', { max: MAX_NAME })
        : undefined;
  startError.value = DATE.test(startsOn.value) ? undefined : t('cycleDialog.error.startRequired');
  endError.value = !DATE.test(endsOn.value)
    ? t('cycleDialog.error.endRequired')
    : !startError.value && endsOn.value < startsOn.value
      ? t('cycleDialog.error.endBeforeStart')
      : undefined;
  const firstInvalid = [nameError, startError, endError].findIndex((e) => e.value);
  if (firstInvalid >= 0) {
    form.value?.querySelectorAll('input')[firstInvalid]?.focus();
    return;
  }
  if (props.cycle) {
    const fields: Record<string, unknown> = {};
    if (newName !== props.cycle.name) fields.name = newName;
    if (startsOn.value !== props.cycle.starts_on) fields.starts_on = startsOn.value;
    if (endsOn.value !== props.cycle.ends_on) fields.ends_on = endsOn.value;
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateCycle', { cycle_id: props.cycle.id, fields });
    }
    announce(t('cycleDialog.saved', { name: newName }));
  } else {
    await engine.mutate('createCycle', {
      cycle_id: uuidv7(),
      project_id: props.project.id,
      name: newName,
      starts_on: startsOn.value,
      ends_on: endsOn.value,
    });
    announce(t('cycleDialog.created', { name: newName }));
  }
  open.value = false;
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="cycle ? t('cycleDialog.editTitle', { name: cycle.name }) : t('cycleDialog.newTitle')"
    :close-label="t('cycleDialog.close')"
  >
    <form :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('cycleDialog.field.name')"
        :error="nameError"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <div class="dates">
        <MbTextField
          v-model="startsOn"
          type="date"
          :label="t('cycleDialog.field.startsOn')"
          :error="startError"
          required
        />
        <MbTextField
          v-model="endsOn"
          type="date"
          :label="t('cycleDialog.field.endsOn')"
          :description="t('cycleDialog.field.endsOnHelp')"
          :error="endError"
          required
        />
      </div>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('cycleDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{
        cycle ? t('cycleDialog.save') : t('cycleDialog.create')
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
