<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, ref, shallowRef, useId, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { readItemTemplates, type ItemTemplate } from '../connection/item-templates.ts';
import { findSimilarItems, type SimilarItem } from '../connection/similar.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import {
  useEngine,
  useRecords,
  type Item,
  type Label,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { estimateChoices, estimateText, fitsScale } from './estimates.ts';
import { chooseLabel, pickableLabels, useItemLabels } from './labels.ts';
import { statusName } from './status-name.ts';

/**
 * With `parent`, the item is created as a sub-item of it. Without `project` (as in the phone
 * bar), the dialog asks for one, starting with the project on screen. `startFrom` opens it as a
 * copy of an item: its fields start with the item's values, and the copy also keeps the item's
 * parent, release, dates and visibility, which the dialog doesn't show.
 */
const props = defineProps<{ project?: Project; parent?: Item }>();
defineSlots<{
  /** Replaces the default button; call `start` to open the dialog. */
  trigger?(props: { start: () => void }): unknown;
}>();
const i18n = useI18n();
const { t } = i18n;
const route = useRoute();
const engine = useEngine();

/** The createItem spec allows 1–500 characters after trimming. */
const MAX_TITLE = 500;
const PRIORITIES = [0, 1, 2, 3, 4] as const;

const projects = useRecords<Project>('project');
/** The projects an item can be added to, by name. */
const openProjects = computed(() =>
  projects.value
    .filter((p) => !p.archived_at)
    .toSorted((a, b) => a.name.localeCompare(b.name, i18n.locale.value)),
);
const chosenProjectId = ref('');
/**
 * The project given when the dialog opened. It stays fixed while the dialog is open, so a page
 * that finishes loading meanwhile (and so gives a project) doesn't take the Project field away
 * from under the person, or the focus with it.
 */
const fixedProject = shallowRef(props.project);
watch(
  () => props.project,
  (value) => {
    if (!open.value) fixedProject.value = value;
  },
);
const projectId = computed(() => fixedProject.value?.id ?? chosenProjectId.value);
const shownProject = computed(
  () => fixedProject.value ?? projects.value.find((p) => p.id === chosenProjectId.value),
);

const cycles = useProjectCycles(() => projectId.value);
const allStatuses = useRecords<Status>('status');
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === projectId.value)
    .toSorted((a, b) => a.position - b.position),
);
/** What createItem picks without a status_id: the first backlog status, else the first to do. */
const defaultStatusId = computed(
  () =>
    (
      statuses.value.find((s) => s.category === 'backlog') ??
      statuses.value.find((s) => s.category === 'todo')
    )?.id ?? '',
);
const priority = ref('0');
const cycleId = ref('');
const statusId = ref('');
const assigneeId = ref('');
const { groups: assigneeGroups, byId: actorById } = useActorGroups();
const { byProject } = useItemLabels();
const labels = computed(() => byProject(projectId.value));
const labelIds = ref<string[]>([]);
/** The labels to choose from: loose ones, then each group's, under the group's name. */
const labelSets = computed(() => {
  const sets: { group?: Label; labels: Label[] }[] = [];
  for (const { label, group } of pickableLabels(labels.value)) {
    const last = sets.at(-1);
    if (last && last.group?.id === group?.id) last.labels.push(label);
    else sets.push({ group, labels: [label] });
  }
  return sets;
});
/** Checking a label of a group unchecks the group's other label, as an item carries one. */
function onLabelChange(event: Event, labelId: string) {
  if ((event.target as HTMLInputElement).checked)
    labelIds.value = chooseLabel(labels.value, labelIds.value, labelId);
}

const open = ref(false);
const title = ref('');
/** The createItem spec allows a description of at most 100000 characters. */
const MAX_BODY = 100000;
const body = ref('');
/** An estimate comes only from a template; empty for none. */
const estimate = ref('');
const estimateShown = ref(false);
/** The item being copied, and what the copy keeps from it beyond the dialog's fields. */
const copyOf = shallowRef<Item>();
const kept = ref<Record<string, unknown>>({});
const estimateScale = computed(() => shownProject.value?.estimate_scale);
const estimateList = computed(() => estimateChoices(estimateScale.value));

