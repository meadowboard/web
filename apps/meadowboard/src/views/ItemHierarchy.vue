<script setup lang="ts">
import { announce, MbButton, MbIconButton, MbIcon, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import {
  compareRank,
  useEngine,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import NewItemButton from './NewItemButton.vue';
import { statusName } from './status-name.ts';

/** The parent and sub-items of `item`, which belongs to `project`. */
const props = defineProps<{ item: Item; project: Project; readOnly: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();

const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
const projectItems = computed(() => items.value.filter((i) => i.project_id === props.project.id));

const reference = (item: Item) =>
  item.number != null ? `${props.project.key}-${item.number}` : undefined;
const parent = computed(() =>
  props.item.parent_item_id
    ? projectItems.value.find((i) => i.id === props.item.parent_item_id)
    : undefined,
);
const children = computed(() =>
  projectItems.value.filter((i) => i.parent_item_id === props.item.id).toSorted(compareRank),
);
/** Done and total sub-items; cancelled ones count as neither. */
const childProgress = computed(() => {
  let done = 0;
  let total = 0;
  for (const child of children.value) {
    const category = statusById.value.get(child.status_id)?.category;
    if (category === 'cancelled') continue;
    total++;
    if (category === 'done') done++;
  }
  return { done, total };
});

/** Whether `candidate` is this item or below it, which the server refuses as a parent. */
function isSelfOrDescendant(candidate: Item): boolean {
  const seen = new Set<string>();
  for (let current: Item | undefined = candidate; current;) {
    if (current.id === props.item.id) return true;
    if (seen.has(current.id) || !current.parent_item_id) return false;
    seen.add(current.id);
    const parentId: string = current.parent_item_id;
    current = projectItems.value.find((i) => i.id === parentId);
  }
  return false;
}

function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

const section = ref<HTMLElement>();
const headingId = useId();
const target = ref('');
const targetError = ref<string>();

async function setParent() {
  const wanted = target.value.trim().toUpperCase();
  const candidate = projectItems.value.find((i) => reference(i)?.toUpperCase() === wanted);
  targetError.value =
    wanted.length === 0
      ? t('hierarchy.error.required', { key: props.project.key })
      : !candidate
        ? t('hierarchy.error.notFound', { reference: wanted, project: props.project.name })
        : isSelfOrDescendant(candidate)
          ? t('hierarchy.error.cycle')
          : undefined;
  if (targetError.value || !candidate) {
    section.value?.querySelector<HTMLElement>('form input')?.focus();
    return;
  }
  await engine.mutate(
    'updateItemFields',
    { item_id: props.item.id, fields: { parent_item_id: candidate.id } },
    base(),
  );
  target.value = '';
  choosing.value = false;
  announce(t('hierarchy.parentSet', { title: candidate.title }));
  // The form is replaced by the parent and its Remove button; keep focus there.
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-parent-remove]')?.focus();
}

async function removeParent() {
  const old = parent.value;
  await engine.mutate(
    'updateItemFields',
    { item_id: props.item.id, fields: { parent_item_id: null } },
    base(),
  );
  announce(t('hierarchy.parentRemoved', { title: old?.title ?? '' }));
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-parent-start]')?.focus();
}

/** The parent form stays folded behind one button until someone wants to set a parent. */
const choosing = ref(false);
/**
 * With no parent, no sub-items and no form open, the section is just its two buttons, Set parent
 * and New sub-item, in the row of quiet buttons under the description.
 */
const compact = computed(
  () => !props.readOnly && !parent.value && !choosing.value && children.value.length === 0,
);
async function startChoosing() {
  choosing.value = true;
  await nextTick();
  section.value?.querySelector<HTMLElement>('form input')?.focus();
}
async function stopChoosing() {
  choosing.value = false;
  target.value = '';
  targetError.value = undefined;
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-parent-start]')?.focus();
}
</script>

