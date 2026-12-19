<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Project, type SavedView } from '../workspace/index.ts';
import {
  filterFromQuery,
  groupingFromQuery,
  layoutOfRoute,
  orderFromQuery,
  propertiesFromQuery,
  useFieldTypes,
} from './saved-views.ts';

/**
 * Saves what the page shows (its layout, the bar's filters and the order) as a new view of
 * `project`, or renames and shares `view` when given.
 */
const props = defineProps<{ project: Project; view?: SavedView }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();
const route = useRoute();
const fieldTypes = useFieldTypes(() => props.project);
const router = useRouter();

/** The createView and updateView specs allow 1–100 characters. */
const MAX_NAME = 100;

const name = ref('');
const shared = ref(false);
const nameError = ref<string>();
const nameField = ref<HTMLElement>();
const formId = useId();
const sharedId = useId();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.view?.name ?? '';
  shared.value = props.view?.shared ?? false;
  nameError.value = undefined;
});

async function submit() {
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('savedViews.error.nameRequired')
      : newName.length > MAX_NAME
        ? t('savedViews.error.nameTooLong', { max: MAX_NAME })
        : undefined;
  if (nameError.value) {
    nameField.value?.querySelector('input')?.focus();
    return;
  }
  if (props.view) {
    const fields: Record<string, unknown> = {};
    if (newName !== props.view.name) fields.name = newName;
    if (shared.value !== props.view.shared) fields.shared = shared.value;
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateView', { view_id: props.view.id, fields });
    }
    announce(t('savedViews.saved', { name: newName }));
    open.value = false;
    return;
  }
  const viewId = uuidv7();
  await engine.mutate('createView', {
    view_id: viewId,
    scope: { kind: 'project', id: props.project.id },
    name: newName,
    shared: shared.value,
    layout: layoutOfRoute(route.name),
    filter: filterFromQuery(route.query, fieldTypes.value),
    order_by: orderFromQuery(route.query),
    ...groupingFromQuery(layoutOfRoute(route.name), route.query),
    ...propertiesFromQuery(layoutOfRoute(route.name), route.query),
  });
  open.value = false;
  // The title search is not part of a view, so it is left behind.
  const { q: _search, ...rest } = route.query;
  const query = { ...rest, view: viewId };
  // The Backlog is a list in rank order; the view opens as a list.
  await router.replace({ name: route.name === 'backlog' ? 'project' : route.name!, query });
  announce(t('savedViews.created', { name: newName }));
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="view ? t('savedViews.editTitle', { name: view.name }) : t('savedViews.newTitle')"
    :description="view ? undefined : t('savedViews.newDescription')"
    :close-label="t('savedViews.close')"
  >
    <form :id="formId" class="fields" novalidate @submit.prevent="submit">
      <div ref="nameField">
        <MbTextField
          v-model="name"
          :label="t('savedViews.field.name')"
          :error="nameError"
          required
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="done"
        />
      </div>
      <div class="check">
        <input :id="sharedId" v-model="shared" type="checkbox" />
        <label :for="sharedId">
          {{ t('savedViews.field.shared') }}
          <span class="hint">{{ t('savedViews.field.sharedHelp') }}</span>
        </label>
      </div>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('savedViews.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{
        view ? t('savedViews.save') : t('savedViews.create')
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

.check {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
}

.check input {
  flex: none;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0.125rem 0 0;
  accent-color: var(--mb-color-accent);
}

.check label {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.hint {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
