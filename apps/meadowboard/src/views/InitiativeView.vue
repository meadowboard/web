<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIconButton, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import {
  addInitiativeProject,
  deleteInitiative,
  INITIATIVE_STATUSES,
  MAX_INITIATIVE_DESCRIPTION,
  MAX_INITIATIVE_NAME,
  readInitiatives,
  removeInitiativeProject,
  updateInitiative,
  type Initiative,
  type InitiativeStatus,
} from '../connection/initiatives.ts';
import { readProjectHealth, type ProjectHealth } from '../connection/project-health.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import HealthBadge from './HealthBadge.vue';
import NotFoundView from './NotFoundView.vue';
import { formatDay } from './releases.ts';

/**
 * One initiative: what it is for, its status, lead and target, and the projects in it with how
 * each is going. Initiatives are not synced, so this page reads them from the server.
 */
const props = defineProps<{ initiativeId: string }>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();
const router = useRouter();
const account = useAccount();
const { groups, byId } = useActorGroups();
const leadGroups = computed(() => groups.value.filter((group) => group.kind !== 'app'));
const projects = useRecords<Project>('project');

const load = ref<'loading' | 'ready' | 'missing' | 'unreachable'>('loading');
const all = ref<Initiative[]>([]);
const initiative = computed(() => all.value.find((entry) => entry.id === props.initiativeId));
const health = ref(new Map<string, ProjectHealth>());
usePageTitle(() =>
  initiative.value
    ? t('initiative.pageTitle', { name: initiative.value.name })
    : t('initiatives.heading'),
);

async function refresh() {
  if (!account) {
    load.value = 'unreachable';
    return;
  }
  const [answer, healths] = await Promise.all([readInitiatives(), readProjectHealth()]);
  if (!answer) {
    load.value = 'unreachable';
    return;
  }
  all.value = answer;
  health.value = healths ?? health.value;
  load.value = initiative.value ? 'ready' : 'missing';
}
watch(() => props.initiativeId, refresh, { immediate: true });

// Details: edited in one form and saved together.
const name = ref('');
const description = ref('');
const status = ref<InitiativeStatus>('planned');
const lead = ref('');
const target = ref('');
const nameError = ref<string>();
const problem = ref<string>();
const saving = ref(false);
const editing = ref(false);
const form = ref<HTMLFormElement>();

function fill(from: Initiative) {
  name.value = from.name;
  description.value = from.description_md;
  status.value = from.status;
  lead.value = from.lead_actor_id ?? '';
  target.value = from.target_on ?? '';
}

async function startEditing() {
  if (!initiative.value) return;
  fill(initiative.value);
  nameError.value = problem.value = undefined;
  editing.value = true;
  await nextTick();
  form.value?.querySelector<HTMLInputElement>('[data-initiative-name]')?.focus();
}

async function stopEditing() {
  editing.value = false;
  await nextTick();
  document.querySelector<HTMLElement>('[data-initiative-edit]')?.focus();
}

const REASONS: Record<string, string> = {
  'initiative.name_taken': 'initiativeDialog.error.nameTaken',
  'initiative.lead_not_member': 'initiativeDialog.error.lead',
  'initiative.not_found': 'initiative.gone',
  'problem.unreachable': 'initiativeDialog.error.unreachable',
};

async function save() {
  const current = initiative.value;
  if (!current || saving.value) return;
  const newName = name.value.trim();
  const taken = all.value.some(
    (other) =>
      other.id !== current.id && other.name.toLocaleLowerCase() === newName.toLocaleLowerCase(),
  );
  nameError.value =
    newName.length === 0
      ? t('initiativeDialog.error.nameRequired')
      : newName.length > MAX_INITIATIVE_NAME
        ? t('initiativeDialog.error.nameTooLong', { max: MAX_INITIATIVE_NAME })
        : taken
          ? t('initiativeDialog.error.nameTaken')
          : undefined;
  if (nameError.value) {
    form.value?.querySelector<HTMLInputElement>('[data-initiative-name]')?.focus();
    return;
  }
  const fields: Parameters<typeof updateInitiative>[1] = {};
  if (newName !== current.name) fields.name = newName;
  const newDescription = description.value.trim();
  if (newDescription !== current.description_md) fields.description_md = newDescription;
  if (status.value !== current.status) fields.status = status.value;
  if ((lead.value || null) !== current.lead_actor_id) fields.lead_actor_id = lead.value || null;
  if ((target.value || null) !== current.target_on) fields.target_on = target.value || null;
  if (Object.keys(fields).length > 0) {
    saving.value = true;
    problem.value = undefined;
    const result = await updateInitiative(current.id, fields);
    saving.value = false;
    if (result.kind === 'rejected') {
      const key = REASONS[result.reasonKey] ?? 'initiative.saveFailed';
      if (result.reasonKey === 'initiative.name_taken') {
        nameError.value = t(key);
        form.value?.querySelector<HTMLInputElement>('[data-initiative-name]')?.focus();
      } else problem.value = t(key);
      return;
    }
    await refresh();
  }
  announce(t('initiative.saved', { name: newName }));
  await stopEditing();
}

