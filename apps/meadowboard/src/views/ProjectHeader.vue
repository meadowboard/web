<script setup lang="ts">
import { FAVORITES } from '@meadowboard/sync-core';
import { announce, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Project } from '../workspace/index.ts';
import { SHARED_FILTERS } from './item-filters.ts';
import NewItemButton from './NewItemButton.vue';

const props = defineProps<{
  project: Project;
  /**
   * A page inside the project, such as Settings. It becomes the last crumb and the page's
   * heading, and the project becomes a link. Without it the project name is the heading.
   */
  page?: string;
}>();
const { t } = useI18n();
const route = useRoute();
const router = useRouter();

// The list and the board share their search and cycle filters, so switching keeps them.
const sharedQuery = computed(() =>
  Object.fromEntries(
    SHARED_FILTERS.filter((name) => typeof route.query[name] === 'string').map((name) => [
      name,
      route.query[name],
    ]),
  ),
);

const projectLink = computed(() => ({
  name: 'project',
  params: { projectKey: props.project.key },
}));

// Favourites are personal and synced: one ordered list per person, at most 50.
interface Favorite {
  kind: string;
  id: string;
}
const MAX_FAVORITES = 50;
const engine = useEngine();
const favoriteRecords = useRecords<{ id: string; list?: Favorite[] }>(FAVORITES.kind);
const favorites = computed(
  () => favoriteRecords.value.find((record) => record.id === FAVORITES.id)?.list ?? [],
);
const starred = computed(() =>
  favorites.value.some((f) => f.kind === 'project' && f.id === props.project.id),
);

async function setStarred(on: boolean) {
  const others = favorites.value.filter(
    (f) => !(f.kind === 'project' && f.id === props.project.id),
  );
  if (on && others.length >= MAX_FAVORITES) {
    announce(t('project.favoritesFull', { max: MAX_FAVORITES }));
    return;
  }
  const list = on ? [...others, { kind: 'project', id: props.project.id }] : others;
  await engine.mutate('setFavorites', { favorites: list });
  announce(
    t(on ? 'project.favoriteAdded' : 'project.favoriteRemoved', { project: props.project.name }),
  );
}

const moreItems = computed(() => [
  { id: 'releases', label: t('project.releases'), icon: 'release' as const },
  { id: 'insights', label: t('project.insights'), icon: 'insights' as const },
  { id: 'settings', label: t('views.settings'), icon: 'settings' as const },
  { id: 'copy-link', label: t('project.copyLink'), icon: 'link' as const },
]);

async function onMore(id: string) {
  if (id === 'settings' || id === 'releases' || id === 'insights') {
    await router.push({ name: id, params: { projectKey: props.project.key } });
    return;
  }
  const url = new URL(router.resolve(projectLink.value).href, location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    announce(t('project.linkCopied'));
  } catch {
    announce(t('project.linkNotCopied'));
  }
}
</script>

<template>
  <div class="top-bar">
    <nav :aria-label="t('nav.breadcrumb')" class="crumbs">
      <ol>
        <li>
          <RouterLink :to="{ name: 'projects' }">{{ t('projects.heading') }}</RouterLink>
        </li>
        <li v-if="page">
          <MbIcon name="chevron-end" class="separator" />
          <RouterLink :to="projectLink">{{ project.name }}</RouterLink>
        </li>
        <li aria-current="page">
          <MbIcon name="chevron-end" class="separator" />
          <h1 tabindex="-1">{{ page ?? project.name }}</h1>
        </li>
      </ol>
    </nav>
    <MbIconButton
      icon="star"
      size="sm"
      class="star"
      :label="t('project.favorite')"
      :pressed="starred"
      @update:pressed="setStarred"
    />
    <p v-if="project.archived_at" class="archived">{{ t('project.archivedBadge') }}</p>
    <div class="actions">
      <NewItemButton v-if="!project.archived_at && !page" :project="project" />
      <MbMenuButton :items="moreItems" variant="quiet" align="end" @select="onMore">
        <MbIcon name="more" />
        <span class="mb-visually-hidden">{{ t('project.more') }}</span>
      </MbMenuButton>
    </div>
  </div>
  <nav v-if="!page" :aria-label="t('views.label')" class="views">
    <ul>
      <li>
        <RouterLink
          :to="{ name: 'project', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          <MbIcon name="layout-list" />
          <span class="view-label">{{ t('views.list') }}</span>
        </RouterLink>
      </li>
      <li>
        <RouterLink
          :to="{ name: 'backlog', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          <MbIcon name="inbox" />
          <span class="view-label">{{ t('views.backlog') }}</span>
        </RouterLink>
      </li>
      <li>
        <RouterLink
          :to="{ name: 'board', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          <MbIcon name="layout-board" />
          <span class="view-label">{{ t('views.board') }}</span>
        </RouterLink>
      </li>
      <li>
        <RouterLink
          :to="{ name: 'table', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          <MbIcon name="layout-table" />
          <span class="view-label">{{ t('views.table') }}</span>
        </RouterLink>
      </li>
      <li>
        <RouterLink
          :to="{ name: 'timeline', params: { projectKey: project.key }, query: sharedQuery }"
          exact-active-class="current"
        >
          <MbIcon name="layout-timeline" />
          <span class="view-label">{{ t('views.timeline') }}</span>
        </RouterLink>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
