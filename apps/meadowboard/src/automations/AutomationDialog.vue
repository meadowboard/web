<script setup lang="ts">
import { MbButton, MbDialog, MbIconButton, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, nextTick, ref, useId, watch } from 'vue';
import type { Automation, Field, WorkspaceConfig } from '../connection/config.ts';
import { submitMutation } from '../connection/mutation.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Actor } from '../workspace/index.ts';
import { CHANGED_FIELDS, describeAction, describeAutomation } from './automation-words.ts';
import {
  ACTION_KINDS,
  BUILT_IN_SUBJECTS,
  COMMENT_MAX,
  CONDITION_FIELD_TYPES,
  emptyAction,
  emptyCondition,
  emptyState,
  fieldsInScope,
  fromAutomation,
  MAX_ACTIONS,
  ME,
  missing,
  NAME_MAX,
  NONE,
  pointerTarget,
  PROJECT_ACTIONS,
  PROJECT_SUBJECTS,
  toAutomation,
  TRIGGERING,
  type ActionKind,
  type ActionRow,
  type ConditionRow,
  type EditorState,
} from './editor.ts';
import { plainText } from './parts.ts';
import type { WordsContext } from './words-context.ts';

/**
 * Creates an automation, or edits `automation`. The three parts read downward as the sentence:
 * when, only if, do.
 */
const props = defineProps<{
  config: WorkspaceConfig;
  context: WordsContext;
  automation?: Automation;
  /** The scope a new automation starts in. */
  projectId: string | null;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ saved: [name: string] }>();

const i18n = useI18n();
const { t } = i18n;
const id = useId();
const actors = useRecords<Actor>('actor');

const state = ref<EditorState>(emptyState(null));
const nameEdited = ref(false);
const submitted = ref(false);
const busy = ref(false);
const formError = ref<string>();
/** A server error that belongs to one row, by row key. */
const rowError = ref<{ key: number; text: string }>();
const triggerError = ref<string>();
const form = ref<HTMLFormElement>();

watch(open, (isOpen) => {
  if (!isOpen) return;
  state.value = props.automation ? fromAutomation(props.automation) : emptyState(props.projectId);
  nameEdited.value = Boolean(props.automation);
  submitted.value = false;
  formError.value = undefined;
  rowError.value = undefined;
  triggerError.value = undefined;
  if (!props.automation) state.value.name = preview.value.slice(0, NAME_MAX);
});

const project = computed(() =>
  props.config.projects.find((p) => p.project.id === state.value.projectId),
);
const fields = computed(() => fieldsInScope(props.config.fields, state.value.projectId));
const fieldByKey = computed(() => new Map(fields.value.map((f) => [f.key, f])));

interface Choice {
  value: string;
  label: string;
}
const entityName = (e: Record<string, unknown>) => {
  const key = e.name_key;
  if (typeof e.name === 'string' && e.name) return e.name;
  return typeof key === 'string' && i18n.has(key) ? t(key) : t('automations.value.unknown');
};
const entities = (list: Record<string, unknown>[] | undefined): Choice[] =>
  (list ?? []).map((e) => ({ value: e.id as string, label: entityName(e) }));
const statusChoices = computed(() => entities(project.value?.statuses));
const labelChoices = computed(() => entities(project.value?.labels));
const cycleChoices = computed(() => entities(project.value?.cycles));
const releaseChoices = computed(() => entities(project.value?.releases));
const actorChoices = computed<Choice[]>(() =>
  actors.value
    .filter((a) => (a.kind === 'human' && !a.erased) || a.kind === 'agent')
    .map((a) => ({ value: a.id, label: a.display_name }))
    .sort((a, b) => a.label.localeCompare(b.label, i18n.locale.value)),
);
const PRIORITIES = ['1', '2', '3', '4', '0'];
const priorityChoices = computed(() =>
  PRIORITIES.map((p) => ({ value: p, label: t('items.priority', { priority: p }) })),
);
const CATEGORIES = ['backlog', 'todo', 'in_progress', 'review', 'done', 'cancelled'];
const categoryChoices = computed(() =>
  CATEGORIES.map((c) => ({ value: c, label: t(`statusCategory.${c}`) })),
);
const tickChoices = computed(() => [
  { value: 'true', label: t('automations.editor.ticked') },
  { value: 'false', label: t('automations.editor.notTicked') },
]);

