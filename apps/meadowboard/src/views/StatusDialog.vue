<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Project, type Status, type StatusCategory } from '../workspace/index.ts';
import { STATUS_CATEGORIES } from './status-categories.ts';
import { statusName } from './status-name.ts';

/** Creates a status in `project`, or edits `status` when given. */
const props = defineProps<{ project: Project; status?: Status; statuses: Status[] }>();
const open = defineModel<boolean>('open', { required: true });

const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();

const MAX_NAME = 100;
/** The largest limit a status can have (specs/mutations/createStatus.md). */
const MAX_LIMIT = 999;

const name = ref('');
const category = ref<StatusCategory>('todo');
const limit = ref('');
const nameError = ref<string>();
const limitError = ref<string>();
const categoryError = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();
const categoryId = useId();

const currentName = computed(() => (props.status ? statusName(i18n, props.status) : ''));

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = currentName.value;
  category.value = props.status?.category ?? 'todo';
  limit.value = props.status?.wip_limit != null ? String(props.status.wip_limit) : '';
  nameError.value = undefined;
  limitError.value = undefined;
  categoryError.value = undefined;
});

async function submit() {
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('statusDialog.error.required')
      : newName.length > MAX_NAME
        ? t('statusDialog.error.tooLong', { max: MAX_NAME })
        : props.statuses.some(
              (other) => other.id !== props.status?.id && statusName(i18n, other) === newName,
            )
          ? t('statusDialog.error.taken', { name: newName })
          : undefined;
  // Every project keeps at least one status in each category.
  const old = props.status?.category;
  categoryError.value =
    old &&
    old !== category.value &&
    !props.statuses.some((s) => s.id !== props.status?.id && s.category === old)
      ? t('statusDialog.error.lastInCategory', { category: t(`statusCategory.${old}`) })
      : undefined;
  // An empty limit means no limit; otherwise a whole number from 1 to MAX_LIMIT.
  const limitText = limit.value.trim();
  const newLimit = limitText === '' ? null : Number(limitText);
  limitError.value =
    newLimit !== null && (!/^\d+$/.test(limitText) || newLimit < 1 || newLimit > MAX_LIMIT)
      ? t('statusDialog.error.limit', { max: MAX_LIMIT })
      : undefined;
  if (nameError.value || categoryError.value || limitError.value) {
    const invalid = nameError.value
      ? 'input'
      : categoryError.value
        ? 'select'
        : '[data-field="limit"]';
    form.value?.querySelector<HTMLElement>(invalid)?.focus();
    return;
  }
  if (props.status) {
    const fields: Record<string, unknown> = {};
    if (newName !== currentName.value) fields.name = newName;
    if (category.value !== props.status.category) fields.category = category.value;
    if (newLimit !== (props.status.wip_limit ?? null)) fields.wip_limit = newLimit;
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateStatus', { status_id: props.status.id, fields });
    }
    announce(t('statusDialog.saved', { name: newName }));
  } else {
    await engine.mutate('createStatus', {
      status_id: uuidv7(),
      project_id: props.project.id,
      name: newName,
      category: category.value,
      ...(newLimit !== null ? { wip_limit: newLimit } : {}),
    });
    announce(t('statusDialog.created', { name: newName }));
  }
  open.value = false;
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="
      status ? t('statusDialog.editTitle', { name: currentName }) : t('statusDialog.newTitle')
    "
    :close-label="t('statusDialog.close')"
  >
    <form :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('statusDialog.field.name')"
        :error="nameError"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <div class="field">
        <label :for="categoryId">{{ t('statusDialog.field.category') }}</label>
        <p :id="`${categoryId}-help`" class="help">{{ t('statusDialog.field.categoryHelp') }}</p>
        <select
          :id="categoryId"
          v-model="category"
          :aria-describedby="
            categoryError ? `${categoryId}-help ${categoryId}-error` : `${categoryId}-help`
          "
          :aria-invalid="categoryError ? 'true' : undefined"
        >
          <option v-for="option in STATUS_CATEGORIES" :key="option" :value="option">
            {{ t(`statusCategory.${option}`) }}
          </option>
        </select>
        <p v-if="categoryError" :id="`${categoryId}-error`" class="error">{{ categoryError }}</p>
      </div>
      <MbTextField
        v-model="limit"
        data-field="limit"
        :label="t('statusDialog.field.limit')"
        :description="t('statusDialog.field.limitHelp')"
        :error="limitError"
        inputmode="numeric"
        autocomplete="off"
        autocapitalize="off"
        enterkeyhint="done"
      />
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('statusDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{
        status ? t('statusDialog.save') : t('statusDialog.create')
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

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

.field select {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-weight: 600;
}
</style>
