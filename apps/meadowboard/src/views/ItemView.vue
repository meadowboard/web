<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbMenuButton, MbTabs } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { useEngine, useRecords, type Item, type Project, type Status } from '../workspace/index.ts';
import ItemAccess from './ItemAccess.vue';
import ItemActivity from './ItemActivity.vue';
import ItemAttachments from './ItemAttachments.vue';
import ItemComments from './ItemComments.vue';
import ItemFields from '../fields/ItemFields.vue';
import ItemCustomFields from './ItemCustomFields.vue';
import ItemLinks from './ItemLinks.vue';
import ItemSimilar from './ItemSimilar.vue';
import ItemPresence from './ItemPresence.vue';
import ItemWatch from './ItemWatch.vue';
import ItemAppPanels from '../app-ui/ItemAppPanels.vue';
import ItemPager from './ItemPager.vue';
import PageCrumbs from './PageCrumbs.vue';
import ItemHierarchy from './ItemHierarchy.vue';
import MoveItemDialog from './MoveItemDialog.vue';
import { useActorGroups } from './actors.ts';
import BlockedNote from './BlockedNote.vue';
import { useOpenBlockers } from './blockers.ts';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { formatDay, useProjectReleases } from './releases.ts';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ projectKey: string; itemId: string }>();
const i18n = useI18n();
const account = useAccount();
const { t } = i18n;
const engine = useEngine();
const id = useId();

/** The createItem and updateItemFields specs allow 1–500 characters after trimming. */
const MAX_TITLE = 500;
const PRIORITIES = [0, 1, 2, 3, 4] as const;

const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');

const { byProject } = useItemLabels();
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const item = computed(() =>
  items.value.find((i) => i.id === props.itemId && i.project_id === project.value?.id),
);
// The server rejects every change to an archived project's items, so offer none.
const archived = computed(() => Boolean(project.value?.archived_at));
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const projectLabels = computed(() => byProject(project.value?.id));
const cycles = useProjectCycles(() => project.value?.id);
const releases = useProjectReleases(() => project.value?.id);
const displayId = computed(() =>
  item.value?.number != null
    ? `${project.value?.key}-${item.value.number}`
    : t('items.numberPending'),
);

usePageTitle(() => item.value?.title ?? t('notFound.heading'));

const blockersOf = useOpenBlockers();

// The edit form starts from the item and is reset when another item is shown.
const title = ref('');
const body = ref('');
const titleError = ref<string>();
const titleInput = ref<HTMLTextAreaElement>();
/** Grows the title field to fit its text, so a long title wraps instead of scrolling. */
function fitTitle() {
  const el = titleInput.value;
  if (!el) return;
  // A title is one line of text: a pasted line break becomes a space.
  if (el.value.includes('\n')) title.value = el.value.replace(/\s*\n\s*/g, ' ');
  el.style.blockSize = 'auto';
  el.style.blockSize = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
watch(title, () => nextTick(fitTitle), { flush: 'post' });
onMounted(() => window.addEventListener('resize', fitTitle));
onBeforeUnmount(() => window.removeEventListener('resize', fitTitle));

/** E puts the cursor at the end of the title, from anywhere on the page but a field or a dialog. */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.repeat || event.key !== 'e' || !singleKeyShortcuts.value || archived.value) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  const field = titleInput.value;
  if (!field) return;
  event.preventDefault();
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
const form = ref<HTMLFormElement>();
const descriptionTab = ref('write');
const descriptionTabs = computed(() => [
  { id: 'write', label: t('item.description.write') },
  { id: 'preview', label: t('item.description.preview') },
]);
watch(
  () => item.value?.id,
  () => {
    title.value = item.value?.title ?? '';
    body.value = typeof item.value?.body_md === 'string' ? item.value.body_md : '';
    titleError.value = undefined;
  },
  { immediate: true },
);

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.itemId);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

const router = useRouter();
const confirmingDelete = ref(false);
const moving = ref(false);
// Items can move to any other project that isn't archived.
const moveTargets = computed(() =>
  projects.value.filter((p) => p.id !== project.value?.id && !p.archived_at),
);

