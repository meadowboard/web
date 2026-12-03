<script setup lang="ts">
import { announce, MbTextField } from '@meadowboard/ui';
import { computed, onBeforeUnmount, useId, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import {
  compareRank,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import LabelChips from './LabelChips.vue';
import { cycleDates, useProjectCycles } from './cycles.ts';
import { useItemLabels } from './labels.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import { statusName } from './status-name.ts';

/** The cycle filter value for items in no cycle. */
const NO_CYCLE = 'none';

const props = defineProps<{ projectKey: string }>();
const captionId = useId();
const i18n = useI18n();
const { t } = i18n;

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const statuses = useRecords<Status>('status');

const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const items = computed(() =>
  allItems.value.filter((item) => item.project_id === project.value?.id).toSorted(compareRank),
);
const { ofItem } = useItemLabels();
const projectStatuses = computed(() =>
  statuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);

// Filters live in the URL, so a filtered list can be bookmarked and shared.
const route = useRoute();
const router = useRouter();
const queryValue = (name: string) => {
  const value = route.query[name];
  return typeof value === 'string' ? value : '';
};
function setQuery(name: string, value: string) {
  void router.replace({ query: { ...route.query, [name]: value || undefined } });
}
const search = computed({ get: () => queryValue('q'), set: (v) => setQuery('q', v) });
const statusFilter = computed({
  get: () => queryValue('status'),
  set: (v) => setQuery('status', v),
});
const cycleFilter = computed({
  get: () => queryValue('cycle'),
  set: (v) => setQuery('cycle', v),
});
const cycles = useProjectCycles(() => project.value?.id);
const filterId = useId();

const filtered = computed(() => {
  const needle = search.value.trim().toLocaleLowerCase(i18n.locale.value);
  return items.value.filter((item) => {
    if (statusFilter.value && item.status_id !== statusFilter.value) return false;
    const cycle = cycleFilter.value;
    if (cycle === NO_CYCLE ? item.cycle_id : cycle && item.cycle_id !== cycle) return false;
    if (!needle) return true;
    const id = item.number != null ? `${project.value?.key}-${item.number}` : '';
    return (
      item.title.toLocaleLowerCase(i18n.locale.value).includes(needle) ||
      id.toLocaleLowerCase(i18n.locale.value) === needle
    );
  });
});
const filtering = computed(
  () => search.value.trim() !== '' || statusFilter.value !== '' || cycleFilter.value !== '',
);

// Tell screen reader users how many items match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
watch([() => filtered.value.length, filtering], ([count, active], [oldCount, wasActive]) => {
  if (count === oldCount && active === wasActive) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => announce(t('items.filter.result', { count })), 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));
const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));

usePageTitle(() => project.value?.name ?? t('notFound.heading'));
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project" />
    <p v-if="items.length === 0" class="empty">{{ t('items.empty') }}</p>
    <form
      v-else
      role="search"
      class="filters"
      :aria-label="t('items.filter.label')"
      @submit.prevent
    >
      <MbTextField
        v-model="search"
        type="search"
        :label="t('items.filter.search')"
        autocomplete="off"
      />
      <div class="field">
        <label :for="`${filterId}-status`">{{ t('items.filter.status') }}</label>
        <select :id="`${filterId}-status`" v-model="statusFilter">
          <option value="">{{ t('items.filter.allStatuses') }}</option>
          <option v-for="status in projectStatuses" :key="status.id" :value="status.id">
            {{ statusName(i18n, status) }}
          </option>
        </select>
      </div>
      <div v-if="cycles.length > 0 || cycleFilter" class="field">
        <label :for="`${filterId}-cycle`">{{ t('items.filter.cycle') }}</label>
        <select :id="`${filterId}-cycle`" v-model="cycleFilter">
          <option value="">{{ t('items.filter.allCycles') }}</option>
          <option :value="NO_CYCLE">{{ t('items.filter.noCycle') }}</option>
          <option v-for="cycle in cycles" :key="cycle.id" :value="cycle.id">
            {{ t('item.cycleOption', { name: cycle.name, dates: cycleDates(i18n, cycle) }) }}
          </option>
        </select>
      </div>
    </form>
    <p v-if="items.length > 0 && filtered.length === 0" class="empty">
      {{ t('items.filter.none') }}
    </p>
    <!-- Focusable so keyboard users can scroll the table sideways on narrow screens. -->
    <div
      v-else-if="filtered.length > 0"
      class="table-scroll"
      role="region"
      tabindex="0"
      :aria-labelledby="captionId"
    >
      <table class="items">
        <caption :id="captionId" class="mb-visually-hidden">
          {{
            filtering
              ? t('items.captionFiltered', { project: project.name, count: filtered.length })
              : t('items.caption', { project: project.name, count: items.length })
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">{{ t('items.column.id') }}</th>
            <th scope="col">{{ t('items.column.title') }}</th>
            <th scope="col">{{ t('items.column.labels') }}</th>
            <th scope="col">{{ t('items.column.status') }}</th>
            <th scope="col">{{ t('items.column.priority') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in filtered" :key="item.id">
            <td class="id">
              <span v-if="item.number != null" translate="no"
                >{{ project.key }}-{{ item.number }}</span
              >
              <span v-else class="pending">{{ t('items.numberPending') }}</span>
            </td>
            <th scope="row" class="title">
              <RouterLink
                :to="{ name: 'item', params: { projectKey: project.key, itemId: item.id } }"
                >{{ item.title }}</RouterLink
              >
            </th>
            <td><LabelChips :labels="ofItem(item)" /></td>
            <td>{{ statusName(i18n, statusById.get(item.status_id)) }}</td>
            <td>{{ t('items.priority', { priority: String(item.priority ?? 0) }) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-4);
}

.filters > * {
  flex: 1 1 14rem;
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

.field select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.empty {
  color: var(--mb-color-text-muted);
}

.table-scroll {
  overflow-x: auto;
}

.items {
  inline-size: 100%;
  border-collapse: collapse;
}

.items th,
.items td {
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-border);
  text-align: start;
  vertical-align: top;
}

.items thead th {
  color: var(--mb-color-text-muted);
  font-weight: 600;
  white-space: nowrap;
}

.items .title {
  /* Keep titles readable on narrow screens; the region scrolls sideways instead. */
  min-inline-size: 12rem;
  font-weight: 400;
  overflow-wrap: break-word;
}

.items .title a {
  color: var(--mb-color-link);
}

.items .id {
  font-family: ui-monospace, monospace;
  white-space: nowrap;
}

.pending {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-family);
  white-space: normal;
}
</style>