const subjects = computed(() => [
  ...BUILT_IN_SUBJECTS.filter((s) => state.value.projectId || !PROJECT_SUBJECTS.includes(s)).map(
    (s) => ({ value: s as string, label: t(`automations.editor.subject.${s}`) }),
  ),
  ...fields.value
    .filter((f) => CONDITION_FIELD_TYPES.has(f.type))
    .map((f) => ({ value: `field:${f.key}`, label: f.name })),
]);

function fieldChoices(field: Field | undefined, placeholder: string): Choice[] {
  if (!field) return [];
  if (field.type === 'checkbox') return tickChoices.value;
  if (field.type === 'actor')
    return [
      { value: placeholder, label: t('automations.editor.triggering') },
      ...actorChoices.value,
    ];
  return field.options.map((o) => ({ value: o.id, label: o.name }));
}

function conditionChoices(row: ConditionRow): Choice[] {
  switch (row.subject) {
    case '':
      return [];
    case 'status':
      return statusChoices.value;
    case 'status_category':
      return categoryChoices.value;
    case 'priority':
      return priorityChoices.value;
    case 'assignee':
      return [
        { value: ME, label: t('automations.editor.triggering') },
        { value: NONE, label: t('automations.editor.noOne') },
        ...actorChoices.value,
      ];
    case 'label':
      return labelChoices.value;
    case 'cycle':
      return [{ value: NONE, label: t('automations.editor.noCycle') }, ...cycleChoices.value];
    default:
      return fieldChoices(fieldByKey.value.get(row.subject.slice('field:'.length)), ME);
  }
}

const actionKinds = computed(() =>
  ACTION_KINDS.filter((k) => state.value.projectId || !PROJECT_ACTIONS.includes(k)).map((k) => ({
    value: k,
    label: t(`automations.editor.action.${k}`),
  })),
);

function actionChoices(row: ActionRow): Choice[] | undefined {
  switch (row.kind) {
    case 'setStatus':
      return statusChoices.value;
    case 'assign':
      return [
        { value: TRIGGERING, label: t('automations.editor.triggering') },
        { value: NONE, label: t('automations.editor.noOne') },
        ...actorChoices.value,
      ];
    case 'addLabel':
    case 'removeLabel':
      return labelChoices.value;
    case 'setPriority':
      return priorityChoices.value;
    case 'setCycle':
      return [{ value: NONE, label: t('automations.editor.noCycle') }, ...cycleChoices.value];
    case 'setRelease':
      return [{ value: NONE, label: t('automations.editor.noRelease') }, ...releaseChoices.value];
    case 'setField': {
      const field = fieldByKey.value.get(row.field);
      if (!field || !['select', 'multi_select', 'actor', 'checkbox'].includes(field.type))
        return undefined;
      return fieldChoices(field, TRIGGERING);
    }
    default:
      return undefined;
  }
}
/** The input type for a field value typed in. */
function inputType(row: ActionRow) {
  const type = fieldByKey.value.get(row.field)?.type;
  return type === 'number' ? 'number' : type === 'date' ? 'date' : type === 'url' ? 'url' : 'text';
}

function setKind(row: ActionRow, kind: ActionKind) {
  row.kind = kind;
  row.field = '';
  row.value = kind === 'assign' ? TRIGGERING : '';
}
function setSubject(row: ConditionRow, subject: string) {
  row.subject = subject as ConditionRow['subject'];
  row.value = '';
}

async function focusRow(prefix: string, key: number) {
  await nextTick();
  form.value
    ?.querySelector<HTMLElement>(
      `[data-row="${prefix}-${key}"] select, [data-row="${prefix}-${key}"] textarea, [data-row="${prefix}-${key}"] input`,
    )
    ?.focus();
}
function addCondition() {
  const row = emptyCondition();
  state.value.conditions.push(row);
  void focusRow('condition', row.key);
}
function addAction() {
  if (state.value.actions.length >= MAX_ACTIONS) return;
  const row = emptyAction();
  state.value.actions.push(row);
  void focusRow('action', row.key);
}
function removeRow<T extends { key: number }>(list: T[], index: number, prefix: string) {
  list.splice(index, 1);
  const next = list[Math.min(index, list.length - 1)];
  if (next) void focusRow(prefix, next.key);
}
function move(index: number, by: -1 | 1) {
  const list = state.value.actions;
  const target = index + by;
  if (target < 0 || target >= list.length) return;
  const [row] = list.splice(index, 1);
  list.splice(target, 0, row!);
  void nextTick(() =>
    form.value
      ?.querySelector<HTMLElement>(
        `[data-row="action-${row!.key}"] [data-move="${by < 0 ? 'up' : 'down'}"]`,
      )
      ?.focus(),
  );
}
function replaceCustom() {
  state.value.customFilter = undefined;
  addCondition();
}

