<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import {
  createItemTemplate,
  MAX_TEMPLATE_NAME,
  MAX_TEMPLATES,
  updateItemTemplate,
  type ItemTemplate,
  type TemplateFields,
} from '../connection/item-templates.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Project, type Status } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { estimateChoices, estimateText, fitsScale } from './estimates.ts';
import { useItemLabels } from './labels.ts';
import { statusName } from './status-name.ts';

/** Creates an item template in `project`, or edits `template` when given. */
const props = defineProps<{
  project: Project;
  template?: ItemTemplate;
  templates: ItemTemplate[];
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ saved: [] }>();

const i18n = useI18n();
const { t } = i18n;
const id = useId();
const PRIORITIES = [0, 1, 2, 3, 4] as const;
/** The createItemTemplate spec: a title of at most 500 characters, a body of at most 100000. */
const MAX_TITLE = 500;
const MAX_BODY = 100000;

const allStatuses = useRecords<Status>('status');
const statuses = computed(() =>
  allStatuses.value
    .filter((status) => status.project_id === props.project.id)
    .toSorted((a, b) => a.position - b.position),
);
const { groups: actorGroups, byId: actorById } = useActorGroups();
const assigneeGroups = computed(() => actorGroups.value.filter((g) => g.actors.length > 0));
const { byProject } = useItemLabels();
const labels = computed(() => byProject(props.project.id));
const scale = computed(() => props.project.estimate_scale);
const estimateList = computed(() => estimateChoices(scale.value));

const name = ref('');
const title = ref('');
const body = ref('');
const priority = ref('0');
const estimate = ref<string | number>('');
const statusId = ref('');
const assigneeId = ref('');
const labelIds = ref<string[]>([]);
const nameError = ref<string>();
const estimateError = ref<string>();
const problem = ref<string>();
const saving = ref(false);
const form = ref<HTMLFormElement>();

watch(open, (isOpen) => {
  if (!isOpen) return;
  const from = props.template;
  name.value = from?.name ?? '';
  title.value = from?.title ?? '';
  body.value = from?.body_md ?? '';
  priority.value = String(from?.priority ?? 0);
  estimate.value = from?.estimate ?? '';
  statusId.value =
    from?.status_id && statuses.value.some((s) => s.id === from.status_id) ? from.status_id : '';
  assigneeId.value =
    from?.assignee_actor_id && actorById.value.has(from.assignee_actor_id)
      ? from.assignee_actor_id
      : '';
  labelIds.value = from?.label_ids.filter((l) => labels.value.some((x) => x.id === l)) ?? [];
  nameError.value = estimateError.value = problem.value = undefined;
});

const REASONS: Record<string, string> = {
  'item_template.name_taken': 'templateDialog.error.nameTaken',
  'item_template.limit_reached': 'templateDialog.error.limit',
  'item.estimate_not_in_scale': 'templateDialog.error.estimate',
  'assignee.not_member': 'templateDialog.error.assignee',
  'assignee.cannot_see_item': 'templateDialog.error.assignee',
  'label.group_conflict': 'templateDialog.error.labels',
  'problem.unreachable': 'templateDialog.error.unreachable',
};

const focusField = (selector: string) => form.value?.querySelector<HTMLElement>(selector)?.focus();

