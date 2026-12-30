<script setup lang="ts">
import { projectHome } from './project-home.ts';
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
  type Actor,
  type Comment,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { isKnownKind } from './actors.ts';
import MarkedText from './MarkedText.vue';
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

/** What the search looks in: everything, or one kind of result (`in` in the URL). */
const SCOPES = ['items', 'projects', 'comments', 'people'] as const;
type Scope = (typeof SCOPES)[number];
const scope = computed<Scope | undefined>(() =>
  SCOPES.find((candidate) => candidate === route.query.in),
);
function toggleScope(next: Scope) {
  void router.replace({ query: { ...route.query, in: scope.value === next ? undefined : next } });
}
const scopeLabel = (value: Scope) => t(`search.scope.${value}`);
const shows = (value: Scope) => scope.value === undefined || scope.value === value;

/** Projects whose name or key matches, by name; archived ones too, since they can be opened. */
const projectResults = computed(() => {
  if (!needle.value || !shows('projects')) return [];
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
const itemResults = computed(() => (shows('items') ? results.value : []));

/** How much of a comment shows before the match, so the match sits near the start. */
const LEAD = 40;
/** Comments that match, newest first, with a short passage around the first match. */
const comments = useRecords<Comment>('comment');
const actors = useRecords<Actor>('actor');
const actorById = computed(() => new Map(actors.value.map((actor) => [actor.id, actor])));
const commentResults = computed(() => {
  if (!needle.value || !shows('comments')) return [];
  const locale = i18n.locale.value;
  const itemById = new Map(items.value.map((item) => [item.id, item]));
  const projectById = new Map(projects.value.map((p) => [p.id, p]));
  return comments.value
    .flatMap((comment) => {
      const text = comment.body_md.replace(/\s+/gu, ' ').trim();
      const at = text.toLocaleLowerCase(locale).indexOf(needle.value);
      const item = itemById.get(comment.item_id);
      const project = item && projectById.get(item.project_id);
      if (at < 0 || !item || !project) return [];
      // Start the passage at a word boundary before the match.
      const from = at <= LEAD ? 0 : text.lastIndexOf(' ', at - LEAD) + 1 || at - LEAD;
      return [
        {
          comment,
          item,
          project,
          id: item.number != null ? `${project.key}-${item.number}` : '',
          passage: text.slice(from),
          cut: from > 0,
          author: comment.author_actor_id
            ? actorById.value.get(comment.author_actor_id)
            : undefined,
        },
      ];
    })
    .toSorted((a, b) => (b.comment.created_at ?? '').localeCompare(a.comment.created_at ?? ''));
});

/** People, agents and apps whose name matches, by name. */
const peopleResults = computed(() => {
  if (!needle.value || !shows('people')) return [];
  const locale = i18n.locale.value;
  const collator = new Intl.Collator(formattingLocale(locale));
  return actors.value
    .filter(
      (actor) =>
        !actor.erased && actor.display_name.toLocaleLowerCase(locale).includes(needle.value),
    )
    .toSorted((a, b) => collator.compare(a.display_name, b.display_name));
});

/** The groups that have results, in the order they show; headings name them when several do. */
const groups = computed(() =>
  (
    [
      ['projects', projectResults.value.length],
      ['items', itemResults.value.length],
      ['comments', commentResults.value.length],
      ['people', peopleResults.value.length],
    ] as const
  ).filter(([, count]) => count > 0),
);
const total = computed(() => groups.value.reduce((sum, [, count]) => sum + count, 0));
const headed = computed(() => groups.value.length > 1);
const countText = computed(() => {
  if (total.value === 0) return t('search.nothing', { query: query.value.trim() });
  const [only] = groups.value;
  if (groups.value.length === 1 && only?.[0] === 'items')
    return t('search.count', { count: total.value });
  return t('search.results', { count: total.value });
});

// Space on an item result shows it in the panel beside the results, as in a project's list.
const itemLink = (id: string) =>
  document.querySelector<HTMLElement>(`main .results li[data-item-id="${CSS.escape(id)}"] a`);
const peek = usePeek(() => itemResults.value.map((result) => result.item), itemLink);
const peeked = computed(() =>
  itemResults.value.find((result) => result.item.id === peek.peekId.value),
);
const peekOrder = computed(() => itemResults.value.map((result) => result.item.id));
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
  <div class="scopes" role="group" :aria-label="t('search.scope.label')">
    <MbButton
      v-for="value in SCOPES"
      :key="value"
      variant="secondary"
      size="sm"
      :pressed="scope === value"
      @click="toggleScope(value)"
      >{{ scopeLabel(value) }}</MbButton
    >
  </div>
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
        <li class="nav-row" v-for="result in recentItems" :key="result.item.id">
          <RouterLink
            class="row-link"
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
      <section
        v-if="projectResults.length > 0"
        :aria-labelledby="headed ? `${id}-projects` : undefined"
      >
        <h2 v-if="headed" :id="`${id}-projects`">{{ t('search.scope.projects') }}</h2>
        <ul class="results">
          <li class="nav-row" v-for="project in projectResults" :key="project.id">
            <RouterLink class="row-link" @click="recordSearch(query)" :to="projectHome(project)">
              <span class="id" translate="no">{{ project.key }}</span>{{ ' '
              }}<span class="title"><MarkedText :text="project.name" :needle="needle" /></span>
            </RouterLink>
          </li>
        </ul>
      </section>
      <section v-if="itemResults.length > 0" :aria-labelledby="headed ? `${id}-items` : undefined">
        <h2 v-if="headed" :id="`${id}-items`">{{ t('search.scope.items') }}</h2>
        <ul class="results">
          <li
            class="nav-row"
            v-for="result in itemResults"
            :key="result.item.id"
            :data-item-id="result.item.id"
          >
            <RouterLink
              class="row-link"
              :aria-current="peek.peekId.value === result.item.id ? 'true' : undefined"
              @click="recordSearch(query)"
              :to="{
                name: 'item',
                params: { projectKey: result.project.key, itemId: result.item.id },
              }"
            >
              <span v-if="result.id" class="id" translate="no">{{ result.id }}</span>{{ ' '
              }}<span class="title"><MarkedText :text="result.item.title" :needle="needle" /></span>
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
      <section
        v-if="commentResults.length > 0"
        :aria-labelledby="headed ? `${id}-comments` : undefined"
      >
        <h2 v-if="headed" :id="`${id}-comments`">{{ t('search.scope.comments') }}</h2>
        <ul class="results">
          <li v-for="result in commentResults" :key="result.comment.id" class="comment nav-row">
            <RouterLink
              class="row-link"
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
              result.author
                ? t('search.commentBy', { name: result.author.display_name })
                : t('search.comment')
            }}</span>
            <p class="passage">
              <template v-if="result.cut">{{ t('search.passageCut') }}</template
              ><MarkedText :text="result.passage" :needle="needle" />
            </p>
          </li>
        </ul>
      </section>
      <section
        v-if="peopleResults.length > 0"
        :aria-labelledby="headed ? `${id}-people` : undefined"
      >
        <h2 v-if="headed" :id="`${id}-people`">{{ t('search.scope.people') }}</h2>
        <ul class="results">
          <li class="nav-row" v-for="actor in peopleResults" :key="actor.id">
            <RouterLink
              class="row-link"
              @click="recordSearch(query)"
              :to="{ name: 'actor', params: { actorId: actor.id } }"
            >
              <span class="title"><MarkedText :text="actor.display_name" :needle="needle" /></span>
            </RouterLink>
            <template v-if="isKnownKind(actor.kind)">
              {{ ' ' }}
              <span class="context">{{ t(`team.kind.${actor.kind}`) }}</span>
            </template>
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
h1 {
  margin-block: 0 var(--mb-space-4);
}

.scopes {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-3);
}

.passage {
  display: -webkit-box;
  overflow: hidden;
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-muted);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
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
  border-block-end: 1px solid var(--mb-color-hairline);
}

.results a {
  display: inline-flex;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  align-items: center;
}

.id {
  flex: none;
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  white-space: nowrap;
}

.context {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
