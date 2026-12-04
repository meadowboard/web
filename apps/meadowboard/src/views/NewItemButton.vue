<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, ref, useId } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Item, type Project, type Status } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';
import { statusName } from './status-name.ts';

/** With `parent`, the item is created as a sub-item of it. */
const props = defineProps<{ project: Project; parent?: Item }>();
const i18n = useI18n();
const { t } = i18n;
const route = useRoute();
const engine = useEngine();

/** The createItem spec allows 1–500 characters after trimming. */
const MAX_TITLE = 500;
const PRIORITIES = [0, 1, 2, 3, 4] as const;

const cycles = useProjectCycles(() => props.project.id);
const allStatuses = useRecords<Status>('status');
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === props.project.id)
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
const labels = computed(() => byProject(props.project.id));
const labelIds = ref<string[]>([]);

const open = ref(false);
const title = ref('');
const error = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();

function start() {
  title.value = '';
  error.value = undefined;
  priority.value = '0';
  // Start in the status and cycle the list or board is filtered by, if any.
  const status = route.query.status;
  statusId.value =
    typeof status === 'string' && statuses.value.some((s) => s.id === status)
      ? status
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

function validate(value: string): string | undefined {
  if (value.length === 0) return t('newItem.error.required');
  if (value.length > MAX_TITLE) return t('newItem.error.tooLong', { max: MAX_TITLE });
  return undefined;
}

async function submit() {
  const value = title.value.trim();
  error.value = validate(value);
  if (error.value) {
    // Focus the field so the error, which it references, is read out.
    form.value?.querySelector('input')?.focus();
    return;
  }
  await engine.mutate('createItem', {
    item_id: uuidv7(),
    project_id: props.project.id,
    title: value,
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
</script>

<template>
  <MbButton :variant="parent ? 'secondary' : 'highlight'" @click="start">{{
    parent ? t('newItem.subItemButton') : t('newItem.button')
  }}</MbButton>
  <MbDialog
    v-model:open="open"
    :title="
      parent
        ? t('newItem.subItemTitle', { title: parent.title })
        : t('newItem.title', { project: project.name })
    "
    :close-label="t('newItem.close')"
  >
    <!-- Rendered only while open, so a closed dialog adds no fields to the page. -->
    <form v-if="open" :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="title"
        :label="t('newItem.field.title')"
        :error="error"
        required
        autocomplete="off"
      />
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
      <fieldset v-if="labels.length > 0" class="label-choices">
        <legend>{{ t('item.field.labels') }}</legend>
        <div v-for="label in labels" :key="label.id" class="choice">
          <input
            :id="`${formId}-label-${label.id}`"
            v-model="labelIds"
            type="checkbox"
            :value="label.id"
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

.field select {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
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
  min-block-size: var(--mb-target-size);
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
  min-block-size: var(--mb-target-size);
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
</style>
