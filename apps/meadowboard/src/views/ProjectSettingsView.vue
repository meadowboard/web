<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbMenuButton, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import ProjectAutomations from '../automations/ProjectAutomations.vue';
import ProjectFields from '../fields/ProjectFields.vue';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useEngine, useRecords, type Label, type Project, type Team } from '../workspace/index.ts';
import LabelDialog from './LabelDialog.vue';
import ProjectAccess from './ProjectAccess.vue';
import ProjectCycles from './ProjectCycles.vue';
import ProjectIcon from './ProjectIcon.vue';
import ProjectImport from './ProjectImport.vue';
import ProjectPlan from './ProjectPlan.vue';
import ProjectStatuses from './ProjectStatuses.vue';
import ProjectTemplates from './ProjectTemplates.vue';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import SectionNav from './SectionNav.vue';

const props = defineProps<{ projectKey: string }>();

// The page's sections, in order, for the navigation beside them.
const SECTIONS = [
  { key: 'details', label: 'settings.details.heading' },
  { key: 'access', label: 'settings.access.heading' },
  { key: 'statuses', label: 'settings.statuses.heading' },
  { key: 'labels', label: 'settings.labels.heading' },
  { key: 'templates', label: 'settings.templates.heading' },
  { key: 'fields', label: 'fields.heading' },
  { key: 'cycles', label: 'settings.cycles.heading' },
  { key: 'automations', label: 'automations.heading' },
  { key: 'import', label: 'settings.import.heading' },
  { key: 'archive', label: 'settings.archive.heading' },
] as const;
type SectionKey = (typeof SECTIONS)[number]['key'];
const anchorId = (key: SectionKey) => `settings-${key}-section`;
const { t } = useI18n();
const engine = useEngine();
const sections = computed(() =>
  SECTIONS.filter((section) => section.key !== 'import' || !archived.value).map((section) => ({
    id: anchorId(section.key),
    label: t(section.label),
  })),
);

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const { byProject } = useItemLabels();
const labels = computed(() => byProject(project.value?.id));
/** Labels outside any group, and groups, with the labels of each group nested under it. */
const topLevel = computed(() =>
  labels.value.filter(
    (label) =>
      !label.parent_label_id || !labels.value.some((other) => other.id === label.parent_label_id),
  ),
);
const childrenOf = (groupId: string) =>
  labels.value.filter((label) => label.parent_label_id === groupId);
/** The labels in the order the list shows them. */
const shown = computed(() => topLevel.value.flatMap((label) => [label, ...childrenOf(label.id)]));
const archived = computed(() => Boolean(project.value?.archived_at));