/*
 * The top bar holds where you are (the breadcrumb, whose last crumb is the page heading) and
 * what you can do here. It sticks to the top so both stay in reach while the work scrolls.
 */
.top-bar {
  position: sticky;
  z-index: 2;
  inset-block-start: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  box-sizing: border-box;
  min-block-size: var(--mb-top-bar-height);
  /* Spans the main area edge to edge; the page gutter comes from App.vue. */
  margin-block: calc(-1 * var(--mb-page-gutter-block)) var(--mb-space-3);
  margin-inline: calc(-1 * var(--mb-page-gutter));
  padding-inline: var(--mb-page-gutter);
  border-block-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-bg);
}

.crumbs {
  flex: 0 1 auto;
  min-inline-size: 0;
}

/* A starred project's star is filled, so the state shows in the shape too. */
.top-bar :deep(.star[aria-pressed='true'] .mb-icon) {
  fill: currentcolor;
}

.crumbs ol {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.crumbs li {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

.crumbs a {
  border-radius: var(--mb-radius-xs);
  color: var(--mb-color-text-muted);
  text-decoration: none;
}

@media (hover: hover) {
  .crumbs a:hover {
    color: var(--mb-color-text);
    text-decoration: underline;
  }
}

.separator {
  --mb-icon-size: 0.875rem;

  color: var(--mb-color-text-subtle);
}

/* The page heading is the last crumb: same size as the crumbs, set apart by weight and ink. */
.top-bar .crumbs h1 {
  margin: 0;
  color: var(--mb-color-text);
  font-family: inherit;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
  line-height: var(--mb-line-height-sm);
  letter-spacing: normal;
  overflow-wrap: anywhere;
}

.archived {
  margin: 0;
  padding-block: 0.0625rem;
  padding-inline: var(--mb-space-2);
  border: 1px dashed var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.actions {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin-inline-start: auto;
}

.views {
  margin-block-end: var(--mb-space-3);
  /* One row that never wraps; on a narrow screen it scrolls rather than pushing the work down. */
  max-inline-size: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}

.views ul {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: var(--mb-space-1);
  margin: 0;
  padding: var(--mb-space-1);
  list-style: none;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

.views a {
  /* Keeps a hidden view name inside its own link, so it never overlaps the next one. */
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  box-sizing: border-box;
  min-block-size: var(--mb-control-sm);
  padding-inline: 0.625rem;
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  text-decoration: none;
}

.views a:hover {
  color: var(--mb-color-text);
}

/* The current view is marked by a raised, outlined surface and weight, not colour alone. */
.views a.current {
  border-color: var(--mb-color-hairline);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
  font-weight: 650;
}

/*
 * On a phone, views other than the current one show only their icon; the name stays in the
 * link's accessible name, so it is still announced and found by voice control.
 */
@media (max-width: 30rem) {
  /*
   * On a phone the bar scrolls away with the page. Kept on top, it would cover half of the
   * row below it (the view tabs, then the work) and leave too little screen to read.
   */
  .top-bar {
    position: static;
  }

  .views a:not(.current) {
    padding-inline: 0.5rem;
  }

  .views a:not(.current) .view-label {
    position: absolute;
    margin: -1px;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}

@media (forced-colors: active) {
  .views a.current {
    border: 2px solid Highlight;
  }
}
</style>