<template>
  <section
    ref="section"
    class="hierarchy"
    :class="{ compact }"
    :aria-labelledby="compact ? undefined : headingId"
  >
    <h2 v-if="!compact" :id="headingId">{{ t('hierarchy.heading') }}</h2>
    <MbButton v-if="compact" variant="quiet" data-parent-start @click="startChoosing">
      <MbIcon name="sub-item" />
      {{ t('hierarchy.setParent') }}
    </MbButton>
    <!-- The form's field is labelled "Parent item" already, so the heading is shown only without it. -->
    <h3 v-if="!compact && (parent || readOnly || !choosing)">{{ t('hierarchy.parent') }}</h3>
    <div v-if="parent" class="row">
      <span class="target">
        <span v-if="reference(parent)" class="reference" translate="no">{{
          reference(parent)
        }}</span
        >{{ ' ' }}
        <RouterLink
          :to="{ name: 'item', params: { projectKey: project.key, itemId: parent.id } }"
          >{{ parent.title }}</RouterLink
        >
      </span>
      <MbIconButton
        v-if="!readOnly"
        icon="close"
        size="sm"
        :label="t('hierarchy.removeParentLabel', { title: parent.title })"
        data-parent-remove
        @click="removeParent"
      />
    </div>
    <p v-else-if="readOnly" class="empty">{{ t('hierarchy.noParent') }}</p>
    <div v-else-if="!choosing && !compact" class="row">
      <p class="empty">{{ t('hierarchy.noParent') }}</p>
      <MbButton variant="quiet" data-parent-start @click="startChoosing">{{
        t('hierarchy.setParent')
      }}</MbButton>
    </div>
    <form v-else-if="choosing" class="add" novalidate @submit.prevent="setParent">
      <div class="target-field">
        <MbTextField
          v-model="target"
          :label="t('hierarchy.field.parent')"
          :description="t('hierarchy.field.parentHelp', { key: project.key })"
          :error="targetError"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          translate="no"
          enterkeyhint="done"
        />
      </div>
      <div>
        <MbButton type="submit" variant="secondary">{{ t('hierarchy.setParent') }}</MbButton>
      </div>
      <div>
        <MbButton variant="quiet" @click="stopChoosing">{{ t('hierarchy.cancel') }}</MbButton>
      </div>
    </form>
    <h3 v-if="!compact">{{ t('hierarchy.children') }}</h3>
    <div v-if="childProgress.total > 0" class="progress">
      <p class="summary">{{ t('hierarchy.progress', childProgress) }}</p>
      <!-- The text above says the same, so the bar is hidden from assistive technology. -->
      <progress
        :value="childProgress.done"
        :max="childProgress.total"
        aria-hidden="true"
      ></progress>
    </div>
    <p v-if="children.length === 0 && !compact" class="empty">{{ t('hierarchy.noChildren') }}</p>
    <ul v-else class="list">
      <li v-for="child in children" :key="child.id" class="row">
        <span class="target">
          <span v-if="reference(child)" class="reference" translate="no">{{
            reference(child)
          }}</span
          >{{ ' ' }}
          <RouterLink
            :to="{ name: 'item', params: { projectKey: project.key, itemId: child.id } }"
            >{{ child.title }}</RouterLink
          >
        </span>
        {{ ' ' }}
        <span v-if="statusById.get(child.status_id)" class="status">{{
          statusName(i18n, statusById.get(child.status_id)!)
        }}</span>
      </li>
    </ul>
    <!-- Patched in place, never remounted, so its dialog survives the section growing. -->
    <div v-if="!readOnly">
      <NewItemButton :project="project" :parent="item">
        <template #trigger="{ start }">
          <MbButton :variant="compact ? 'quiet' : 'secondary'" @click="start">
            <MbIcon v-if="compact" name="plus" />
            {{ t('newItem.subItemButton') }}
          </MbButton>
        </template>
      </NewItemButton>
    </div>
  </section>
</template>

<style scoped>
.progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
}

.summary {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.progress progress {
  flex: 1 1 8rem;
  max-inline-size: 16rem;
  block-size: 0.5rem;
  accent-color: var(--mb-color-accent);
}

.hierarchy {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

.hierarchy h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
}

.hierarchy h3 {
  margin: 0;
  font-size: var(--mb-font-size-md);
}

.empty {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-1);
}

.target {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.target a {
  color: var(--mb-color-link);
}

.reference,
.status {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.add {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-3);
}

.target-field {
  flex: 1 1 14rem;
}
</style>