/** The sentence the rule makes, to name it until a name is typed. */
const preview = computed(() => {
  const { trigger, actions } = toAutomation(state.value, props.config.fields);
  const draft = { ...(props.automation ?? ({} as Automation)), trigger, actions };
  return plainText(describeAutomation(draft as Automation, props.context).sentence);
});
watch(preview, (sentence) => {
  if (!nameEdited.value) state.value.name = sentence.slice(0, NAME_MAX);
});

const problems = computed(() => (submitted.value ? missing(state.value) : new Set<number>()));
const nameError = computed(() => {
  if (!submitted.value) return undefined;
  const value = state.value.name.trim();
  if (!value) return t('automations.editor.nameRequired');
  if (value.length > NAME_MAX) return t('automations.editor.nameTooLong', { max: NAME_MAX });
  return undefined;
});
const rowText = (key: number) =>
  rowError.value?.key === key
    ? rowError.value.text
    : problems.value.has(key)
      ? t('automations.editor.rowIncomplete')
      : undefined;

const keepWords = (row: ActionRow) =>
  row.original ? describeAction(row.original, props.context).map(plainText).join(' ') : '';

function reasonText(reason: string | undefined, title: string | undefined) {
  if (title) return title;
  return reason && i18n.has(`reason.${reason}`)
    ? t(`reason.${reason}`)
    : t('automations.editor.saveFailed');
}

async function submit() {
  submitted.value = true;
  rowError.value = undefined;
  formError.value = undefined;
  triggerError.value = undefined;
  await nextTick();
  if (nameError.value || problems.value.size > 0) {
    form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  const { trigger, actions } = toAutomation(state.value, props.config.fields);
  const name = state.value.name.trim();
  busy.value = true;
  const answer = props.automation
    ? await submitMutation('updateAutomation', {
        automation_id: props.automation.id,
        fields: { name, trigger, actions },
      })
    : await submitMutation('createAutomation', {
        automation_id: uuidv7(),
        project_id: state.value.projectId,
        name,
        trigger,
        actions,
      });
  busy.value = false;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    open.value = false;
    emit('saved', name);
    return;
  }
  const reason =
    answer.kind === 'rejected' || answer.kind === 'conflict' ? answer.reasonKey : undefined;
  const text = reasonText(reason, answer.kind === 'rejected' ? answer.title : undefined);
  const target = pointerTarget(answer.kind === 'rejected' ? answer.detail : undefined);
  const row =
    target?.area === 'action'
      ? state.value.actions[target.index]
      : target?.area === 'condition'
        ? state.value.conditions[target.index]
        : undefined;
  if (row) {
    rowError.value = { key: row.key, text };
    await focusRow(target!.area, row.key);
  } else if (target?.area === 'trigger') {
    triggerError.value = text;
  } else formError.value = text;
}