// Templates: read from the server for the chosen project, and copied into the fields when picked.
const templates = ref<ItemTemplate[]>([]);
const templateId = ref('');
let templatesFor = '';
async function loadTemplates() {
  const id = projectId.value;
  templates.value = [];
  templateId.value = '';
  templatesFor = id;
  if (!account || !id) return;
  const answer = await readItemTemplates(id);
  if (templatesFor === id) templates.value = answer ?? [];
}

/** Copies the template's values into the fields, leaving out any that no longer fit. */
function applyTemplate() {
  const template = templates.value.find((entry) => entry.id === templateId.value);
  if (!template) return;
  if (template.title) title.value = template.title;
  body.value = template.body_md;
  priority.value = String(template.priority);
  estimate.value =
    template.estimate !== null && fitsScale(estimateScale.value, template.estimate)
      ? String(template.estimate)
      : '';
  estimateShown.value = estimate.value !== '';
  statusId.value =
    template.status_id && statuses.value.some((s) => s.id === template.status_id)
      ? template.status_id
      : defaultStatusId.value;
  assigneeId.value =
    template.assignee_actor_id && actorById.value.has(template.assignee_actor_id)
      ? template.assignee_actor_id
      : '';
  labelIds.value = labels.value.filter((l) => template.label_ids.includes(l.id)).map((l) => l.id);
  announce(t('newItem.templateApplied', { name: template.name }));
}

// Before creating an item, people can look for one that already says the same. The search runs
// only on request, since the text goes to the workspace's embedding provider.
const account = useAccount();
const duplicates = ref<SimilarItem[]>();
const duplicatesProblem = ref<string>();
const checking = ref(false);
const percent = computed(
  () => new Intl.NumberFormat(formattingLocale(i18n.locale.value), { style: 'percent' }),
);
function duplicateRef(result: SimilarItem): string | undefined {
  const key = projects.value.find((p) => p.id === result.item.project_id)?.key;
  return key && result.item.number != null ? `${key}-${result.item.number}` : undefined;
}
async function checkDuplicates() {
  const text = title.value.trim();
  if (!text || checking.value) return;
  checking.value = true;
  duplicatesProblem.value = undefined;
  const answer = await findSimilarItems({ text, project: projectId.value }, { limit: 3 });
  checking.value = false;
  if (answer.kind === 'problem') {
    duplicates.value = undefined;
    duplicatesProblem.value =
      answer.reasonKey === 'search.embeddings_unavailable'
        ? 'newItem.duplicates.unavailable'
        : 'newItem.duplicates.failed';
    return;
  }
  duplicates.value = answer.results;
  announce(t('newItem.duplicates.found', { count: answer.results.length }));
}
watch(title, () => {
  duplicates.value = undefined;
  duplicatesProblem.value = undefined;
});
const error = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

/** Starts with the project on screen, else the first one. */
function startProject() {
  fixedProject.value = props.project;
  if (props.project) return;
  const key = route.params.projectKey;
  const onScreen = openProjects.value.find((p) => p.key === key);
  chosenProjectId.value = (onScreen ?? openProjects.value[0])?.id ?? '';
}

/** Choosing another project starts over with its defaults. */
function onProjectChange() {
  statusId.value = defaultStatusId.value;
  cycleId.value = '';
  labelIds.value = [];
  estimate.value = '';
  estimateShown.value = false;
  duplicates.value = undefined;
  void loadTemplates();
}

function start() {
  startWith('');
}

/**
 * Opens the dialog with the title filled in, for example from the command palette, and in
 * `status` when given, as from a board column.
 */
