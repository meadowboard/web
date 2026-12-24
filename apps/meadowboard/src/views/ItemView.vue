<script setup lang="ts">
import { projectHome } from './project-home.ts';
import { branchName } from './branch-name.ts';
import { announce, MbButton, MbDialog, MbIcon, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { isApple, offerUndo } from '../undo.ts';
import { useEngine, useRecords, type Item, type Project, type Status } from '../workspace/index.ts';
import ItemAccess from './ItemAccess.vue';
import ItemActivity from './ItemActivity.vue';
import ItemAttachments from './ItemAttachments.vue';
import ItemComments from './ItemComments.vue';
import ItemFields from '../fields/ItemFields.vue';
import ItemCustomFields from './ItemCustomFields.vue';
import ItemClaim from './ItemClaim.vue';
import ItemCriteria from './ItemCriteria.vue';
import ItemWorklog from './ItemWorklog.vue';
import ItemRepeat from './ItemRepeat.vue';
import ItemLinks from './ItemLinks.vue';
import ItemSimilar from './ItemSimilar.vue';
import ItemPresence from './ItemPresence.vue';
import ItemProposals from './ItemProposals.vue';
import ItemWatch from './ItemWatch.vue';
import ItemVisibility from './ItemVisibility.vue';
import ItemAppPanels from '../app-ui/ItemAppPanels.vue';
import ItemPager from './ItemPager.vue';
import ItemTitle from './ItemTitle.vue';
import ItemPickers from './ItemPickers.vue';
import ItemDescription from './ItemDescription.vue';
import PageCrumbs from './PageCrumbs.vue';
import ItemHierarchy from './ItemHierarchy.vue';
import MoveItemDialog from './MoveItemDialog.vue';
import NewItemButton from './NewItemButton.vue';
import { useActorGroups } from './actors.ts';
import BlockedNote from './BlockedNote.vue';
import { useOpenBlockers } from './blockers.ts';
import { formatDay } from './releases.ts';
import { estimateChoices, estimateText, fitsScale } from './estimates.ts';
import NotFoundView from './NotFoundView.vue';
import { ago } from '../changes/when.ts';
import { formattingLocale } from '../i18n/locales.ts';
import ActorAvatar from './ActorAvatar.vue';
import { provenanceLens, toggleProvenanceLens } from './provenance-lens.ts';
import { provideShortcutScope } from './shortcut-scope.ts';
import { useCommand } from '../commands.ts';

const props = defineProps<{
  projectKey: string;
  itemId: string;
  /**
   * Shown in the panel beside a list: the panel has its own header, so the page drops its top
   * bar, its title is a level-2 heading, its shortcuts act only while focus is in it, and the
   * document title stays the list's.
   */
  peek?: boolean;
}>();
const i18n = useI18n();
const account = useAccount();
const { t } = i18n;
const engine = useEngine();
const id = useId();
// Below 48rem only: whether the properties after the six pickers are shown.
const allProperties = ref(false);

const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');

const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const item = computed(() =>
  items.value.find((i) => i.id === props.itemId && i.project_id === project.value?.id),
);
// The server rejects every change to an archived project's items, so offer none.
const archived = computed(() => Boolean(project.value?.archived_at));
/** The item itself is archived: lists leave it out, but it can still be changed. */
const itemArchived = computed(() => Boolean(item.value?.archived_at));
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const displayId = computed(() =>
  item.value?.number != null
    ? `${project.value?.key}-${item.value.number}`
    : t('items.numberPending'),
);

if (!props.peek) usePageTitle(() => item.value?.title ?? t('notFound.heading'));
const page = ref<HTMLElement>();
if (props.peek) provideShortcutScope(page);

const blockersOf = useOpenBlockers();

const titleEditor = ref<InstanceType<typeof ItemTitle>>();

/**
 * E edits the title, D goes to the due date and Shift+M moves the item to another project,
 * from anywhere on the page but a field or a dialog.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (props.peek && !(event.target instanceof Node && page.value?.contains(event.target))) return;
  const action =
    event.key === 'e' && !event.shiftKey
      ? 'title'
      : event.key === 'd' && !event.shiftKey
        ? 'due'
        : event.key === 'M' && event.shiftKey
          ? 'move'
          : undefined;
  if (event.repeat || !action || !singleKeyShortcuts.value || archived.value) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  if (action === 'move') {
    if (moveTargets.value.length === 0) return;
    event.preventDefault();
    moving.value = true;
    return;
  }
  if (action === 'due') {
    event.preventDefault();
    // On a phone the dates sit with the less used properties, which open first.
    allProperties.value = true;
    void nextTick(() => document.getElementById(`${id}-due_on`)?.focus());
    return;
  }
  if (!titleEditor.value) return;
  event.preventDefault();
  void titleEditor.value.edit();
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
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

/** Archives the item and offers Undo; the page stays, with a note and a Restore button. */
async function archiveItem() {
  const current = item.value;
  if (!current || current.archived_at) return;
  const archive = () => engine.mutate('archiveItem', { item_id: current.id }, base());
  const offer = () =>
    offerUndo(t, t('item.archive.done', { title: current.title }), {
      undo: () => engine.mutate('unarchiveItem', { item_id: current.id }),
      redo: async () => {
        await archive();
        offer();
      },
    });
  await archive();
  offer();
}

async function restoreItem() {
  const current = item.value;
  if (!current?.archived_at) return;
  await engine.mutate('unarchiveItem', { item_id: current.id }, base());
  announce(t('item.restore.done', { title: current.title }));
}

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

const { actors } = useActorGroups();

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
const since = (iso: string) => ago(iso, formattingLocale(i18n.locale.value));

/** Opens the new item dialog as a copy of this item. */
const duplicator = ref<{ startFrom: (source: Item) => void }>();

/** The page's More menu: what you do with the item as a whole. */
const moreItems = computed(() => [
  ...(item.value?.number != null
    ? [
        { id: 'copy-reference', label: t('items.row.copyReference'), icon: 'copy' as const },
        { id: 'copy-branch', label: t('item.copyBranch'), icon: 'copy' as const },
      ]
    : []),
  { id: 'copy-link', label: t('item.copyLink'), icon: 'link' as const },
  // Who set each value comes from the timeline, which needs a signed-in account.
  ...(account
    ? [
        {
          id: 'provenance',
          label: t('item.lens.menu'),
          type: 'checkbox' as const,
          checked: provenanceLens.value,
        },
      ]
    : []),
  ...(archived.value
    ? []
    : [
        ...(moveTargets.value.length > 0
          ? [
              {
                id: 'move',
                label: t('item.move.button'),
                icon: 'project' as const,
                // The key works only while single-key shortcuts are on.
                ...(singleKeyShortcuts.value
                  ? { keys: [[isApple ? '⇧' : 'Shift', 'M']], ariaKeys: 'Shift+M' }
                  : {}),
              },
            ]
          : []),
        { id: 'duplicate', label: t('item.duplicate.button'), icon: 'copy' as const },
        itemArchived.value
          ? { id: 'restore', label: t('item.restore.command'), icon: 'archive' as const }
          : { id: 'archive', label: t('item.archive.button'), icon: 'archive' as const },
        { id: 'delete', label: t('item.delete.button'), icon: 'trash' as const, danger: true },
      ]),
]);

async function onMore(choice: string) {
  if (choice === 'provenance')
    announce(t(toggleProvenanceLens() ? 'item.lens.on' : 'item.lens.off'));
  else if (choice === 'move') moving.value = true;
  else if (choice === 'duplicate' && item.value) duplicator.value?.startFrom(item.value);
  else if (choice === 'archive') await archiveItem();
  else if (choice === 'restore') await restoreItem();
  else if (choice === 'delete') confirmingDelete.value = true;
  else if (choice === 'copy-reference') await copy(displayId.value);
  else if (choice === 'copy-branch' && item.value)
    await copy(branchName(displayId.value, item.value.title));
  else {
    try {
      await navigator.clipboard.writeText(location.href);
      announce(t('item.linkCopied'));
    } catch {
      announce(t('item.linkNotCopied'));
    }
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    announce(t('items.row.referenceCopied', { reference: text }));
  } catch {
    announce(t('items.row.notCopied'));
  }
}

// The More menu's actions, in the command palette too, while this is the page on screen.
if (!props.peek) {
  useCommand({
    id: 'item.copyLink',
    label: 'item.copyLink',
    icon: 'link',
    run: () => void onMore('copy-link'),
  });
  useCommand({
    id: 'item.provenance',
    label: 'item.lens.menu',
    keys: { shown: 'Shift+P', aria: 'Shift+P', single: true },
    available: () => Boolean(account),
    run: () => void onMore('provenance'),
  });
  useCommand({
    id: 'item.move',
    label: 'item.move.button',
    icon: 'project',
    keys: { shown: 'Shift+M', aria: 'Shift+M', single: true },
    available: () => !archived.value && moveTargets.value.length > 0,
    run: () => void onMore('move'),
  });
  useCommand({
    id: 'item.duplicate',
    label: 'item.duplicate.button',
    icon: 'copy',
    available: () => !archived.value,
    run: () => void onMore('duplicate'),
  });
  useCommand({
    id: 'item.archive',
    label: 'item.archive.button',
    icon: 'archive',
    available: () => !archived.value && !itemArchived.value,
    run: () => void onMore('archive'),
  });
  useCommand({
    id: 'item.restore',
    label: 'item.restore.command',
    icon: 'archive',
    available: () => !archived.value && itemArchived.value,
    run: () => void onMore('restore'),
  });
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

/** The estimate scale of the item's project; sizes and Fibonacci numbers are picked from a list. */
const estimateScale = computed(() => project.value?.estimate_scale);
const estimateList = computed(() => estimateChoices(estimateScale.value));

async function setEstimate(event: Event) {
  const input = event.target as HTMLInputElement | HTMLSelectElement;
  const current = item.value;
  if (!current) return;
  const raw = input.value.trim();
  const estimate = raw === '' ? null : Number(raw);
  if (
    estimate !== null &&
    (('validity' in input && input.validity.badInput) || !fitsScale(estimateScale.value, estimate))
  ) {
    scheduleError.value = { field: 'estimate', message: t('item.estimateInvalid') };
    return;
  }
  scheduleError.value = undefined;
  if ((current.estimate ?? null) === estimate) return;
  await engine.mutate('updateItemFields', { item_id: current.id, fields: { estimate } }, base());
  announce(
    estimate === null
      ? t('item.estimateCleared')
      : t('item.estimateSetTo', { estimate: estimateText(i18n, estimateScale.value, estimate) }),
  );
}

/** An embargo that has not passed yet, by this device's clock. */
const embargoed = computed(() => {
  const at = item.value?.embargo_until;
  return Boolean(at && new Date(at).getTime() > Date.now());
});

/** The title or description the user is typing in, which others see as presence. */
const editingField = ref<string>();
function noteEditing(event: FocusEvent) {
  const target = event.target;
  if (archived.value) return;
  const field = target instanceof HTMLElement ? target.dataset.editing : undefined;
  editingField.value = field === 'title' || field === 'body_md' ? field : undefined;
}
</script>

<template>
  <div v-if="project && item" ref="page" :class="['item-page', { 'in-peek': peek }]">
    <div v-if="!peek" class="top-bar">
      <PageCrumbs
        class="crumbs"
        :links="[
          { label: t('projects.heading'), to: { name: 'projects' } },
          { label: project.name, to: projectHome(project) },
        ]"
        :current="displayId"
        :current-translate="false"
      />
      <div class="actions">
        <ItemPager :project="project" :item="item" />
        <MbMenuButton :items="moreItems" variant="quiet" align="end" @select="onMore">
          <MbIcon name="more" />
          <span class="mb-visually-hidden">{{ t('item.more') }}</span>
        </MbMenuButton>
      </div>
    </div>
    <BlockedNote class="blocked-note" :blockers="blockersOf(item)" />
    <div class="heading" @focusin="noteEditing" @focusout="editingField = undefined">
      <ItemTitle ref="titleEditor" :item="item" :read-only="archived" :level="peek ? 2 : 1" />
      <p v-if="history" class="byline">
        <span>
          <ActorAvatar
            v-if="history.creator"
            :actor="history.creator"
            size="xs"
            class="byline-avatar"
          />
          {{
            history.creator
              ? t('item.byline.createdBy', {
                  name: history.creator.display_name,
                  time: since(history.created),
                })
              : t('item.byline.created', { time: since(history.created) })
          }}
        </span>
        <span v-if="history.updated" class="byline-part">{{
          t('item.byline.updated', { time: since(history.updated) })
        }}</span>
      </p>
    </div>
    <ItemPresence v-if="account" :item-id="item.id" :editing="editingField" />
    <ItemClaim :item="item" :read-only="archived || itemArchived" />
    <p v-if="archived" class="archived-note">{{ t('item.archivedNote') }}</p>
    <p v-else-if="itemArchived" class="archived-note">
      {{ t('item.archive.note') }}
      <MbButton variant="quiet" size="sm" @click="restoreItem">{{
        t('item.restore.button')
      }}</MbButton>
    </p>
    <p v-if="item.confidential || embargoed" class="restricted-note">
      {{
        item.confidential
          ? t('item.restrictedNote.confidential')
          : t('item.restrictedNote.embargoed', { date: formatTime(item.embargo_until!) })
      }}
    </p>
    <ItemProposals v-if="account" :item="item" :read-only="archived || itemArchived" />

    <div class="layout">
      <div class="main-column" @focusin="noteEditing" @focusout="editingField = undefined">
        <ItemDescription :item="item" :read-only="archived" />
        <ItemCriteria :item="item" :read-only="archived" />
      </div>

      <section class="properties" :aria-labelledby="`${id}-properties`">
        <h2 :id="`${id}-properties`" class="mb-visually-hidden">{{ t('item.properties') }}</h2>
        <ItemWatch v-if="account" :item-id="item.id" />
        <ItemPickers :item="item" :statuses="statuses" :read-only="archived" />
        <ItemVisibility :item="item" :read-only="archived" />
        <ItemAccess
          v-if="account && (item.confidential || embargoed)"
          :item="item"
          :read-only="archived"
        />
        <!-- On a narrow screen the rest of the properties wait behind one button, so the
             description and the conversation are not pushed far down. -->
        <MbButton
          variant="quiet"
          size="sm"
          class="show-all"
          :aria-expanded="allProperties"
          :aria-controls="`${id}-more-properties`"
          @click="allProperties = !allProperties"
        >
          <MbIcon name="chevron-down" class="show-all-icon" />
          {{ t(allProperties ? 'item.fewerProperties' : 'item.allProperties') }}
        </MbButton>
        <div
          :id="`${id}-more-properties`"
          class="more-properties"
          :class="{ open: allProperties || scheduleError }"
        >
          <div class="schedule">
            <div v-for="field in ['start_on', 'due_on'] as const" :key="field" class="row">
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
            <ItemRepeat :item="item" :read-only="archived" />
            <div class="row">
              <label :for="`${id}-estimate`">{{
                t(estimateScale === 'hours' ? 'item.field.estimateHours' : 'item.field.estimate')
              }}</label>
              <select
                v-if="estimateList"
                :id="`${id}-estimate`"
                :value="item.estimate ?? ''"
                :disabled="archived"
                :aria-invalid="scheduleError?.field === 'estimate' || undefined"
                :aria-describedby="
                  scheduleError?.field === 'estimate' ? `${id}-schedule-error` : undefined
                "
                @change="setEstimate"
              >
                <option value="">{{ t('item.estimateNone') }}</option>
                <!-- An estimate set before the scale changed stays, so it is still shown. -->
                <option
                  v-if="item.estimate != null && !estimateList.includes(item.estimate)"
                  :value="item.estimate"
                >
                  {{ i18n.n(item.estimate) }}
                </option>
                <option v-for="value in estimateList" :key="value" :value="value">
                  {{ estimateText(i18n, estimateScale, value) }}
                </option>
              </select>
              <input
                v-else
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
          </div>
          <ItemFields :item="item" :read-only="archived" />
          <ItemCustomFields v-if="account" :item="item" :read-only="archived" />
          <ItemWorklog v-if="account" :item-id="item.id" :read-only="archived" />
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
        </div>
      </section>

      <div class="more">
        <!-- Empty, each of these is a quiet button, and the buttons share one row. -->
        <div class="relations">
          <ItemHierarchy :item="item" :project="project" :read-only="archived" />
          <ItemLinks :item="item" :read-only="archived" />
          <ItemAttachments :item-id="item.id" :read-only="archived" />
        </div>
        <ItemSimilar v-if="account" :item-id="item.id" :read-only="archived" />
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
    <NewItemButton v-if="!archived && project" ref="duplicator" :project="project">
      <template #trigger><span hidden /></template>
    </NewItemButton>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
/*
 * The page lays itself out by its own width, not the window's, so it reads the same wherever
 * it is shown: as the main page, or in a narrower panel beside a list.
 */
.item-page {
  container: item-page / inline-size;
}

.blocked-note {
  margin-block: 0 var(--mb-space-2);
}

.archived-note,
.restricted-note {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.top-bar {
  display: flex;
  /* One row: a long breadcrumb wraps inside itself, so the pager and More stay beside it. */
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  box-sizing: border-box;
  min-block-size: var(--mb-top-bar-height);
  /* Spans the main area edge to edge; the page gutter comes from App.vue. */
  margin-block: calc(-1 * var(--mb-page-gutter-block)) var(--mb-space-5);
  margin-inline: calc(-1 * var(--mb-page-gutter));
  padding-inline: var(--mb-page-gutter);
  border-block-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-bg);
}

/* Beside a wide page the bar stays in view; on a phone it scrolls away, leaving room to read. */
@media (width >= 40rem) {
  .top-bar {
    position: sticky;
    z-index: 2;
    inset-block-start: 0;
  }
}

.crumbs {
  flex: 0 1 auto;
  min-inline-size: 0;
}

.actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-2);
  margin-inline-start: auto;
}

