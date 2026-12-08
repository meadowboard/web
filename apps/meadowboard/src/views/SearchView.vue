<script setup lang="ts">
import { announce, MbTextField } from '@meadowboard/ui';
import { computed, onBeforeUnmount, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import {
  compareRank,
  useRecords,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { statusName } from './status-name.ts';

const i18n = useI18n();
const { t } = i18n;
const route = useRoute();
const router = useRouter();
usePageTitle(() => t('search.heading'));

const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');

// The search lives in the URL (`q`), so it survives a reload and can be shared.
const query = computed({
  get: () => (typeof route.query.q === 'string' ? route.query.q : ''),
  set: (value) => void router.replace({ query: { ...route.query, q: value || undefined } }),
});
const needle = computed(() => query.value.trim().toLocaleLowerCase(i18n.locale.value));

/** Matching items in every project, by project name and then in each project's own order. */
const results = computed(() => {
  if (!needle.value) return [];
  const locale = i18n.locale.value;
  const projectById = new Map(projects.value.map((p) => [p.id, p]));
  const statusById = new Map(statuses.value.map((s) => [s.id, s]));
  const collator = new Intl.Collator(formattingLocale(locale));
  return items.value
    .flatMap((item) => {
      const project = projectById.get(item.project_id);
      if (!project) return [];
      const id = item.number != null ? `${project.key}-${item.number}` : '';
      const found =
        item.title.toLocaleLowerCase(locale).includes(needle.value) ||
        id.toLocaleLowerCase(locale) === needle.value;
      return found ? [{ item, project, id, status: statusById.get(item.status_id) }] : [];
    })
    .toSorted(
      (a, b) =>
        collator.compare(a.project.name, b.project.name) ||
        (a.project.id < b.project.id ? -1 : a.project.id > b.project.id ? 1 : 0) ||
        compareRank(a.item, b.item),
    );
});

// Tell screen reader users how many items match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
watch([() => results.value.length, needle], ([count, active], [oldCount, wasActive]) => {
  if (!active || (count === oldCount && active === wasActive)) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => announce(t('search.count', { count })), 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));
</script>

<template>
  <h1 tabindex="-1">{{ t('search.heading') }}</h1>
  <form role="search" class="search" :aria-label="t('search.label')" @submit.prevent>
    <MbTextField
      v-model="query"
      type="search"
      :label="t('search.field')"
      autocomplete="off"
      enterkeyhint="search"
    />
  </form>
  <p v-if="!needle" class="hint">{{ t('search.hint') }}</p>
  <template v-else>
    <p class="count">{{ t('search.count', { count: results.length }) }}</p>
    <ul v-if="results.length > 0" class="results">
      <li v-for="result in results" :key="result.item.id">
        <RouterLink
          :to="{
            name: 'item',
            params: { projectKey: result.project.key, itemId: result.item.id },
          }"
        >
          <span v-if="result.id" class="id" translate="no">{{ result.id }}</span>{{ ' '
          }}<span class="title">{{ result.item.title }}</span>
        </RouterLink>
        {{ ' ' }}
        <span class="context">{{
          t('search.context', {
            project: result.project.name,
            status: statusName(i18n, result.status),
          })
        }}</span>
      </li>
    </ul>
  </template>
</template>

<style scoped>
h1 {
  margin-block: 0 var(--mb-space-4);
}

.search {
  max-inline-size: 36rem;
}

.hint,
.count {
  margin-block: var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.results {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.results li {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding-block: var(--mb-space-1) var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-border);
}

.results a {
  display: inline-flex;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  align-items: center;
  color: var(--mb-color-link);
}

.id {
  font-family: ui-monospace, monospace;
}

.context {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
