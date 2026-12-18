<script setup lang="ts">
import { announce, MbButton, MbTextField } from '@meadowboard/ui';
import { computed, onBeforeUnmount, useId, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecent } from '../recent.ts';
import { clearRecentSearches, recordSearch, useRecentSearches } from '../recent-searches.ts';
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
const id = useId();
const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));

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
  const collator = new Intl.Collator(formattingLocale(locale));
  return items.value
    .flatMap((item) => {
      const project = projectById.get(item.project_id);
      if (!project) return [];
      const id = item.number != null ? `${project.key}-${item.number}` : '';
      const found =
        item.title.toLocaleLowerCase(locale).includes(needle.value) ||
        id.toLocaleLowerCase(locale) === needle.value;
      return found ? [{ item, project, id, status: statusById.value.get(item.status_id) }] : [];
    })
    .toSorted(
      (a, b) =>
        collator.compare(a.project.name, b.project.name) ||
        (a.project.id < b.project.id ? -1 : a.project.id > b.project.id ? 1 : 0) ||
        compareRank(a.item, b.item),
    );
});

/** Shown before typing: searches that led somewhere, and items opened lately. */
const searches = useRecentSearches();
const recent = useRecent(20);
const recentItems = computed(() =>
  recent.value
    .flatMap((target) => (target.kind === 'item' ? [target] : []))
    .slice(0, 8)
    .map(({ item, project }) => ({
      item,
      project,
      id: item.number != null ? `${project.key}-${item.number}` : '',
      status: statusById.value.get(item.status_id),
    })),
);

function clearSearches() {
  clearRecentSearches();
  announce(t('search.recentSearches.cleared'));
  // The button is gone with the list; the field is where the person goes next.
  document.querySelector<HTMLInputElement>('.search input')?.focus();
}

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
  <template v-if="!needle">
    <p class="hint">{{ t('search.hint') }}</p>
    <section v-if="searches.length > 0" :aria-labelledby="`${id}-searches`">
      <div class="section-head">
        <h2 :id="`${id}-searches`">{{ t('search.recentSearches') }}</h2>
        <MbButton variant="quiet" size="sm" @click="clearSearches">{{
          t('search.recentSearches.clear')
        }}</MbButton>
      </div>
      <ul class="searches">
        <li v-for="search in searches" :key="search">
          <RouterLink :to="{ name: 'search', query: { q: search } }">{{ search }}</RouterLink>
        </li>
      </ul>
    </section>
    <section v-if="recentItems.length > 0" :aria-labelledby="`${id}-viewed`">
      <h2 :id="`${id}-viewed`">{{ t('search.recentlyViewed') }}</h2>
      <ul class="results">
        <li v-for="result in recentItems" :key="result.item.id">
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
    </section>
  </template>
  <template v-else>
    <p class="count">{{ t('search.count', { count: results.length }) }}</p>
    <ul v-if="results.length > 0" class="results">
      <li v-for="result in results" :key="result.item.id">
        <RouterLink
          @click="recordSearch(query)"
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

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
}

h2 {
  margin-block: var(--mb-space-6) var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

.section-head h2 {
  margin-block-end: 0;
}

section {
  max-inline-size: 44rem;
}

.searches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.searches a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
  color: var(--mb-color-link);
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