usePageTitle(() =>
  project.value ? t('settings.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const MAX_NAME = 200;
const name = ref('');
const nameError = ref<string>();
const detailsForm = ref<HTMLFormElement>();
const detailsFormId = useId();

// Fill the name field from the project, and again when another device renames it.
watch(
  () => project.value?.name,
  (current) => {
    name.value = current ?? '';
    nameError.value = undefined;
  },
  { immediate: true },
);

async function saveDetails() {
  const current = project.value;
  if (!current) return;
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('settings.details.error.required')
      : newName.length > MAX_NAME
        ? t('settings.details.error.tooLong', { max: MAX_NAME })
        : undefined;
  if (nameError.value) {
    detailsForm.value?.querySelector('input')?.focus();
    return;
  }
  if (newName !== current.name) {
    await engine.mutate('updateProject', { project_id: current.id, fields: { name: newName } });
  }
  name.value = newName;
  announce(t('settings.details.saved', { name: newName }));
}

const teams = useRecords<Team>('team');
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const sortedTeams = computed(() =>
  [...teams.value].sort((a, b) => collator.compare(a.name, b.name)),
);
const teamFieldId = useId();

async function setTeam(event: Event) {
  const current = project.value;
  if (!current) return;
  const teamId = (event.target as HTMLSelectElement).value || null;
  if (teamId === (current.team_id ?? null)) return;
  await engine.mutate('updateProject', { project_id: current.id, fields: { team_id: teamId } });
  const team = teams.value.find((candidate) => candidate.id === teamId);
  announce(
    team
      ? t('settings.team.set', { project: current.name, team: team.name })
      : t('settings.team.cleared', { project: current.name }),
  );
}

const confirmingArchive = ref(false);
const archiveSection = ref<HTMLElement>();

async function archive() {
  const current = project.value;
  confirmingArchive.value = false;
  if (!current) return;
  await engine.mutate('archiveProject', { project_id: current.id });
  announce(t('settings.archive.archived', { name: current.name }));
  // The Archive button is replaced by Restore; keep focus there.
  await nextTick();
  archiveSection.value?.querySelector<HTMLElement>('button')?.focus();
}

async function restore() {
  const current = project.value;
  if (!current) return;
  await engine.mutate('unarchiveProject', { project_id: current.id });
  announce(t('settings.archive.restored', { name: current.name }));
  await nextTick();
  archiveSection.value?.querySelector<HTMLElement>('button')?.focus();
}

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

const rowActions = computed(() => [
  { id: 'edit', label: t('settings.labels.edit') },
  { id: 'delete', label: t('settings.labels.delete'), icon: 'trash' as const, danger: true },
]);

function act(label: Label, action: string) {
  if (action === 'edit') {
    editingLabel.value = label;
    editing.value = true;
  } else if (action === 'delete') {
    deleting.value = label;
  }
}

async function deleteLabel() {
  const label = deleting.value;
  if (!label) return;
  const index = shown.value.findIndex((l) => l.id === label.id);
  deleting.value = undefined;
  await engine.mutate('deleteLabel', { label_id: label.id });
  announce(t('settings.labels.deleted', { name: label.name }));
  // Focus the next label's More button, or the New label button when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>(
    '[data-label-actions] [aria-haspopup="menu"]',
  );
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? section.value?.querySelector<HTMLElement>('[data-label-new]'))?.focus();
}
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" :page="t('views.settings')" />
    <SectionNav :sections="sections" :label="t('settings.sections')">
      <div :id="anchorId('details')" tabindex="-1">
        <section class="details" aria-labelledby="settings-details">
          <h2 id="settings-details">{{ t('settings.details.heading') }}</h2>
          <form
            :id="detailsFormId"
            ref="detailsForm"
            class="details-form"
            novalidate
            @submit.prevent="saveDetails"
          >
            <MbTextField
              v-model="name"
              :label="t('settings.details.name')"
              :description="t('settings.details.keyHelp', { key: project.key })"
              :error="nameError"
              :readonly="archived"
              required
              autocomplete="off"
              autocapitalize="sentences"
              enterkeyhint="done"
            />
            <MbButton v-if="!archived" type="submit">{{ t('settings.details.save') }}</MbButton>
          </form>
          <ProjectIcon :project="project" :read-only="archived" />
          <div class="team-field">
            <label :for="teamFieldId">{{ t('settings.team.label') }}</label>
            <select
              :id="teamFieldId"
              :value="project.team_id ?? ''"
              :disabled="archived"
              :aria-describedby="`${teamFieldId}-help`"
              data-project-team
              @change="setTeam"
            >
              <option value="">{{ t('settings.team.none') }}</option>
              <option v-for="team in sortedTeams" :key="team.id" :value="team.id">
                {{ team.name }}
              </option>
            </select>
            <p :id="`${teamFieldId}-help`" class="team-help">{{ t('settings.team.help') }}</p>
          </div>
          <ProjectPlan :project="project" :read-only="archived" />
        </section>
      </div>
      <div :id="anchorId('access')" tabindex="-1">
        <ProjectAccess :project="project" :read-only="archived" />
      </div>
      <div :id="anchorId('statuses')" tabindex="-1">
        <ProjectStatuses :project="project" :read-only="archived" />
      </div>
      <div :id="anchorId('labels')" tabindex="-1">
        <section ref="section" class="labels" aria-labelledby="settings-labels">
          <div class="section-head">
            <h2 id="settings-labels">{{ t('settings.labels.heading') }}</h2>
            <MbButton v-if="!archived" variant="secondary" data-label-new @click="startCreate">{{
              t('settings.labels.new')
            }}</MbButton>
          </div>
          <p v-if="archived" class="note">{{ t('settings.archivedNote') }}</p>
          <p v-if="labels.length === 0" class="empty">{{ t('settings.labels.empty') }}</p>
          <ul v-else class="list">
            <li v-for="label in topLevel" :key="label.id" class="label-entry">
              <div class="label">
                <span class="name">
                  <span
                    class="swatch"
                    :style="{ backgroundColor: `var(--mb-label-${label.color})` }"
                    aria-hidden="true"
                  ></span>
                  {{ label.name }}
                  <span class="color">{{ t(`labels.color.${label.color}`) }}</span>
                </span>
                <span v-if="label.description" class="label-description">{{
                  label.description
                }}</span>
                <MbMenuButton
                  v-if="!archived"
                  :items="rowActions"
                  variant="quiet"
                  align="end"
                  data-label-actions
                  @select="(action: string) => act(label, action)"
                >
                  <MbIcon name="more" />
                  <span class="mb-visually-hidden">{{
                    t('settings.labels.actionsLabel', { name: label.name })
                  }}</span>
                </MbMenuButton>
              </div>
              <ul
                v-if="childrenOf(label.id).length > 0"
                class="children"
                :aria-label="t('settings.labels.inGroup', { name: label.name })"
              >
                <li v-for="child in childrenOf(label.id)" :key="child.id" class="label">
                  <span class="name">
                    <span
                      class="swatch"
                      :style="{ backgroundColor: `var(--mb-label-${child.color})` }"
                      aria-hidden="true"
                    ></span>
                    {{ child.name }}
                    <span class="color">{{ t(`labels.color.${child.color}`) }}</span>
                  </span>
                  <span v-if="child.description" class="label-description">{{
                    child.description
                  }}</span>
                  <MbMenuButton
                    v-if="!archived"
                    :items="rowActions"
                    variant="quiet"
                    align="end"
                    data-label-actions
                    @select="(action: string) => act(child, action)"
                  >
                    <MbIcon name="more" />
                    <span class="mb-visually-hidden">{{
                      t('settings.labels.actionsLabel', { name: child.name })
                    }}</span>
                  </MbMenuButton>
                </li>
              </ul>
            </li>
          </ul>
        </section>
      </div>
      <div :id="anchorId('templates')" tabindex="-1">
        <ProjectTemplates :project="project" :read-only="archived" />
      </div>
      <div :id="anchorId('fields')" tabindex="-1">
        <ProjectFields :project="project" :read-only="archived" />
      </div>
      <div :id="anchorId('cycles')" tabindex="-1">
        <ProjectCycles :project="project" :read-only="archived" />
      </div>
      <div :id="anchorId('automations')" tabindex="-1">
        <ProjectAutomations :project="project" />
      </div>
      <div v-if="!archived" :id="anchorId('import')" tabindex="-1">
        <ProjectImport :project="project" />
      </div>
      <div :id="anchorId('archive')" tabindex="-1">
        <section ref="archiveSection" class="archive" aria-labelledby="settings-archive">
          <h2 id="settings-archive">{{ t('settings.archive.heading') }}</h2>
          <template v-if="archived">
            <p>{{ t('settings.archive.archivedDescription') }}</p>
            <MbButton variant="secondary" @click="restore">{{
              t('settings.archive.restore')
            }}</MbButton>
          </template>
          <template v-else>
            <p>{{ t('settings.archive.description') }}</p>
            <MbButton variant="secondary" @click="confirmingArchive = true">{{
              t('settings.archive.archive')
            }}</MbButton>
          </template>
        </section>
      </div>
    </SectionNav>
    <MbDialog
      v-model:open="confirmingArchive"
      :title="t('settings.archive.confirmTitle', { name: project.name })"
      :description="t('settings.archive.confirmDescription')"
      :close-label="t('settings.archive.confirmClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="confirmingArchive = false">{{
          t('settings.archive.confirmCancel')
        }}</MbButton>
        <MbButton @click="archive">{{ t('settings.archive.confirm') }}</MbButton>
      </template>
    </MbDialog>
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
        <MbButton variant="danger" @click="deleteLabel">{{
          t('settings.labels.deleteConfirm')
        }}</MbButton>
      </template>
    </MbDialog>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.team-field {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-1);
  margin-block-start: var(--mb-space-5);
}

.team-field label {
  font-weight: 600;
}

.team-field select {
  min-inline-size: min(20rem, 100%);
}

.team-field select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.team-help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.details h2,
.archive h2 {
  margin-block: 0 var(--mb-space-3);
}

.details-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-3);
  max-inline-size: 40rem;
}

.details-form > :first-child {
  flex: 1 1 16rem;
}

.archive p {
  max-inline-size: 40rem;
  margin-block: 0 var(--mb-space-3);
}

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
  border-block-start: 1px solid var(--mb-color-hairline);
}

.children {
  margin: 0;
  padding: 0;
  padding-inline-start: var(--mb-space-6);
  list-style: none;
}

.label-description {
  flex-basis: 100%;
  order: 3;
  overflow-wrap: anywhere;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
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