const title = computed(() =>
  props.automation
    ? t('automations.editor.editTitle', { name: props.automation.name })
    : t('automations.editor.newTitle'),
);
const scopeName = computed(() =>
  project.value ? entityName(project.value.project) : t('automations.scope.workspace'),
);
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="title"
    :close-label="t('automations.editor.cancel')"
    class="automation-dialog"
  >
    <form :id="`${id}-form`" ref="form" class="form" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="state.name"
        :label="t('automations.editor.name')"
        @update:model-value="nameEdited = true"
        :error="nameError"
        :maxlength="NAME_MAX"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />

      <div class="part">
        <label v-if="!automation" :for="`${id}-scope`" class="part-label">{{
          t('automations.editor.scope')
        }}</label>
        <p v-else class="part-label">{{ t('automations.editor.scope') }}</p>
        <select v-if="!automation" :id="`${id}-scope`" v-model="state.projectId" class="input">
          <option :value="null">{{ t('automations.scope.workspace') }}</option>
          <option v-for="p in config.projects" :key="p.project.id" :value="p.project.id">
            {{ entityName(p.project) }}
          </option>
        </select>
        <p v-else class="fixed" translate="no">{{ scopeName }}</p>
      </div>

      <fieldset class="part" :aria-describedby="triggerError ? `${id}-trigger-error` : undefined">
        <legend class="part-label">{{ t('automations.editor.when') }}</legend>
        <p v-if="triggerError" :id="`${id}-trigger-error`" class="error">{{ triggerError }}</p>
        <label
          v-for="event in ['item.created', 'item.updated', 'comment.created'] as const"
          :key="event"
          class="radio"
        >
          <input v-model="state.event" type="radio" :name="`${id}-event`" :value="event" />
          {{ t(`automations.editor.event.${event}`) }}
        </label>
        <div v-if="state.event === 'item.updated'" class="changed">
          <label :for="`${id}-changed`">{{ t('automations.editor.changed') }}</label>
          <select :id="`${id}-changed`" v-model="state.changed" class="input">
            <option value="">{{ t('automations.editor.changedAnything') }}</option>
            <option v-for="key in CHANGED_FIELDS" :key="key" :value="key">
              {{ t(`automations.editor.changedField.${key}`) }}
            </option>
            <option v-for="f in fields" :key="f.key" :value="`field:${f.key}`">{{ f.name }}</option>
          </select>
        </div>
      </fieldset>

      <fieldset class="part">
        <legend class="part-label">{{ t('automations.editor.onlyIf') }}</legend>
        <template v-if="state.customFilter !== undefined">
          <p class="hint">{{ t('automations.editor.customCondition') }}</p>
          <pre class="custom" translate="no">{{ JSON.stringify(state.customFilter, null, 2) }}</pre>
          <MbButton variant="secondary" size="sm" @click="replaceCustom">{{
            t('automations.editor.replaceCustom')
          }}</MbButton>
        </template>
        <template v-else>
          <p v-if="state.conditions.length === 0" class="hint">
            {{ t('automations.editor.noConditions') }}
          </p>
          <ul class="rows">
            <li
              v-for="(row, index) in state.conditions"
              :key="row.key"
              class="row"
              :data-row="`condition-${row.key}`"
            >
              <span v-if="index > 0" class="joiner" aria-hidden="true">{{
                t('automations.editor.and')
              }}</span>
              <select
                class="input"
                :value="row.subject"
                :aria-label="t('automations.editor.conditionField', { position: index + 1 })"
                :aria-invalid="rowText(row.key) && !row.subject ? 'true' : undefined"
                @change="setSubject(row, ($event.target as HTMLSelectElement).value)"
              >
                <option value="" disabled>{{ t('automations.editor.choose') }}</option>
                <option v-for="s in subjects" :key="s.value" :value="s.value">{{ s.label }}</option>
              </select>
              <select
                v-model="row.value"
                class="input"
                :disabled="!row.subject"
                :aria-label="t('automations.editor.conditionValue', { position: index + 1 })"
                :aria-invalid="rowText(row.key) ? 'true' : undefined"
                :aria-describedby="rowText(row.key) ? `${id}-row-${row.key}` : undefined"
              >
                <option value="" disabled>{{ t('automations.editor.choose') }}</option>
                <option v-for="c in conditionChoices(row)" :key="c.value" :value="c.value">
                  {{ c.label }}
                </option>
              </select>
              <MbIconButton
                icon="close"
                :label="t('automations.editor.removeCondition', { position: index + 1 })"
                variant="quiet"
                @click="removeRow(state.conditions, index, 'condition')"
              />
              <p v-if="rowText(row.key)" :id="`${id}-row-${row.key}`" class="error row-error">
                {{ rowText(row.key) }}
              </p>
            </li>
          </ul>
          <MbButton variant="quiet" size="sm" @click="addCondition">{{
            t('automations.editor.addCondition')
          }}</MbButton>
        </template>
      </fieldset>

      <fieldset class="part">
        <legend class="part-label">{{ t('automations.editor.do') }}</legend>
        <ol class="rows">
          <li
            v-for="(row, index) in state.actions"
            :key="row.key"
            class="row"
            :data-row="`action-${row.key}`"
          >
            <template v-if="row.kind === 'keep'">
              <p class="keep">{{ t('automations.editor.keep', { action: keepWords(row) }) }}</p>
            </template>
            <template v-else>
              <select
                class="input"
                :value="row.kind"
                :aria-label="t('automations.editor.actionKind', { position: index + 1 })"
                @change="setKind(row, ($event.target as HTMLSelectElement).value as ActionKind)"
              >
                <option v-for="k in actionKinds" :key="k.value" :value="k.value">
                  {{ k.label }}
                </option>
              </select>
              <select
                v-if="row.kind === 'setField'"
                v-model="row.field"
                class="input"
                :aria-label="t('automations.editor.actionField', { position: index + 1 })"
                :aria-invalid="rowText(row.key) && !row.field ? 'true' : undefined"
                @change="row.value = ''"
              >
                <option value="" disabled>{{ t('automations.editor.chooseField') }}</option>
                <option v-for="f in fields" :key="f.key" :value="f.key">{{ f.name }}</option>
              </select>
              <textarea
                v-if="row.kind === 'addComment'"
                v-model="row.value"
                class="input comment"
                rows="3"
                :maxlength="COMMENT_MAX"
                :aria-label="t('automations.editor.comment', { position: index + 1 })"
                :aria-invalid="rowText(row.key) ? 'true' : undefined"
                :aria-describedby="rowText(row.key) ? `${id}-row-${row.key}` : undefined"
              ></textarea>
              <select
                v-else-if="actionChoices(row)"
                v-model="row.value"
                class="input"
                :aria-label="t('automations.editor.actionValue', { position: index + 1 })"
                :aria-invalid="rowText(row.key) ? 'true' : undefined"
                :aria-describedby="rowText(row.key) ? `${id}-row-${row.key}` : undefined"
              >
                <option v-if="row.kind !== 'assign'" value="" :disabled="row.kind !== 'setField'">
                  {{
                    row.kind === 'setField'
                      ? t('automations.editor.clearValue')
                      : t('automations.editor.choose')
                  }}
                </option>
                <option v-for="c in actionChoices(row)" :key="c.value" :value="c.value">
                  {{ c.label }}
                </option>
              </select>
              <input
                v-else-if="row.kind === 'setField' && row.field"
                v-model="row.value"
                class="input"
                :type="inputType(row)"
                :aria-label="t('automations.editor.actionValue', { position: index + 1 })"
                :aria-describedby="`${id}-clear-hint`"
              />
            </template>
            <span class="row-tools">
              <MbIconButton
                icon="arrow-up"
                data-move="up"
                :label="t('automations.editor.moveUp', { position: index + 1 })"
                variant="quiet"
                :unavailable="index === 0"
                @click="move(index, -1)"
              />
              <MbIconButton
                icon="arrow-down"
                data-move="down"
                :label="t('automations.editor.moveDown', { position: index + 1 })"
                variant="quiet"
                :unavailable="index === state.actions.length - 1"
                @click="move(index, 1)"
              />
              <MbIconButton
                icon="close"
                :label="t('automations.editor.removeAction', { position: index + 1 })"
                variant="quiet"
                :unavailable="state.actions.length === 1"
                @click="removeRow(state.actions, index, 'action')"
              />
            </span>
            <p v-if="rowText(row.key)" :id="`${id}-row-${row.key}`" class="error row-error">
              {{ rowText(row.key) }}
            </p>
          </li>
        </ol>
        <p :id="`${id}-clear-hint`" class="hint">{{ t('automations.editor.clearHint') }}</p>
        <MbButton
          variant="quiet"
          size="sm"
          :unavailable="state.actions.length >= MAX_ACTIONS"
          @click="addAction"
          >{{ t('automations.editor.addAction') }}</MbButton
        >
      </fieldset>
      <p v-if="formError" class="error" role="alert">{{ formError }}</p>
    </form>
    <template #actions>
      <p class="runs-with">{{ t('automations.editor.runsWith') }}</p>
      <MbButton variant="secondary" @click="open = false">{{
        t('automations.editor.cancel')
      }}</MbButton>
      <MbButton type="submit" :form="`${id}-form`" :busy="busy">{{
        automation ? t('automations.editor.save') : t('automations.editor.create')
      }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
  inline-size: min(44rem, 100%);
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

.part {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
}

.part-label {
  margin: 0;
  padding: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 650;
}

.fixed {
  margin: 0;
}

.radio {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
}

.changed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  padding-inline-start: var(--mb-space-6);
}

.rows {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
}

.joiner {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.row-tools {
  display: inline-flex;
  margin-inline-start: auto;
}

.row-error {
  flex-basis: 100%;
}

.keep {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.input {
  box-sizing: border-box;
  min-inline-size: 0;
  max-inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.input[aria-invalid='true'] {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.comment {
  flex: 1 1 16rem;
  resize: vertical;
}

.custom {
  overflow-x: auto;
  margin: 0;
  padding: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-sunken);
  font-size: var(--mb-font-size-sm);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.runs-with {
  margin: 0;
  margin-inline-end: auto;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