async function deleteItem() {
  const current = item.value;
  const currentProject = project.value;
  if (!current || !currentProject) return;
  const options = base();
  confirmingDelete.value = false;
  // Leave the page first, so it never shows the item as missing.
  await router.push({ name: 'project', params: { projectKey: currentProject.key } });
  await engine.mutate('deleteItem', { item_id: current.id }, options);
  announce(t('item.deleted', { title: current.title }));
}

async function save() {
  const current = item.value;
  if (!current) return;
  const newTitle = title.value.trim();
  titleError.value =
    newTitle.length === 0
      ? t('item.error.titleRequired')
      : newTitle.length > MAX_TITLE
        ? t('item.error.titleTooLong', { max: MAX_TITLE })
        : undefined;
  if (titleError.value) {
    titleInput.value?.focus();
    return;
  }
  const fields: Record<string, unknown> = {};
  if (newTitle !== current.title) fields.title = newTitle;
  const oldBody = typeof current.body_md === 'string' ? current.body_md : '';
  if (body.value !== oldBody) fields.body_md = body.value;
  if (Object.keys(fields).length === 0) {
    announce(t('item.noChanges'));
    return;
  }
  await engine.mutate('updateItemFields', { item_id: current.id, fields }, base());
  title.value = newTitle;
  announce(t('item.saved'));
}

async function setStatus(event: Event) {
  const statusId = (event.target as HTMLSelectElement).value;
  const status = statuses.value.find((s) => s.id === statusId);
  if (!item.value || !status || statusId === item.value.status_id) return;
  await engine.mutate('setStatus', { item_id: item.value.id, status_id: statusId }, base());
  announce(t('item.statusChanged', { status: statusName(i18n, status) }));
}

async function toggleLabel(labelId: string, event: Event) {
  const current = item.value;
  const label = projectLabels.value.find((l) => l.id === labelId);
  if (!current || !label) return;
  const checked = (event.target as HTMLInputElement).checked;
  // addLabel and removeLabel commute, so they need no base version.
  await engine.mutate(checked ? 'addLabel' : 'removeLabel', {
    item_id: current.id,
    label_id: labelId,
  });
  announce(t(checked ? 'item.labelAdded' : 'item.labelRemoved', { label: label.name }));
}

const { actors, groups: assigneeGroups } = useActorGroups();