function startWith(initialTitle: string, status?: string) {
  copyOf.value = undefined;
  kept.value = {};
  startProject();
  title.value = initialTitle.trim();
  body.value = '';
  estimate.value = '';
  estimateShown.value = false;
  error.value = undefined;
  priority.value = '0';
  void loadTemplates();
  // Start in the status and cycle the list or board is filtered by, if any.
  const filteredStatus = route.query.status;
  const startStatus = status ?? filteredStatus;
  statusId.value =
    typeof startStatus === 'string' && statuses.value.some((s) => s.id === startStatus)
      ? startStatus
      : defaultStatusId.value;
  // Start in the cycle the list or board is filtered by, if any.
  // A sub-item starts in its parent's cycle.
  const filtered = props.parent ? props.parent.cycle_id : route.query.cycle;
  cycleId.value =
    typeof filtered === 'string' && cycles.value.some((c) => c.id === filtered) ? filtered : '';
  // Start with the label the list or board is filtered by, if any.
  const label = route.query.label;
  labelIds.value =
    typeof label === 'string' && labels.value.some((l) => l.id === label) ? [label] : [];
  // Start with the person the list or board is filtered by, if any.
  const assignee = route.query.assignee;
  assigneeId.value = typeof assignee === 'string' && actorById.value.has(assignee) ? assignee : '';
  open.value = true;
}

/** Opens the dialog as a copy of `source`, in its project. */
function startFrom(source: Item) {
  startWith(source.title);
  copyOf.value = source;
  body.value = typeof source.body_md === 'string' ? source.body_md.slice(0, MAX_BODY) : '';
  priority.value = String(source.priority ?? 0);
  if (statuses.value.some((s) => s.id === source.status_id)) statusId.value = source.status_id;
  cycleId.value =
    source.cycle_id && cycles.value.some((c) => c.id === source.cycle_id) ? source.cycle_id : '';
  assigneeId.value = source.assignee_actor_id ?? '';
  labelIds.value = (source.label_ids ?? []).filter((id) => labels.value.some((l) => l.id === id));
  if (source.estimate != null && fitsScale(estimateScale.value, source.estimate)) {
    estimate.value = String(source.estimate);
    estimateShown.value = true;
  }
  kept.value = {
    ...(source.parent_item_id ? { parent_item_id: source.parent_item_id } : {}),
    ...(source.release_id ? { release_id: source.release_id } : {}),
    ...(source.start_on ? { start_on: source.start_on } : {}),
    ...(source.due_on ? { due_on: source.due_on } : {}),
    // A copy of a confidential item stays confidential, so its text never shows more widely.
    ...(source.confidential ? { confidential: true } : {}),
    ...(source.embargo_until ? { embargo_until: source.embargo_until } : {}),
  };
}

function validate(value: string): string | undefined {
  if (value.length === 0) return t('newItem.error.required');
  if (value.length > MAX_TITLE) return t('newItem.error.tooLong', { max: MAX_TITLE });
  return undefined;
}
const projectError = ref<string>();

async function submit() {
  const value = title.value.trim();
  projectError.value = projectId.value ? undefined : t('newItem.error.noProject');
  if (projectError.value) return;
  error.value = validate(value);
  if (error.value) {
    // Focus the field so the error, which it references, is read out.
    form.value?.querySelector('input')?.focus();
    return;
  }
  await engine.mutate('createItem', {
    ...(copyOf.value ? kept.value : {}),
    item_id: uuidv7(),
    project_id: projectId.value,
    title: value,
    ...(body.value.trim() ? { body_md: body.value.trim().slice(0, MAX_BODY) } : {}),
    ...(estimate.value !== '' ? { estimate: Number(estimate.value) } : {}),
    ...(props.parent ? { parent_item_id: props.parent.id } : {}),
    ...(statusId.value && statusId.value !== defaultStatusId.value
      ? { status_id: statusId.value }
      : {}),
    ...(priority.value !== '0' ? { priority: Number(priority.value) } : {}),
    ...(cycleId.value ? { cycle_id: cycleId.value } : {}),
    ...(assigneeId.value ? { assignee_actor_id: assigneeId.value } : {}),
    ...(labelIds.value.length > 0
      ? { label_ids: labels.value.filter((l) => labelIds.value.includes(l.id)).map((l) => l.id) }
      : {}),
  });
  open.value = false;
  announce(t('newItem.created', { title: value }));
}

defineExpose({ start, startWith, startFrom });
</script>

