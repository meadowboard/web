<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { nextTick, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import {
  useEngine,
  useRecords,
  type Item,
  type Project,
  type Release,
  type Status,
} from '../workspace/index.ts';
import { draftReleaseNotes } from './release-notes-draft.ts';

/** Creates a release in `project`, or edits `release` when given. */
const props = defineProps<{ project: Project; release?: Release }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();

/** The createRelease and updateRelease specs allow 1–100 characters. */
const MAX_NAME = 100;
/** And at most 20000 characters of notes. */
const MAX_NOTES = 20000;

const name = ref('');
const startsOn = ref('');
const targetOn = ref('');
const nameError = ref<string>();
const targetError = ref<string>();
const notes = ref('');
const notesError = ref<string>();
const notesField = ref<HTMLTextAreaElement>();
const form = ref<HTMLFormElement>();
const formId = useId();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.release?.name ?? '';
  startsOn.value = props.release?.starts_on ?? '';
  targetOn.value = props.release?.target_on ?? '';
  notes.value = props.release?.description_md ?? '';
  nameError.value = targetError.value = notesError.value = undefined;
});

// A draft of the notes from the release's finished items, added after what is already there.
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
async function draftNotes() {
  if (!props.release) return;
  const text = draftReleaseNotes({
    project: props.project,
    release: props.release,
    items: items.value,
    statuses: statuses.value,
  });
  if (!text) {
    announce(t('releaseDialog.notesDraft.nothing'));
    return;
  }
  notes.value = notes.value.trim() ? `${notes.value.trimEnd()}\n\n${text}` : text;
  notesError.value = undefined;
  announce(t('releaseDialog.notesDraft.filled'));
  await nextTick();
  notesField.value?.focus();
}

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
  notesError.value =
    notes.value.length > MAX_NOTES
      ? t('releaseDialog.error.notesTooLong', { max: MAX_NOTES })
      : undefined;
  if (nameError.value || targetError.value || notesError.value) {
    const inputs = form.value?.querySelectorAll('input');
    if (nameError.value) inputs?.[0]?.focus();
    else if (targetError.value) inputs?.[2]?.focus();
    else notesField.value?.focus();
    return;
  }
  if (props.release) {
    const fields: Record<string, unknown> = {};
    if (newName !== props.release.name) fields.name = newName;
    if (day(startsOn.value) !== props.release.starts_on) fields.starts_on = day(startsOn.value);
    if (day(targetOn.value) !== props.release.target_on) fields.target_on = day(targetOn.value);
    if (notes.value !== (props.release.description_md ?? '')) fields.description_md = notes.value;
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateRelease', { release_id: props.release.id, fields });
    }
    announce(t('releaseDialog.saved', { name: newName }));
  } else {
    await engine.mutate('createRelease', {
      release_id: uuidv7(),
      project_id: props.project.id,
      name: newName,
      ...(notes.value.trim() ? { description_md: notes.value } : {}),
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
      <div class="field">
        <label :for="`${formId}-notes`">{{ t('releaseDialog.field.notes') }}</label>
        <textarea
          :id="`${formId}-notes`"
          ref="notesField"
          v-model="notes"
          rows="6"
          :aria-invalid="notesError ? 'true' : undefined"
          :aria-describedby="notesError ? `${formId}-notes-error` : undefined"
          data-release-notes
        ></textarea>
        <p v-if="notesError" :id="`${formId}-notes-error`" class="error">{{ notesError }}</p>
        <p v-if="release" class="draft">
          <MbButton variant="secondary" size="sm" data-release-notes-draft @click="draftNotes">{{
            t('releaseDialog.notesDraft')
          }}</MbButton>
        </p>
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
.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

.field textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: 8rem;
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font: inherit;
  font-size: max(1rem, 16px);
  resize: vertical;
}

.field textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.field textarea[aria-invalid='true'] {
  border-color: var(--mb-color-danger);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.draft {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
}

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
