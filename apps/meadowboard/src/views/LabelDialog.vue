<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Label, type LabelColor, type Project } from '../workspace/index.ts';

/** Creates a label in `project`, or edits `label` when given. */
const props = defineProps<{ project: Project; label?: Label; labels: Label[] }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();

/** The colour tokens of the createLabel spec, in the order they are offered. */
const COLORS: LabelColor[] = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
];
const MAX_NAME = 50;

const name = ref('');
const color = ref<LabelColor>('gray');
const nameError = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();
const colorName = useId();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.label?.name ?? '';
  color.value = props.label?.color ?? 'gray';
  nameError.value = undefined;
});

/** The server compares label names case-insensitively within a project. */
function nameTaken(newName: string): boolean {
  const lower = newName.toLowerCase();
  return props.labels.some(
    (other) => other.id !== props.label?.id && other.name.toLowerCase() === lower,
  );
}

async function submit() {
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('labelDialog.error.required')
      : newName.length > MAX_NAME
        ? t('labelDialog.error.tooLong', { max: MAX_NAME })
        : nameTaken(newName)
          ? t('labelDialog.error.taken', { name: newName })
          : undefined;
  if (nameError.value) {
    form.value?.querySelector('input')?.focus();
    return;
  }
  if (props.label) {
    const fields: Record<string, unknown> = {};
    if (newName !== props.label.name) fields.name = newName;
    if (color.value !== props.label.color) fields.color = color.value;
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateLabel', { label_id: props.label.id, fields });
    }
    announce(t('labelDialog.saved', { name: newName }));
  } else {
    await engine.mutate('createLabel', {
      label_id: uuidv7(),
      project_id: props.project.id,
      name: newName,
      color: color.value,
    });
    announce(t('labelDialog.created', { name: newName }));
  }
  open.value = false;
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="label ? t('labelDialog.editTitle', { name: label.name }) : t('labelDialog.newTitle')"
    :close-label="t('labelDialog.close')"
  >
    <form :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('labelDialog.field.name')"
        :error="nameError"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <fieldset class="colors">
        <legend>{{ t('labelDialog.field.color') }}</legend>
        <label v-for="option in COLORS" :key="option" class="color">
          <input v-model="color" type="radio" :name="colorName" :value="option" />
          <span
            class="swatch"
            :style="{ backgroundColor: `var(--mb-label-${option})` }"
            aria-hidden="true"
          ></span>
          {{ t(`labels.color.${option}`) }}
        </label>
      </fieldset>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('labelDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{
        label ? t('labelDialog.save') : t('labelDialog.create')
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

.colors {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: 0;
  padding: 0;
  border: 0;
}

.colors legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.color {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  cursor: pointer;
}

.color input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.swatch {
  inline-size: 0.875rem;
  block-size: 0.875rem;
  border-radius: 50%;
  flex: none;
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