// Projects.
const collator = computed(() => new Intl.Collator(formattingLocale(i18n.locale.value)));
const inIt = computed(() =>
  projects.value
    .filter((project) => initiative.value?.project_ids.includes(project.id))
    .toSorted((a, b) => collator.value.compare(a.name, b.name)),
);
const addable = computed(() =>
  projects.value
    .filter(
      (project) => !project.archived_at && !initiative.value?.project_ids.includes(project.id),
    )
    .toSorted((a, b) => collator.value.compare(a.name, b.name)),
);
const toAdd = ref('');
const projectProblem = ref<string>();
const projectList = ref<HTMLElement>();

async function addProject() {
  const current = initiative.value;
  const project = addable.value.find((entry) => entry.id === toAdd.value);
  if (!current || !project) return;
  const result = await addInitiativeProject(current.id, project.id);
  if (result.kind === 'rejected') {
    projectProblem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'initiativeDialog.error.unreachable'
        : 'initiative.addProjectFailed',
    );
    return;
  }
  projectProblem.value = undefined;
  toAdd.value = '';
  announce(t('initiative.projectAdded', { project: project.name }));
  await refresh();
}

async function removeProject(project: Project) {
  const current = initiative.value;
  if (!current) return;
  const index = inIt.value.indexOf(project);
  const result = await removeInitiativeProject(current.id, project.id);
  if (result.kind === 'rejected') {
    projectProblem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'initiativeDialog.error.unreachable'
        : 'initiative.removeProjectFailed',
    );
    return;
  }
  projectProblem.value = undefined;
  announce(t('initiative.projectRemoved', { project: project.name }));
  await refresh();
  // Focus the next project's Remove button, or the project picker when none is left.
  await nextTick();
  const buttons = projectList.value?.querySelectorAll<HTMLElement>('[data-initiative-remove]');
  (
    buttons?.[Math.min(index, buttons.length - 1)] ??
    document.querySelector<HTMLElement>('[data-initiative-add]')
  )?.focus();
}

// Deleting.
const confirmingDelete = ref(false);
const deleteProblem = ref<string>();
async function confirmDelete() {
  const current = initiative.value;
  if (!current) return;
  const result = await deleteInitiative(current.id);
  confirmingDelete.value = false;
  if (result.kind === 'rejected') {
    deleteProblem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'initiativeDialog.error.unreachable'
        : 'initiative.deleteFailed',
    );
    return;
  }
  announce(t('initiative.deleted', { name: current.name }));
  await router.push({ name: 'initiatives' });
}
</script>