async function submit() {
  if (saving.value) return;
  const newName = name.value.trim();
  const taken = props.templates.some(
    (other) =>
      other.id !== props.template?.id &&
      other.name.toLocaleLowerCase() === newName.toLocaleLowerCase(),
  );
  nameError.value =
    newName.length === 0
      ? t('templateDialog.error.nameRequired')
      : newName.length > MAX_TEMPLATE_NAME
        ? t('templateDialog.error.nameTooLong', { max: MAX_TEMPLATE_NAME })
        : taken
          ? t('templateDialog.error.nameTaken')
          : undefined;
  const rawEstimate = String(estimate.value).trim();
  const estimateValue = rawEstimate === '' ? null : Number(rawEstimate);
  estimateError.value =
    estimateValue !== null && !fitsScale(scale.value, estimateValue)
      ? t('templateDialog.error.estimate')
      : undefined;
  if (nameError.value) return focusField('[data-template-name]');
  if (estimateError.value) return focusField('[data-template-estimate]');

  const fields: TemplateFields = {
    name: newName,
    title: title.value.trim().slice(0, MAX_TITLE),
    body_md: body.value.trim().slice(0, MAX_BODY),
    priority: Number(priority.value),
    estimate: estimateValue,
    status_id: statusId.value || null,
    assignee_actor_id: assigneeId.value || null,
    label_ids: labelIds.value.toSorted(),
  };
  saving.value = true;
  problem.value = undefined;
  let result;
  if (props.template) {
    const from = props.template;
    const changed = Object.fromEntries(
      Object.entries(fields).filter(
        ([key, value]) =>
          JSON.stringify(value) !==
          JSON.stringify(
            key === 'label_ids'
              ? from.label_ids.toSorted()
              : (from as unknown as Record<string, unknown>)[key],
          ),
      ),
    ) as Partial<TemplateFields>;
    result =
      Object.keys(changed).length > 0
        ? await updateItemTemplate(from.id, changed)
        : ({ kind: 'applied' } as const);
  } else {
    result = await createItemTemplate(props.project.id, fields);
  }
  saving.value = false;
  if (result.kind === 'rejected') {
    const key = REASONS[result.reasonKey] ?? 'templateDialog.error.failed';
    if (result.reasonKey === 'item_template.name_taken') {
      nameError.value = t(key);
      focusField('[data-template-name]');
    } else problem.value = t(key, { max: MAX_TEMPLATES });
    return;
  }
  announce(
    t(props.template ? 'templateDialog.saved' : 'templateDialog.created', { name: newName }),
  );
  open.value = false;
  emit('saved');
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="
      template
        ? t('templateDialog.editTitle', { name: template.name })
        : t('templateDialog.newTitle')
    "
    :close-label="t('templateDialog.close')"
  >
    <form :id="`${id}-form`" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('templateDialog.field.name')"
        :description="t('templateDialog.field.nameHelp')"
        :error="nameError"
        :maxlength="MAX_TEMPLATE_NAME"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="next"
        data-template-name
      />
      <MbTextField
        v-model="title"
        :label="t('templateDialog.field.title')"
        :description="t('templateDialog.field.titleHelp')"
        :maxlength="MAX_TITLE"
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="next"
        data-template-title
      />
      <div class="field">
        <label :for="`${id}-body`">{{ t('templateDialog.field.body') }}</label>
        <textarea
          :id="`${id}-body`"
          v-model="body"
          rows="5"
          :maxlength="MAX_BODY"
          :aria-describedby="`${id}-body-help`"
          data-template-body
        ></textarea>
        <p :id="`${id}-body-help`" class="hint">{{ t('templateDialog.field.bodyHelp') }}</p>
      </div>
      <div class="selects">
        <div class="field">
          <label :for="`${id}-status`">{{ t('item.field.status') }}</label>
          <select :id="`${id}-status`" v-model="statusId" data-template-status>
            <option value="">{{ t('templateDialog.field.defaultStatus') }}</option>
            <option v-for="status in statuses" :key="status.id" :value="status.id">
              {{ statusName(i18n, status) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-priority`">{{ t('item.field.priority') }}</label>
          <select :id="`${id}-priority`" v-model="priority" data-template-priority>
            <option v-for="p in PRIORITIES" :key="p" :value="String(p)">
              {{ t('items.priority', { priority: String(p) }) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-assignee`">{{ t('item.field.assignee') }}</label>
          <select :id="`${id}-assignee`" v-model="assigneeId" data-template-assignee>
            <option value="">{{ t('item.unassigned') }}</option>
            <optgroup
              v-for="group in assigneeGroups"
              :key="group.kind"
              :label="t(`item.assigneeGroup.${group.kind}`)"
            >
              <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                {{ actor.display_name }}
              </option>
            </optgroup>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-estimate`">{{
            t(scale === 'hours' ? 'item.field.estimateHours' : 'item.field.estimate')
          }}</label>
          <select
            v-if="estimateList"
            :id="`${id}-estimate`"
            v-model="estimate"
            data-template-estimate
          >
            <option value="">{{ t('item.estimateNone') }}</option>
            <option v-for="value in estimateList" :key="value" :value="value">
              {{ estimateText(i18n, scale, value) }}
            </option>
          </select>
          <input
            v-else
            :id="`${id}-estimate`"
            v-model="estimate"
            type="number"
            inputmode="numeric"
            min="0"
            max="1000"
            step="1"
            :aria-invalid="estimateError ? 'true' : undefined"
            :aria-describedby="estimateError ? `${id}-estimate-error` : undefined"
            data-template-estimate
          />
          <p v-if="estimateError" :id="`${id}-estimate-error`" class="error">
            {{ estimateError }}
          </p>
        </div>
      </div>
      <fieldset v-if="labels.length > 0" class="label-choices">
        <legend>{{ t('item.field.labels') }}</legend>
        <div v-for="label in labels" :key="label.id" class="choice">
          <input
            :id="`${id}-label-${label.id}`"
            v-model="labelIds"
            type="checkbox"
            :value="label.id"
          />
          <label :for="`${id}-label-${label.id}`">
            <span
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${label.color})` }"
              aria-hidden="true"
            ></span>
            {{ label.name }}
          </label>
        </div>
      </fieldset>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{
        t('templateDialog.cancel')
      }}</MbButton>
      <MbButton type="submit" :form="`${id}-form`" :disabled="saving">{{
        template ? t('templateDialog.save') : t('templateDialog.create')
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

textarea,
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

textarea {
  resize: vertical;
}

textarea:focus-visible,
.field input:focus-visible,
select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.field input[aria-invalid='true'] {
  border-color: var(--mb-color-danger);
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
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.label-choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2) var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.label-choices legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-sm);
}

.choice input {
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0;
}

.choice label {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.swatch {
  inline-size: 0.625rem;
  block-size: 0.625rem;
  border-radius: 50%;
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