<template>
  <slot name="trigger" :start="start">
    <MbButton :variant="parent ? 'secondary' : 'highlight'" @click="start">{{
      parent ? t('newItem.subItemButton') : t('newItem.button')
    }}</MbButton>
  </slot>
  <!-- Rendered only while open, so the always-present sidebar button adds no dialog to pages. -->
  <MbDialog
    v-if="open"
    v-model:open="open"
    :title="
      copyOf
        ? t('newItem.copyTitle', { title: copyOf.title })
        : parent
          ? t('newItem.subItemTitle', { title: parent.title })
          : shownProject && fixedProject
            ? t('newItem.title', { project: shownProject.name })
            : t('newItem.titleAnyProject')
    "
    :close-label="t('newItem.close')"
  >
    <!-- Rendered only while open, so a closed dialog adds no fields to the page. -->
    <form v-if="open" :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <p v-if="copyOf" class="hint">{{ t('newItem.copyHint') }}</p>
      <div v-if="!fixedProject" class="field">
        <label :for="`${formId}-project`">{{ t('item.field.project') }}</label>
        <select
          :id="`${formId}-project`"
          v-model="chosenProjectId"
          :aria-invalid="projectError ? 'true' : undefined"
          :aria-describedby="projectError ? `${formId}-project-error` : undefined"
          @change="onProjectChange"
        >
          <option v-for="p in openProjects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <p v-if="projectError" :id="`${formId}-project-error`" class="hint" role="alert">
          {{ projectError }}
        </p>
      </div>
      <div v-if="templates.length > 0" class="field">
        <label :for="`${formId}-template`">{{ t('newItem.field.template') }}</label>
        <select
          :id="`${formId}-template`"
          v-model="templateId"
          :aria-describedby="`${formId}-template-hint`"
          data-new-item-template
          @change="applyTemplate"
        >
          <option value="">{{ t('newItem.noTemplate') }}</option>
          <option v-for="template in templates" :key="template.id" :value="template.id">
            {{ template.name }}
          </option>
        </select>
        <p :id="`${formId}-template-hint`" class="hint">{{ t('newItem.templateHint') }}</p>
      </div>
      <MbTextField
        v-model="title"
        :label="t('newItem.field.title')"
        :error="error"
        autofocus
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <div v-if="account" class="duplicates">
        <MbButton variant="quiet" size="sm" :busy="checking" @click="checkDuplicates">{{
          t('newItem.duplicates.check')
        }}</MbButton>
        <p v-if="duplicatesProblem" class="hint" role="alert">{{ t(duplicatesProblem) }}</p>
        <template v-else-if="duplicates">
          <p v-if="duplicates.length === 0" class="hint">{{ t('newItem.duplicates.none') }}</p>
          <template v-else>
            <p :id="`${formId}-duplicates`" class="hint">{{ t('newItem.duplicates.intro') }}</p>
            <ul :aria-labelledby="`${formId}-duplicates`">
              <li v-for="result in duplicates" :key="result.item.id">
                <span v-if="duplicateRef(result)" class="reference" translate="no">{{
                  duplicateRef(result)
                }}</span
                >{{ ' ' }}<span translate="no">{{ result.item.title }}</span>{{ ' '
                }}<span class="hint">{{
                  t('similar.score', { score: percent.format(result.score) })
                }}</span>
              </li>
            </ul>
          </template>
        </template>
      </div>
      <div class="field">
        <label :for="`${formId}-body`">{{ t('newItem.field.body') }}</label>
        <textarea
          :id="`${formId}-body`"
          v-model="body"
          rows="3"
          :maxlength="MAX_BODY"
          :aria-describedby="`${formId}-body-hint`"
          data-new-item-body
        ></textarea>
        <p :id="`${formId}-body-hint`" class="hint">{{ t('newItem.bodyHint') }}</p>
      </div>
      <div class="selects">
        <div v-if="statuses.length > 0" class="field">
          <label :for="`${formId}-status`">{{ t('item.field.status') }}</label>
          <select :id="`${formId}-status`" v-model="statusId">
            <option v-for="status in statuses" :key="status.id" :value="status.id">
              {{ statusName(i18n, status) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${formId}-priority`">{{ t('item.field.priority') }}</label>
          <select :id="`${formId}-priority`" v-model="priority">
            <option v-for="p in PRIORITIES" :key="p" :value="String(p)">
              {{ t('items.priority', { priority: String(p) }) }}
            </option>
          </select>
        </div>
        <div v-if="estimateShown" class="field">
          <label :for="`${formId}-estimate`">{{
            t(estimateScale === 'hours' ? 'item.field.estimateHours' : 'item.field.estimate')
          }}</label>
          <select v-if="estimateList" :id="`${formId}-estimate`" v-model="estimate">
            <option value="">{{ t('item.estimateNone') }}</option>
            <option v-for="value in estimateList" :key="value" :value="String(value)">
              {{ estimateText(i18n, estimateScale, value) }}
            </option>
          </select>
          <input
            v-else
            :id="`${formId}-estimate`"
            v-model="estimate"
            type="number"
            inputmode="numeric"
            min="0"
            max="1000"
            step="1"
          />
        </div>
        <div v-if="cycles.length > 0" class="field">
          <label :for="`${formId}-cycle`">{{ t('item.field.cycle') }}</label>
          <select :id="`${formId}-cycle`" v-model="cycleId">
            <option value="">{{ t('item.noCycle') }}</option>
            <option v-for="cycle in cycles" :key="cycle.id" :value="cycle.id">
              {{ t('item.cycleOption', { name: cycle.name, dates: cycleDates(i18n, cycle) }) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${formId}-assignee`">{{ t('item.field.assignee') }}</label>
          <select :id="`${formId}-assignee`" v-model="assigneeId">
            <option value="">{{ t('item.unassigned') }}</option>
            <template v-for="group in assigneeGroups" :key="group.kind">
              <optgroup
                v-if="group.actors.length > 0"
                :label="t(`item.assigneeGroup.${group.kind}`)"
              >
                <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                  {{ actor.display_name }}
                </option>
              </optgroup>
            </template>
          </select>
        </div>
      </div>
      <fieldset v-if="labelSets.length > 0" class="label-choices">
        <legend>{{ t('item.field.labels') }}</legend>
        <template v-for="set in labelSets" :key="set.group?.id ?? ''">
          <component
            :is="set.group ? 'fieldset' : 'div'"
            :class="set.group ? 'label-group' : 'label-loose'"
          >
            <legend v-if="set.group">{{ set.group.name }}</legend>
            <div v-for="label in set.labels" :key="label.id" class="choice">
              <input
                :id="`${formId}-label-${label.id}`"
                v-model="labelIds"
                type="checkbox"
                :value="label.id"
                @change="onLabelChange($event, label.id)"
              />
              <label :for="`${formId}-label-${label.id}`">
                <span
                  class="swatch"
                  :style="{ backgroundColor: `var(--mb-label-${label.color})` }"
                  aria-hidden="true"
                ></span>
                {{ label.name }}
              </label>
            </div>
          </component>
        </template>
      </fieldset>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('newItem.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('newItem.submit') }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.selects {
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

.field textarea,
.field input {
  box-sizing: border-box;
  inline-size: 100%;
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font-size: max(1rem, 16px);
}

.field textarea {
  resize: vertical;
}

.field textarea:focus-visible,
.field input:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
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

.label-loose {
  display: contents;
}

.label-group {
  display: flex;
  flex-basis: 100%;
  flex-wrap: wrap;
  column-gap: var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.label-group legend {
  flex-basis: 100%;
  padding: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.label-choices {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.label-choices legend {
  margin-block-end: var(--mb-space-1);
  padding: 0;
  font-weight: 600;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.choice input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.choice label {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.swatch {
  inline-size: 0.625rem;
  block-size: 0.625rem;
  border-radius: 50%;
  flex: none;
}

.field select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}
.duplicates {
  display: flex;
  flex-direction: column;
  align-items: start;
  gap: var(--mb-space-1);
}

.duplicates ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.duplicates li {
  padding-block: var(--mb-space-1);
}

.duplicates .hint,
.field .hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.reference {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