/** When and by whom the item was created and last changed, once the server confirmed it. */
const history = computed(() => {
  const current = item.value;
  const created = typeof current?.created_at === 'string' ? current.created_at : undefined;
  if (!current || !created) return undefined;
  const updated = typeof current.updated_at === 'string' ? current.updated_at : undefined;
  const creator = actors.value.find((a) => a.id === current.created_by_actor_id);
  return { created, updated: updated && updated !== created ? updated : undefined, creator };
});
const formatTime = (iso: string) =>
  i18n.d(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

async function setAssignee(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const assignee = value === '' ? null : (actors.value.find((a) => a.id === value) ?? undefined);
  if (!item.value || assignee === undefined) return;
  if ((item.value.assignee_actor_id ?? null) === (assignee?.id ?? null)) return;
  await engine.mutate(
    'assign',
    { item_id: item.value.id, assignee_actor_id: assignee?.id ?? null },
    base(),
  );
  announce(
    assignee
      ? t('item.assigned', { name: assignee.display_name })
      : t('item.unassignedAnnouncement'),
  );
}

async function setRelease(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const all = [...releases.value.unreleased, ...releases.value.released];
  const release = value === '' ? null : (all.find((r) => r.id === value) ?? undefined);
  if (!item.value || release === undefined) return;
  if ((item.value.release_id ?? null) === (release?.id ?? null)) return;
  await engine.mutate(
    'updateItemFields',
    { item_id: item.value.id, fields: { release_id: release?.id ?? null } },
    base(),
  );
  announce(release ? t('item.releaseSet', { name: release.name }) : t('item.releaseCleared'));
}

async function setCycle(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const cycle = value === '' ? null : (cycles.value.find((c) => c.id === value) ?? undefined);
  if (!item.value || cycle === undefined) return;
  if ((item.value.cycle_id ?? null) === (cycle?.id ?? null)) return;
  await engine.mutate(
    'updateItemFields',
    { item_id: item.value.id, fields: { cycle_id: cycle?.id ?? null } },
    base(),
  );
  announce(cycle ? t('item.cycleSet', { name: cycle.name }) : t('item.cycleCleared'));
}

/** Why the last date or estimate change was refused, shown under that field. */
const scheduleError = ref<{ field: 'start_on' | 'due_on' | 'estimate'; message: string }>();

/**
 * Typing a date fires `change` for every valid step on the way ("0002-12-07", "0020-12-07", …),
 * so a typed day is saved once typing pauses, or when the field loses focus or Enter is pressed.
 */
const DAY_SETTLE_MS = 800;
const pendingDay: Partial<Record<'start_on' | 'due_on', ReturnType<typeof setTimeout>>> = {};
onBeforeUnmount(() => Object.values(pendingDay).forEach((timer) => clearTimeout(timer)));

function dayChanged(field: 'start_on' | 'due_on', event: Event) {
  const input = event.target as HTMLInputElement;
  clearTimeout(pendingDay[field]);
  pendingDay[field] = setTimeout(() => void setDay(field, input), DAY_SETTLE_MS);
}

function settleDay(field: 'start_on' | 'due_on', event: Event) {
  if (pendingDay[field] === undefined) return;
  clearTimeout(pendingDay[field]);
  pendingDay[field] = undefined;
  void setDay(field, event.target as HTMLInputElement);
}

async function setDay(field: 'start_on' | 'due_on', input: HTMLInputElement) {
  pendingDay[field] = undefined;
  const current = item.value;
  if (!current) return;
  // An incomplete date reads as '' with badInput set; wait until it is whole or cleared.
  if (input.validity.badInput) return;
  const day = input.value === '' ? null : input.value;
  // A year before 1000 is a year still being typed.
  if (day && Number(day.slice(0, 4)) < 1000) return;
  await saveDay(field, day);
}

/** Quick choices beside each date field, so a common day takes two taps instead of a calendar. */
const quickDays = computed(() => [
  { id: 'today', label: t('item.quickDay.today') },
  { id: 'tomorrow', label: t('item.quickDay.tomorrow') },
  { id: 'nextWeek', label: t('item.quickDay.nextWeek') },
  { id: 'none', label: t('item.quickDay.none') },
]);

/** The local calendar day `offset` days from today, as YYYY-MM-DD. */
function dayFromToday(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function quickDay(field: 'start_on' | 'due_on', choice: string) {
  clearTimeout(pendingDay[field]);
  pendingDay[field] = undefined;
  const offset = { today: 0, tomorrow: 1, nextWeek: 7 }[choice];
  void saveDay(field, offset === undefined ? null : dayFromToday(offset));
}

async function saveDay(field: 'start_on' | 'due_on', day: string | null) {
  const current = item.value;
  if (!current) return;
  if ((current[field] ?? null) === day) return;
  const start = field === 'start_on' ? day : (current.start_on ?? null);
  const due = field === 'due_on' ? day : (current.due_on ?? null);
  if (start && due && due < start) {
    scheduleError.value = { field, message: t('item.dueBeforeStart') };
    return;
  }
  scheduleError.value = undefined;
  await engine.mutate(
    'updateItemFields',
    { item_id: current.id, fields: { [field]: day } },
    base(),
  );
  const key = field === 'start_on' ? 'item.start' : 'item.due';
  announce(day ? t(`${key}Set`, { day: formatDay(i18n, day) }) : t(`${key}Cleared`));
}

async function setEstimate(event: Event) {
  const input = event.target as HTMLInputElement;
  const current = item.value;
  if (!current) return;
  const raw = input.value.trim();
  const estimate = raw === '' ? null : Number(raw);
  if (
    estimate !== null &&
    (input.validity.badInput || !Number.isInteger(estimate) || estimate < 0 || estimate > 1000)
  ) {
    scheduleError.value = { field: 'estimate', message: t('item.estimateInvalid') };
    return;
  }
  scheduleError.value = undefined;
  if ((current.estimate ?? null) === estimate) return;
  await engine.mutate('updateItemFields', { item_id: current.id, fields: { estimate } }, base());
  announce(estimate === null ? t('item.estimateCleared') : t('item.estimateSet', { estimate }));
}

/** The embargo as a `datetime-local` value, in the device's time zone. */
const embargoInput = computed(() => {
  const at = item.value?.embargo_until;
  if (!at) return '';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
});
/** An embargo that has not passed yet, by this device's clock. */
const embargoed = computed(() => {
  const at = item.value?.embargo_until;
  return Boolean(at && new Date(at).getTime() > Date.now());
});

async function setConfidentiality(confidential: boolean, embargoUntil: string | null) {
  const current = item.value;
  if (!current) return;
  if (
    Boolean(current.confidential) === confidential &&
    (current.embargo_until ?? null) === embargoUntil
  )
    return;
  await engine.mutate(
    'setConfidential',
    { item_id: current.id, confidential, embargo_until: embargoUntil },
    base(),
  );
}

async function toggleConfidential(event: Event) {
  const confidential = (event.target as HTMLInputElement).checked;
  await setConfidentiality(confidential, item.value?.embargo_until ?? null);
  announce(t(confidential ? 'item.confidentialSet' : 'item.confidentialCleared'));
}

async function setEmbargo(event: Event) {
  const input = event.target as HTMLInputElement;
  const value = input.value;
  const date = value ? new Date(value) : null;
  if (date && Number.isNaN(date.getTime())) return;
  const embargoUntil = date ? date.toISOString() : null;
  if (embargoUntil && item.value?.embargo_until && embargoInput.value === value) return;
  await setConfidentiality(Boolean(item.value?.confidential), embargoUntil);
  announce(
    embargoUntil
      ? t('item.embargoSet', { date: formatTime(embargoUntil) })
      : t('item.embargoCleared'),
  );
}

async function setPriority(event: Event) {
  const priority = Number((event.target as HTMLSelectElement).value);
  if (!item.value || priority === (item.value.priority ?? 0)) return;
  await engine.mutate('updateItemFields', { item_id: item.value.id, fields: { priority } }, base());
  announce(
    t('item.priorityChanged', { priority: t('items.priority', { priority: String(priority) }) }),
  );
}

/** The title or description the user is typing in, which others see as presence. */
const editingField = ref<string>();
function noteEditing(event: FocusEvent) {
  const target = event.target;
  if (archived.value) return;
  if (target === titleInput.value) editingField.value = 'title';
  else if (target instanceof HTMLTextAreaElement) editingField.value = 'body_md';
  else editingField.value = undefined;
}
</script>

<template>
  <template v-if="project && item">
    <div class="top">
      <PageCrumbs
        :links="[
          { label: t('projects.heading'), to: { name: 'projects' } },
          { label: project.name, to: { name: 'project', params: { projectKey: project.key } } },
        ]"
        :current="displayId"
        :current-translate="false"
      />
      <ItemPager :project="project" :item="item" />
    </div>
    <!-- The title field below shows the title; the heading names the page for screen readers. -->
    <h1 tabindex="-1" class="mb-visually-hidden">{{ item.title }}</h1>
    <ItemPresence v-if="account" :item-id="item.id" :editing="editingField" />
    <BlockedNote class="blocked-note" :blockers="blockersOf(item)" />
    <p v-if="archived" class="archived-note">{{ t('item.archivedNote') }}</p>
    <p v-if="item.confidential || embargoed" class="restricted-note">
      {{
        item.confidential
          ? t('item.restrictedNote.confidential')
          : t('item.restrictedNote.embargoed', { date: formatTime(item.embargo_until!) })
      }}
    </p>

    <div class="layout">
      <div class="main-column">
        <form
          ref="form"
          class="details"
          novalidate
          @submit.prevent="save"
          @focusin="noteEditing"
          @focusout="editingField = undefined"
        >
          <div class="title-field" :class="{ invalid: titleError }">
            <label :for="`${id}-title`" class="mb-visually-hidden">{{
              t('item.field.title')
            }}</label>
            <textarea
              :id="`${id}-title`"
              ref="titleInput"
              v-model="title"
              class="title-input"
              rows="1"
              :readonly="archived"
              required
              autocomplete="off"
              autocapitalize="sentences"
              enterkeyhint="done"
              :aria-invalid="titleError ? 'true' : undefined"
              :aria-describedby="titleError ? `${id}-title-error` : undefined"
              @input="fitTitle"
              @keydown.enter.exact.prevent="form?.requestSubmit()"
            ></textarea>
            <p v-if="titleError" :id="`${id}-title-error`" class="title-error">
              {{ titleError }}
            </p>
          </div>
          <MbTabs
            v-model="descriptionTab"
            :tabs="descriptionTabs"
            :label="t('item.field.description')"
          >
            <template #write>
              <div class="field">
                <label :for="`${id}-body`">{{ t('item.field.description') }}</label>
                <p :id="`${id}-body-help`" class="help">{{ t('item.description.help') }}</p>
                <textarea
                  :id="`${id}-body`"
                  v-model="body"
                  rows="8"
                  autocapitalize="sentences"
                  maxlength="100000"
                  :readonly="archived"
                  :aria-describedby="`${id}-body-help`"
                ></textarea>
              </div>
            </template>
            <template #preview>
              <MarkdownView v-if="body.trim()" class="description" :source="body" />
              <p v-else class="help">{{ t('item.description.empty') }}</p>
            </template>
          </MbTabs>
          <div v-if="!archived">
            <MbButton type="submit">{{ t('item.save') }}</MbButton>
          </div>
        </form>
      </div>

      <section class="properties" :aria-labelledby="`${id}-properties`">
        <h2 :id="`${id}-properties`">{{ t('item.properties') }}</h2>
        <ItemWatch v-if="account" :item-id="item.id" />
        <div class="field">
          <label :for="`${id}-status`">{{ t('item.field.status') }}</label>
          <select
            :id="`${id}-status`"
            :value="item.status_id"
            :disabled="archived"
            @change="setStatus"
          >
            <option v-for="status in statuses" :key="status.id" :value="status.id">
              {{ statusName(i18n, status) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-priority`">{{ t('item.field.priority') }}</label>
          <select
            :id="`${id}-priority`"
            :value="String(item.priority ?? 0)"
            :disabled="archived"
            @change="setPriority"
          >
            <option v-for="p in PRIORITIES" :key="p" :value="String(p)">
              {{ t('items.priority', { priority: String(p) }) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-cycle`">{{ t('item.field.cycle') }}</label>
          <select
            :id="`${id}-cycle`"
            :value="item.cycle_id ?? ''"
            :disabled="archived"
            @change="setCycle"
          >
            <option value="">{{ t('item.noCycle') }}</option>
            <option v-for="cycle in cycles" :key="cycle.id" :value="cycle.id">
              {{ t('item.cycleOption', { name: cycle.name, dates: cycleDates(i18n, cycle) }) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-release`">{{ t('item.field.release') }}</label>
          <select
            :id="`${id}-release`"
            :value="item.release_id ?? ''"
            :disabled="archived"
            @change="setRelease"
          >
            <option value="">{{ t('item.noRelease') }}</option>
            <optgroup v-if="releases.unreleased.length > 0" :label="t('releases.unreleased')">
              <option v-for="release in releases.unreleased" :key="release.id" :value="release.id">
                {{ release.name }}
              </option>
            </optgroup>
            <optgroup v-if="releases.released.length > 0" :label="t('releases.released')">
              <option v-for="release in releases.released" :key="release.id" :value="release.id">
                {{ release.name }}
              </option>
            </optgroup>
          </select>
        </div>
        <div class="dates">
          <div v-for="field in ['start_on', 'due_on'] as const" :key="field" class="field">
            <label :for="`${id}-${field}`">{{
              t(field === 'start_on' ? 'item.field.start' : 'item.field.due')
            }}</label>
            <div class="day">
              <input
                :id="`${id}-${field}`"
                type="date"
                :value="item[field] ?? ''"
                :min="field === 'due_on' ? (item.start_on ?? undefined) : undefined"
                :max="field === 'start_on' ? (item.due_on ?? undefined) : undefined"
                :disabled="archived"
                :aria-invalid="scheduleError?.field === field || undefined"
                :aria-describedby="
                  scheduleError?.field === field ? `${id}-schedule-error` : undefined
                "
                @change="dayChanged(field, $event)"
                @blur="settleDay(field, $event)"
                @keydown.enter="settleDay(field, $event)"
              />
              <MbMenuButton
                v-if="!archived"
                :items="quickDays"
                variant="quiet"
                align="end"
                class="quick-day"
                @select="quickDay(field, $event)"
              >
                <MbIcon name="more" />
                <span class="mb-visually-hidden">{{
                  t('item.quickDay.label', {
                    field: t(field === 'start_on' ? 'item.field.start' : 'item.field.due'),
                  })
                }}</span>
              </MbMenuButton>
            </div>
            <p
              v-if="scheduleError?.field === field"
              :id="`${id}-schedule-error`"
              class="field-error"
            >
              {{ scheduleError.message }}
            </p>
          </div>
        </div>
        <div class="field">
          <label :for="`${id}-estimate`">{{ t('item.field.estimate') }}</label>
          <input
            :id="`${id}-estimate`"
            type="number"
            inputmode="numeric"
            min="0"
            max="1000"
            step="1"
            :value="item.estimate ?? ''"
            :disabled="archived"
            :aria-invalid="scheduleError?.field === 'estimate' || undefined"
            :aria-describedby="
              scheduleError?.field === 'estimate' ? `${id}-schedule-error` : undefined
            "
            @change="setEstimate"
          />
          <p
            v-if="scheduleError?.field === 'estimate'"
            :id="`${id}-schedule-error`"
            class="field-error"
          >
            {{ scheduleError.message }}
          </p>
        </div>
        <div class="field">
          <label :for="`${id}-assignee`">{{ t('item.field.assignee') }}</label>
          <select
            :id="`${id}-assignee`"
            :value="item.assignee_actor_id ?? ''"
            :disabled="archived"
            @change="setAssignee"
          >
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
        <fieldset v-if="projectLabels.length > 0" class="label-choices">
          <legend>{{ t('item.field.labels') }}</legend>
          <div v-for="label in projectLabels" :key="label.id" class="choice">
            <input
              :id="`${id}-label-${label.id}`"
              type="checkbox"
              :checked="(item.label_ids ?? []).includes(label.id)"
              :disabled="archived"
              @change="toggleLabel(label.id, $event)"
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
        <ItemFields :item="item" :read-only="archived" />
        <ItemCustomFields v-if="account" :item="item" :read-only="archived" />
        <fieldset class="visibility">
          <legend>{{ t('item.field.visibility') }}</legend>
          <div class="choice">
            <input
              :id="`${id}-confidential`"
              type="checkbox"
              :checked="Boolean(item.confidential)"
              :disabled="archived"
              :aria-describedby="`${id}-confidential-help`"
              @change="toggleConfidential"
            />
            <label :for="`${id}-confidential`">{{ t('item.field.confidential') }}</label>
          </div>
          <p :id="`${id}-confidential-help`" class="help">{{ t('item.confidentialHelp') }}</p>
          <div class="field">
            <label :for="`${id}-embargo`">{{ t('item.field.embargo') }}</label>
            <p :id="`${id}-embargo-help`" class="help">{{ t('item.embargoHelp') }}</p>
            <input
              :id="`${id}-embargo`"
              type="datetime-local"
              :value="embargoInput"
              :disabled="archived"
              :aria-describedby="`${id}-embargo-help`"
              @change="setEmbargo"
            />
          </div>
        </fieldset>
        <ItemAccess
          v-if="account && (item.confidential || embargoed)"
          :item="item"
          :read-only="archived"
        />
        <dl v-if="history" class="history">
          <div>
            <dt>{{ t('item.history.created') }}</dt>
            <dd>
              {{
                history.creator
                  ? t('item.history.createdBy', {
                      date: formatTime(history.created),
                      name: history.creator.display_name,
                    })
                  : formatTime(history.created)
              }}
            </dd>
          </div>
          <div v-if="history.updated">
            <dt>{{ t('item.history.updated') }}</dt>
            <dd>{{ formatTime(history.updated) }}</dd>
          </div>
        </dl>
        <div v-if="!archived" class="danger">
          <MbButton v-if="moveTargets.length > 0" variant="secondary" @click="moving = true">{{
            t('item.move.button')
          }}</MbButton>
          <MbButton variant="secondary" @click="confirmingDelete = true">{{
            t('item.delete.button')
          }}</MbButton>
        </div>
      </section>

      <div class="more">
        <ItemLinks :item="item" :read-only="archived" />
        <ItemSimilar v-if="account" :item-id="item.id" :read-only="archived" />
        <ItemHierarchy :item="item" :project="project" :read-only="archived" />
        <ItemAttachments :item-id="item.id" :read-only="archived" />
        <ItemComments :item-id="item.id" :read-only="archived" />
        <ItemActivity v-if="account" :item="item" />
        <ItemAppPanels v-if="account" :item="item" :actor-id="account.account.actorId" />
      </div>
    </div>
    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('item.delete.title', { title: item.title })"
      :description="t('item.delete.description')"
      :close-label="t('item.delete.close')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="confirmingDelete = false">{{
          t('item.delete.cancel')
        }}</MbButton>
        <MbButton @click="deleteItem">{{ t('item.delete.confirm') }}</MbButton>
      </template>
    </MbDialog>
    <MoveItemDialog v-if="!archived" v-model:open="moving" :item="item" :targets="moveTargets" />
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.blocked-note {
  margin-block: calc(-1 * var(--mb-space-2)) var(--mb-space-4);
}

.archived-note,
.restricted-note {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-4);
  margin-block-end: var(--mb-space-2);
}

/*
 * The title is edited where it is read: a heading-sized field that wraps like a heading. Its edge
 * shows on hover and focus, so it reads as text until you reach for it.
 */
.title-field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  /* Set here, so the touch-screen rule that keeps fields at 16px or more (1em) keeps this size. */
  font-size: var(--mb-font-size-xl);
}

.title-input {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  margin: 0;
  margin-inline-start: calc(-1 * var(--mb-space-2));
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: var(--mb-radius-md);
  background-color: transparent;
  color: var(--mb-color-text);
  font: inherit;
  font-size: 1em;
  font-weight: 600;
  line-height: var(--mb-line-height-xl);
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
  resize: none;
}

@media (hover: hover) {
  .title-input:hover:not(:read-only) {
    border-color: var(--mb-color-border);
  }
}

.title-input:focus-visible,
.title-input:focus {
  border-color: var(--mb-color-border);
  background-color: var(--mb-color-raised);
}

.title-field.invalid .title-input {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.title-error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

@media (forced-colors: active) {
  .title-input {
    border-color: FieldText;
  }

  .title-field.invalid .title-input {
    border-color: Mark;
  }
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mb-space-6);
  align-items: start;
}

/* The properties follow the title and description, so on a narrow screen they come before
   links, comments and the rest; on a wide one they stand in a column beside both. */
@media (min-width: 48rem) {
  .layout {
    grid-template-columns: minmax(0, 1fr) 16rem;
    grid-template-rows: auto 1fr;
    grid-template-areas:
      'main properties'
      'more properties';
  }

  .main-column {
    grid-area: main;
  }

  .more {
    grid-area: more;
  }

  .properties {
    grid-area: properties;
  }
}

.history {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.history dt {
  font-weight: 600;
}

.history dd {
  margin: 0;
}

.danger {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  padding-block-start: var(--mb-space-4);
  border-block-start: 1px solid var(--mb-color-border);
}

.main-column,
.more {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-6);
  min-inline-size: 0;
}

.details,
.properties {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.properties {
  padding: var(--mb-space-5);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-surface);
}

.properties h2 {
  margin: 0;
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
  color: var(--mb-color-text-muted);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.description {
  min-block-size: var(--mb-control-md);
}

.field select,
.field input,
.field textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.field textarea {
  resize: vertical;
  line-height: 1.6;
}

.label-choices,
.visibility {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  border: 0;
}

/* Space the embargo field from the confidential help text above it, like the other fields. */
.visibility .field {
  margin-block-start: var(--mb-space-3);
}

.label-choices legend,
.visibility legend {
  margin-block-end: var(--mb-space-1);
  padding: 0;
  font-size: var(--mb-font-size-sm);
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
  flex: 1;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.swatch {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 0.125rem;
  flex: none;
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}

.day {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.day input {
  flex: 1;
  min-inline-size: 0;
}

.quick-day {
  flex: none;
}

.dates {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: var(--mb-space-3);
}

.field-error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.field select:focus-visible,
.field input:focus-visible,
.field textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}
</style>