<template>
  <NotFoundView v-if="load === 'missing'" />
  <div v-else class="page">
    <p class="crumbs">
      <RouterLink :to="{ name: 'initiatives' }">{{ t('initiatives.heading') }}</RouterLink>
    </p>
    <p v-if="load === 'unreachable'" :class="account ? 'problem' : 'signed-out'">
      {{ t(account ? 'initiatives.unreachable' : 'initiatives.signedOut') }}
    </p>
    <template v-if="initiative">
      <div class="head">
        <h1 tabindex="-1">{{ initiative.name }}</h1>
        <div class="actions">
          <MbButton
            v-if="!editing"
            variant="secondary"
            size="sm"
            data-initiative-edit
            @click="startEditing"
            >{{ t('initiative.edit') }}</MbButton
          >
          <MbButton variant="quiet" size="sm" @click="confirmingDelete = true">{{
            t('initiative.delete')
          }}</MbButton>
        </div>
      </div>
      <p v-if="deleteProblem" class="problem" role="alert">{{ deleteProblem }}</p>

      <dl v-if="!editing" class="facts">
        <div>
          <dt>{{ t('initiativeDialog.field.status') }}</dt>
          <dd>{{ t(`initiatives.status.${initiative.status}`) }}</dd>
        </div>
        <div>
          <dt>{{ t('initiativeDialog.field.lead') }}</dt>
          <dd>
            {{
              initiative.lead_actor_id
                ? (byId.get(initiative.lead_actor_id)?.display_name ?? t('initiative.someone'))
                : t('initiativeDialog.field.noLead')
            }}
          </dd>
        </div>
        <div>
          <dt>{{ t('initiativeDialog.field.target') }}</dt>
          <dd>
            {{
              initiative.target_on
                ? formatDay(i18n, initiative.target_on)
                : t('initiative.noTarget')
            }}
          </dd>
        </div>
      </dl>
      <MarkdownView
        v-if="!editing && initiative.description_md"
        class="description"
        :source="initiative.description_md"
        :heading-level="3"
      />

      <form v-if="editing" ref="form" class="edit" novalidate @submit.prevent="save">
        <MbTextField
          v-model="name"
          :label="t('initiativeDialog.field.name')"
          :error="nameError"
          :maxlength="MAX_INITIATIVE_NAME"
          required
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="next"
          data-initiative-name
        />
        <div class="field">
          <label :for="`${id}-description`">{{ t('initiativeDialog.field.description') }}</label>
          <textarea
            :id="`${id}-description`"
            v-model="description"
            rows="6"
            :maxlength="MAX_INITIATIVE_DESCRIPTION"
            :aria-describedby="`${id}-description-help`"
          ></textarea>
          <p :id="`${id}-description-help`" class="hint">
            {{ t('initiativeDialog.field.descriptionHelp') }}
          </p>
        </div>
        <div class="row">
          <div class="field">
            <label :for="`${id}-status`">{{ t('initiativeDialog.field.status') }}</label>
            <select :id="`${id}-status`" v-model="status">
              <option v-for="option in INITIATIVE_STATUSES" :key="option" :value="option">
                {{ t(`initiatives.status.${option}`) }}
              </option>
            </select>
          </div>
          <div class="field">
            <label :for="`${id}-lead`">{{ t('initiativeDialog.field.lead') }}</label>
            <select :id="`${id}-lead`" v-model="lead">
              <option value="">{{ t('initiativeDialog.field.noLead') }}</option>
              <optgroup
                v-for="group in leadGroups"
                :key="group.kind"
                :label="t(`initiativeDialog.field.leadGroup.${group.kind}`)"
              >
                <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                  {{ actor.display_name }}
                </option>
              </optgroup>
            </select>
          </div>
          <MbTextField v-model="target" type="date" :label="t('initiativeDialog.field.target')" />
        </div>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div class="actions">
          <MbButton type="submit" size="sm" :disabled="saving">{{ t('initiative.save') }}</MbButton>
          <MbButton variant="quiet" size="sm" @click="stopEditing">{{
            t('initiativeDialog.cancel')
          }}</MbButton>
        </div>
      </form>

      <section class="projects" :aria-labelledby="`${id}-projects`">
        <h2 :id="`${id}-projects`">{{ t('initiative.projects') }}</h2>
        <ul v-if="inIt.length > 0" ref="projectList" class="list">
          <li
            v-for="project in inIt"
            :key="project.id"
            class="nav-row"
            :data-initiative-project="project.key"
          >
            <RouterLink
              :to="{ name: 'project-updates', params: { projectKey: project.key } }"
              class="project row-link"
              >{{ project.name }}</RouterLink
            >
            <HealthBadge v-if="health.get(project.id)" :health="health.get(project.id)!" />
            <span v-else class="no-update">{{ t('initiative.noUpdate') }}</span>
            <MbIconButton
              icon="close"
              size="sm"
              :label="t('initiative.removeProject', { project: project.name })"
              data-initiative-remove
              @click="removeProject(project)"
            />
          </li>
        </ul>
        <p v-else class="hint">{{ t('initiative.noProjects') }}</p>
        <form v-if="addable.length > 0" class="add" novalidate @submit.prevent="addProject">
          <div class="field">
            <label :for="`${id}-add`">{{ t('initiative.addProjectLabel') }}</label>
            <select :id="`${id}-add`" v-model="toAdd" data-initiative-add>
              <option value="" disabled>{{ t('initiative.pickProject') }}</option>
              <option v-for="project in addable" :key="project.id" :value="project.id">
                {{ project.name }}
              </option>
            </select>
          </div>
          <MbButton type="submit" variant="secondary" size="sm">{{
            t('initiative.addProject')
          }}</MbButton>
        </form>
        <p v-if="projectProblem" class="problem" role="alert">{{ projectProblem }}</p>
      </section>

      <MbDialog
        v-model:open="confirmingDelete"
        :title="t('initiative.deleteTitle', { name: initiative.name })"
        :description="t('initiative.deleteDescription')"
        :close-label="t('initiativeDialog.close')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="confirmingDelete = false">{{
            t('initiative.deleteCancel')
          }}</MbButton>
          <MbButton variant="danger" @click="confirmDelete">{{
            t('initiative.deleteConfirm')
          }}</MbButton>
        </template>
      </MbDialog>
    </template>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
  max-inline-size: 48rem;
}

.crumbs {
  margin: 0;
  font-size: var(--mb-font-size-sm);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
}

.head h1 {
  margin: 0;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: var(--mb-space-3);
  margin: 0;
}

.facts dt {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.facts dd {
  margin: 0;
  font-weight: 600;
}

.edit {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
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

textarea {
  box-sizing: border-box;
  inline-size: 100%;
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font-size: max(1rem, 16px);
  resize: vertical;
}

textarea:focus-visible,
select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.hint,
.no-update {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.problem {
  margin: 0;
  color: var(--mb-color-danger);
}

.projects h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
}

.list {
  margin: 0 0 var(--mb-space-3);
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: var(--mb-control-lg);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.project {
  flex: 1 1 10rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
}

.add {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-2);
}
</style>
