<script setup lang="ts">
import { announce, MbButton, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, useId, watch } from 'vue';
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
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { highlight } from './highlight.ts';
import PeekPanel from './PeekPanel.vue';
import { peekWidthCss, usePeek } from './peek.ts';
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

/** Projects whose name or key matches, by name; archived ones too, since they can be opened. */
const projectResults = computed(() => {
  if (!needle.value) return [];
  const locale = i18n.locale.value;
  const collator = new Intl.Collator(formattingLocale(locale));
  return projects.value
    .filter(
      (project) =>
        project.name.toLocaleLowerCase(locale).includes(needle.value) ||
        project.key.toLocaleLowerCase(locale) === needle.value,
    )
    .toSorted((a, b) => collator.compare(a.name, b.name));
});
const parts = (text: string) => highlight(text, needle.value, i18n.locale.value);
const countText = computed(() =>
  projectResults.value.length > 0
    ? t('search.found', { items: results.value.length, projects: projectResults.value.length })
    : t('search.count', { count: results.value.length }),
);

// Space on an item result shows it in the panel beside the results, as in a project's list.
const itemLink = (id: string) =>
  document.querySelector<HTMLElement>(`main .results li[data-item-id="${CSS.escape(id)}"] a`);
const peek = usePeek(() => results.value.map((result) => result.item), itemLink);
const peeked = computed(() => results.value.find((result) => result.item.id === peek.peekId.value));
const peekOrder = computed(() => results.value.map((result) => result.item.id));
async function onPeekGo(id: string) {
  peek.show(id);
  await nextTick();
  itemLink(id)?.scrollIntoView({ block: 'nearest' });
}
const itemIdOf = (link: HTMLElement | undefined) =>
  link?.closest<HTMLElement>('li[data-item-id]')?.dataset.itemId;

/**
 * Down from the field enters the results; in them, the arrows (and J and K with single-key
 * shortcuts on) move between results, Home and End go to the first and last, and / goes back
 * to the field.
 */
const resultLinks = () => [...document.querySelectorAll<HTMLElement>('main .results a')];
const field = () => document.querySelector<HTMLInputElement>('.search input');
function onFieldKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' || event.altKey || event.ctrlKey || event.metaKey) return;
  const first = resultLinks()[0];
  if (!first) return;
  event.preventDefault();
  first.focus();
}
function onResultsKeydown(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const links = resultLinks();
  const current = links.indexOf(event.target as HTMLElement);
  if (current < 0) return;
  const letters = singleKeyShortcuts.value;
  let next: number | undefined;
  if (event.key === 'ArrowDown' || (letters && event.key === 'j')) next = current + 1;
  else if (event.key === 'ArrowUp' || (letters && event.key === 'k')) next = current - 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = links.length - 1;
  else if (event.key === ' ' && peek.room.value) {
    const itemId = itemIdOf(links[current]);
    if (!itemId) return;
    event.preventDefault();
    peek.show(itemId);
    return;
  } else if (event.key === 'Escape' && peek.peekId.value) {
    event.preventDefault();
    void peek.close();
    return;
  } else if (event.key === '/') {
    event.preventDefault();
    field()?.focus();
    return;
  }
  if (next === undefined) return;
  event.preventDefault();
  const target = links[Math.max(0, Math.min(links.length - 1, next))];
  target?.focus();
  const itemId = itemIdOf(target);
  if (itemId) peek.follow(itemId);
}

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
watch([countText, needle], ([count, active], [oldCount, wasActive]) => {
  if (!active || (count === oldCount && active === wasActive)) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => announce(countText.value), 500);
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
      @keydown="onFieldKeydown"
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
    <p class="count">{{ countText }}</p>
    <div class="groups" @keydown="onResultsKeydown">
      <section v-if="projectResults.length > 0" :aria-labelledby="`${id}-projects`">
        <h2 :id="`${id}-projects`">{{ t('search.projects') }}</h2>
        <ul class="results">
          <li v-for="project in projectResults" :key="project.id">
            <RouterLink
              @click="recordSearch(query)"
              :to="{ name: 'project', params: { projectKey: project.key } }"
            >
              <span class="id" translate="no">{{ project.key }}</span>{{ ' '
              }}<span class="title"
                ><template v-for="(part, index) in parts(project.name)" :key="index"
                  ><mark v-if="part.match">{{ part.text }}</mark
                  ><template v-else>{{ part.text }}</template></template
                ></span
              >
            </RouterLink>
          </li>
        </ul>
      </section>
      <section
        v-if="results.length > 0"
        :aria-labelledby="projectResults.length > 0 ? `${id}-items` : undefined"
      >
        <h2 v-if="projectResults.length > 0" :id="`${id}-items`">{{ t('search.items') }}</h2>
        <ul class="results">
          <li v-for="result in results" :key="result.item.id" :data-item-id="result.item.id">
            <RouterLink
              :aria-current="peek.peekId.value === result.item.id ? 'true' : undefined"
              @click="recordSearch(query)"
              :to="{
                name: 'item',
                params: { projectKey: result.project.key, itemId: result.item.id },
              }"
            >
              <span v-if="result.id" class="id" translate="no">{{ result.id }}</span>{{ ' '
              }}<span class="title"
                ><template v-for="(part, index) in parts(result.item.title)" :key="index"
                  ><mark v-if="part.match">{{ part.text }}</mark
                  ><template v-else>{{ part.text }}</template></template
                ></span
              >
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
    </div>
    <PeekPanel
      v-if="peeked"
      :project="peeked.project"
      :item-id="peeked.item.id"
      :order="peekOrder"
      :style="{ '--mb-peek-width': peekWidthCss() }"
      @go="onPeekGo"
      @close="(refocus: boolean) => peek.close(refocus)"
    />
  </template>
</template>

<style scoped>
mark {
  background: none;
  color: inherit;
  font-weight: 650;
  text-decoration: underline 1px;
  text-underline-offset: 0.15em;
}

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