.heading {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin-block-end: var(--mb-space-5);
}

.byline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.byline > span {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

/* A dot between the parts, drawn so it is not read aloud. */
.byline-part::before {
  content: '·' / '';
  margin-inline-end: var(--mb-space-2);
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mb-space-6);
  align-items: start;
}

/* The properties follow the title and description, so on a narrow screen they come before
   links, comments and the rest; on a wide one they stand in a column beside both. */
@container item-page (width >= 48rem) {
  .layout {
    grid-template-columns: minmax(0, 1fr) 17.5rem;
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

.relations {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-6) var(--mb-space-1);
}

/* A section with content takes the whole row; empty ones sit side by side as buttons. */
.relations > :not(.compact) {
  flex: 1 0 100%;
}

.relations > .compact {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  /* Quiet buttons line their text up with the text above. */
  margin-inline-start: calc(-1 * var(--mb-space-3));
}

.relations > .compact + .compact {
  margin-inline-start: 0;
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

.main-column,
.more {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-6);
  min-inline-size: 0;
}

.properties {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.properties {
  gap: var(--mb-space-5);
}

.more-properties {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
}

/* The rail has room for everything, so the button is only for narrow screens. */
.show-all {
  display: none;
  align-self: flex-start;
}

.show-all[aria-expanded='true'] .show-all-icon {
  transform: rotate(180deg);
}

@container item-page (width < 48rem) {
  .show-all {
    display: inline-flex;
  }

  .more-properties:not(.open) {
    display: none;
  }
}

@container item-page (width >= 48rem) {
  /* The rail stands beside the main column, divided by a hairline, and stays in view. */
  .properties {
    position: sticky;
    inset-block-start: calc(var(--mb-top-bar-height) + var(--mb-space-4));
    padding-inline-start: var(--mb-space-5);
    border-inline-start: 1px solid var(--mb-color-hairline);
  }
}

/* On a narrow screen the rail is a block of its own between the description and the rest. */
@container item-page (width < 48rem) {
  .properties {
    padding-block: var(--mb-space-4);
    border-block: 1px solid var(--mb-color-hairline);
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

.schedule {
  display: flex;
  flex-direction: column;
}

/* Rows like the pickers above: the label in a narrow column, the field beside it. */
.schedule .row {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.schedule label {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  overflow-wrap: anywhere;
}

.schedule input {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: var(--mb-space-2);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-sm);
  background-color: transparent;
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
}

@media (hover: hover) {
  .schedule input:hover:not(:disabled) {
    background-color: var(--mb-color-hover);
  }
}

.schedule input:focus-visible {
  border-color: var(--mb-color-border);
  background-color: var(--mb-color-raised);
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.schedule input[aria-invalid='true'] {
  border-color: var(--mb-color-danger);
}

@media (forced-colors: active) {
  .schedule input {
    border-color: FieldText;
  }
}

.schedule .field-error {
  grid-column: 2;
}

.field-error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}
</style>
