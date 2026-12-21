<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  deleteItemTemplate,
  MAX_TEMPLATES,
  readItemTemplates,
  type ItemTemplate,
} from '../connection/item-templates.ts';
import { useI18n } from '../i18n/index.ts';
import type { Project } from '../workspace/index.ts';
import TemplateDialog from './TemplateDialog.vue';

/**
 * A project's item templates: starting points the new item dialog offers. Templates are not
 * synced, so they are read from the server; without one, the section says so.
 */
const props = defineProps<{ project: Project; readOnly?: boolean }>();
const { t } = useI18n();
const headingId = useId();
const account = useAccount();

const load = ref<'loading' | 'ready' | 'unreachable'>('loading');
const templates = ref<ItemTemplate[]>([]);
const section = ref<HTMLElement>();

async function refresh() {
  const projectId = props.project.id;
  const answer = account ? await readItemTemplates(projectId) : undefined;
  if (projectId !== props.project.id) return;
  load.value = answer ? 'ready' : 'unreachable';
  templates.value = answer ?? [];
}
watch(() => props.project.id, refresh, { immediate: true });

const editing = ref(false);
const editingTemplate = ref<ItemTemplate>();
function startCreate() {
  editingTemplate.value = undefined;
  editing.value = true;
}

const rowActions = computed(() => [
  { id: 'edit', label: t('settings.templates.edit') },
  { id: 'delete', label: t('settings.templates.delete'), icon: 'trash' as const, danger: true },
]);

function act(template: ItemTemplate, action: string) {
  if (action === 'edit') {
    editingTemplate.value = template;
    editing.value = true;
  } else if (action === 'delete') deleting.value = template;
}

/** A short line on what a template sets, so people can tell templates apart. */
function summary(template: ItemTemplate): string {
  const parts: string[] = [];
  if (template.title) parts.push(t('settings.templates.startsWith', { title: template.title }));
  if (template.label_ids.length > 0)
    parts.push(t('settings.templates.labels', { count: template.label_ids.length }));
  return parts.join(' · ');
}

const deleting = ref<ItemTemplate>();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (value) => {
    if (!value) deleting.value = undefined;
  },
});
const problem = ref<string>();

async function confirmDelete() {
  const template = deleting.value;
  if (!template) return;
  const index = templates.value.indexOf(template);
  deleting.value = undefined;
  const result = await deleteItemTemplate(template.id);
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'templateDialog.error.unreachable'
        : 'settings.templates.deleteFailed',
    );
    return;
  }
  problem.value = undefined;
  announce(t('settings.templates.deleted', { name: template.name }));
  await refresh();
  // Focus the next template's More button, or New template when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>(
    '[data-template-actions] [aria-haspopup="menu"]',
  );
  (
    buttons?.[Math.min(index, buttons.length - 1)] ??
    section.value?.querySelector<HTMLElement>('[data-template-new]')
  )?.focus();
}
</script>

<template>
  <section ref="section" class="templates" :aria-labelledby="headingId">
    <div class="section-head">
      <h2 :id="headingId">{{ t('settings.templates.heading') }}</h2>
      <MbButton
        v-if="!readOnly && load === 'ready' && templates.length < MAX_TEMPLATES"
        variant="secondary"
        data-template-new
        @click="startCreate"
        >{{ t('settings.templates.new') }}</MbButton
      >
    </div>
    <p class="help">{{ t('settings.templates.help') }}</p>
    <p v-if="load === 'unreachable'" class="empty">
      {{ t(account ? 'settings.templates.unreachable' : 'settings.templates.signedOut') }}
    </p>
    <p v-else-if="load === 'ready' && templates.length === 0" class="empty">
      {{ t('settings.templates.empty') }}
    </p>
    <ul v-else-if="load === 'ready'" class="list">
      <li v-for="template in templates" :key="template.id" class="template">
        <span class="summary">
          <span class="name">{{ template.name }}</span>
          <span v-if="summary(template)" class="details">{{ summary(template) }}</span>
        </span>
        <MbMenuButton
          v-if="!readOnly"
          :items="rowActions"
          variant="quiet"
          align="end"
          data-template-actions
          @select="(action: string) => act(template, action)"
        >
          <MbIcon name="more" />
          <span class="mb-visually-hidden">{{
            t('settings.templates.actionsLabel', { name: template.name })
          }}</span>
        </MbMenuButton>
      </li>
    </ul>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <TemplateDialog
      v-if="load === 'ready'"
      v-model:open="editing"
      :project="project"
      :template="editingTemplate"
      :templates="templates"
      @saved="refresh"
    />
    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('settings.templates.deleteTitle', { name: deleting?.name ?? '' })"
      :description="t('settings.templates.deleteDescription')"
      :close-label="t('templateDialog.close')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleting = undefined">{{
          t('settings.templates.deleteCancel')
        }}</MbButton>
        <MbButton variant="danger" @click="confirmDelete">{{
          t('settings.templates.deleteConfirm')
        }}</MbButton>
      </template>
    </MbDialog>
  </section>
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

.help,
.empty,
.details {
  color: var(--mb-color-text-muted);
}

.help {
  max-inline-size: 40rem;
  margin-block: 0 var(--mb-space-3);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-border);
}

.template {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-border);
}

.summary {
  display: flex;
  flex: 1 1 12rem;
  flex-direction: column;
  min-inline-size: 0;
}

.name {
  overflow-wrap: anywhere;
  font-weight: 600;
}

.details {
  overflow-wrap: anywhere;
  font-size: var(--mb-font-size-sm);
}

.problem {
  margin: var(--mb-space-2) 0 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
}
</style>
