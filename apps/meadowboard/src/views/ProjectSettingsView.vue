<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, ref } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useEngine, useRecords, type Label, type Project } from '../workspace/index.ts';
import LabelDialog from './LabelDialog.vue';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';

const props = defineProps<{ projectKey: string }>();
const { t } = useI18n();
const engine = useEngine();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const { byProject } = useItemLabels();
const labels = computed(() => byProject(project.value?.id));
const archived = computed(() => Boolean(project.value?.archived_at));

usePageTitle(() =>
  project.value ? t('settings.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const section = ref<HTMLElement>();
const editing = ref(false);
const editingLabel = ref<Label>();
const deleting = ref<Label>();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (open) => {
    if (!open) deleting.value = undefined;
  },
});

function startCreate() {
  editingLabel.value = undefined;
  editing.value = true;
}

function startEdit(label: Label) {
  editingLabel.value = label;
  editing.value = true;
}

async function deleteLabel() {
  const label = deleting.value;
  if (!label) return;
  const index = labels.value.findIndex((l) => l.id === label.id);
  deleting.value = undefined;
  await engine.mutate('deleteLabel', { label_id: label.id });
  announce(t('settings.labels.deleted', { name: label.name }));
  // Focus the next label's Edit button, or the New label button when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>('[data-label-edit]');
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? section.value?.querySelector<HTMLElement>('[data-label-new]'))?.focus();
}
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" />
    <section ref="section" class="labels" aria-labelledby="settings-labels">
      <div class="section-head">
        <h2 id="settings-labels">{{ t('settings.labels.heading') }}</h2>
        <MbButton v-if="!archived" data-label-new @click="startCreate">{{
          t('settings.labels.new')
        }}</MbButton>
      </div>
      <p v-if="archived" class="note">{{ t('settings.archivedNote') }}</p>
      <p v-if="labels.length === 0" class="empty">{{ t('settings.labels.empty') }}</p>
      <ul v-else class="list">
        <li v-for="label in labels" :key="label.id" class="label">
          <span class="name">
            <span
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${label.color})` }"
              aria-hidden="true"
            ></span>
            {{ label.name }}
            <span class="color">{{ t(`labels.color.${label.color}`) }}</span>
          </span>
          <span v-if="!archived" class="actions">
            <MbButton variant="secondary" data-label-edit @click="startEdit(label)">
              {{ t('settings.labels.edit') }}
              <span class="mb-visually-hidden">{{ label.name }}</span>
            </MbButton>
            <MbButton variant="secondary" @click="deleting = label">
              {{ t('settings.labels.delete') }}
              <span class="mb-visually-hidden">{{ label.name }}</span>
            </MbButton>
          </span>
        </li>
      </ul>
    </section>
    <LabelDialog v-model:open="editing" :project="project" :label="editingLabel" :labels="labels" />
    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('settings.labels.deleteTitle', { name: deleting?.name ?? '' })"
      :description="t('settings.labels.deleteDescription')"
      :close-label="t('settings.labels.deleteClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleting = undefined">{{
          t('settings.labels.deleteCancel')
        }}</MbButton>
        <MbButton @click="deleteLabel">{{ t('settings.labels.deleteConfirm') }}</MbButton>
      </template>
    </MbDialog>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-3);
}

.section-head h2 {
  margin: 0;
}

.note,
.empty {
  color: var(--mb-color-text-muted);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-border);
}

.label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-border);
}

.name {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  min-inline-size: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
}

.color {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: normal;
}

.actions {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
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
