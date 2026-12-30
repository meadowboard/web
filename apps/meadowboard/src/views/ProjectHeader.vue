<script setup lang="ts">
import { MbHelpTip, announce, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { projectMethod, type Project } from '../workspace/index.ts';
import { useFavorites } from './favorites.ts';
import ProjectFollow from './ProjectFollow.vue';
import { projectHome } from './project-home.ts';
import { SHARED_FILTERS, isFieldParam } from './item-filters.ts';
import { LAYOUT_ICONS, useOpenView, viewLocation } from './saved-views.ts';

const props = defineProps<{
  project: Project;
  /**
   * A page inside the project, such as Settings. It becomes the last crumb and the page's
   * heading, and the project becomes a link. Without it the project name is the heading.
   */
  page?: string;
  /** A section the page belongs to, such as Documents, shown as a crumb before the page. */
  section?: { label: string; to: RouteLocationRaw };
  /** What the page is for, behind a help button beside its heading. */
  help?: string;
}>();
const { t } = useI18n();
const route = useRoute();
// Following is personal and not synced, so it needs a signed-in account.
const account = useAccount();
const router = useRouter();

// Saved views come after the layouts. With one open, the layouts start afresh rather than
// taking the view's filters along.
const { view: openView, views: savedViews } = useOpenView(() => props.project);
const LAYOUTS = [
  { route: 'project', icon: 'layout-list', label: 'views.list' },
  { route: 'backlog', icon: 'inbox', label: 'views.backlog' },
  { route: 'board', icon: 'layout-board', label: 'views.board' },
  { route: 'table', icon: 'layout-table', label: 'views.table' },
  { route: 'timeline', icon: 'layout-timeline', label: 'views.timeline' },
  { route: 'calendar', icon: 'calendar', label: 'views.calendar' },
] as const;
// A Relay project's queues come first: they are where its people start.
const QUEUES = { route: 'queues', icon: 'sync', label: 'views.queues' } as const;
const layouts = computed(() =>
  projectMethod(props.project) === 'relay' ? [QUEUES, ...LAYOUTS] : LAYOUTS,
);

// The list and the board share their search and cycle filters, so switching keeps them.
const sharedQuery = computed(() =>
  openView.value
    ? {}
    : Object.fromEntries(
        [...SHARED_FILTERS, ...Object.keys(route.query).filter(isFieldParam)]
          .filter((name) => typeof route.query[name] === 'string')
          .map((name) => [name, route.query[name]]),
      ),
);

const projectLink = computed(() => projectHome(props.project));

// Favourites are personal and synced: one ordered list per person.
const { isFavorite, setFavorite } = useFavorites();
const starred = computed(() => isFavorite('project', props.project.id));
const setStarred = (on: boolean) =>
  setFavorite('project', props.project.id, on, props.project.name);

const moreItems = computed(() => [
  { id: 'project-updates', label: t('project.updates'), icon: 'comment' as const },
  { id: 'documents', label: t('project.documents'), icon: 'document' as const },
  { id: 'cycles', label: t('project.cycles'), icon: 'cycle' as const },
  { id: 'releases', label: t('project.releases'), icon: 'release' as const },
  { id: 'insights', label: t('project.insights'), icon: 'insights' as const },
  { id: 'settings', label: t('views.settings'), icon: 'settings' as const },
  { id: 'copy-link', label: t('project.copyLink'), icon: 'link' as const },
]);

async function onMore(id: string) {
  if (
    id === 'settings' ||
    id === 'cycles' ||
    id === 'releases' ||
    id === 'insights' ||
    id === 'project-updates' ||
    id === 'documents'
  ) {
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

/** The tabs can scroll on a phone: the current one is brought into view, the page stays put. */
const tabs = ref<HTMLElement>();
function showCurrentTab() {
  const list = tabs.value;
  const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
  if (!list || !current) return;
  const outer = list.getBoundingClientRect();
  const inner = current.getBoundingClientRect();
  if (inner.left < outer.left) list.scrollLeft += inner.left - outer.left;
  else if (inner.right > outer.right) list.scrollLeft += inner.right - outer.right;
}
onMounted(showCurrentTab);
watch(() => route.fullPath, showCurrentTab, { flush: 'post' });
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
        <li v-if="page && section">
          <MbIcon name="chevron-end" class="separator" />
          <RouterLink :to="section.to">{{ section.label }}</RouterLink>
        </li>
        <li aria-current="page">
          <MbIcon name="chevron-end" class="separator" />
          <h1 tabindex="-1">{{ page ?? project.name }}</h1>
        </li>
      </ol>
    </nav>
    <MbHelpTip v-if="page && help" :label="t('help.about', { topic: page })" :text="help" />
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
      <ProjectFollow v-if="account && !page" :project-id="project.id" />
      <MbMenuButton :items="moreItems" variant="quiet" align="end" @select="onMore">
        <MbIcon name="more" />
        <span class="mb-visually-hidden">{{ t('project.more') }}</span>
      </MbMenuButton>
    </div>
  </div>
  <!-- The view tabs share a row with the page's own tools (filter, display, saved views). -->
  <div v-if="!page" class="view-row">
    <nav ref="tabs" :aria-label="t('views.label')" class="views">
      <ul>
        <li v-for="layout in layouts" :key="layout.route">
          <RouterLink
            v-slot="{ href, navigate, isExactActive }"
            :to="{ name: layout.route, params: { projectKey: project.key }, query: sharedQuery }"
            custom
          >
            <a
              :href="href"
              :class="{ current: isExactActive && !openView }"
              :aria-current="isExactActive && !openView ? 'page' : undefined"
              @click="navigate"
            >
              <MbIcon :name="layout.icon" />
              <span class="view-label">{{ t(layout.label) }}</span>
            </a>
          </RouterLink>
        </li>
        <li v-for="saved in savedViews" :key="saved.id" class="saved">
          <RouterLink v-slot="{ href, navigate }" :to="viewLocation(saved, project)" custom>
            <a
              :href="href"
              :class="{ current: openView?.id === saved.id }"
              :aria-current="openView?.id === saved.id ? 'page' : undefined"
              @click="navigate"
            >
              <MbIcon :name="LAYOUT_ICONS[saved.layout]" />
              <span class="view-label" translate="no">{{ saved.name }}</span>
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>
    <slot name="tools" />
  </div>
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
  /*
   * One row: a breadcrumb too long for it wraps inside itself, so the star and More stay beside
   * it instead of dropping to a row of their own.
   */
  flex-wrap: nowrap;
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

/* A starred project's star is filled: the shape says it, so it needs no ring or tint. */
.top-bar :deep(.star[aria-pressed='true']) {
  border-color: transparent;
  background-color: transparent;
  box-shadow: none;
}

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

/*
 * The tabs and the tools share one row, the tools at its end. When the row is too narrow for
 * both, the tools drop below the tabs. It is also the container the tools size their labels by.
 */
.view-row {
  container-type: inline-size;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-end: var(--mb-space-3);
}

.views {
  flex: 0 1 auto;
  min-inline-size: 0;
  /* One row that never wraps; on a narrow screen it scrolls rather than pushing the work down. */
  max-inline-size: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

.views ul {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: var(--mb-space-1);
  margin: 0;
  padding: var(--mb-space-1);
  list-style: none;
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

@media (hover: hover) {
  .views a:hover {
    color: var(--mb-color-text);
  }
}

/* The current view is marked by a raised, outlined surface and weight, not colour alone. */
/* Saved views follow the layouts, set apart by a hairline. */
.views li:not(.saved) + li.saved {
  padding-inline-start: var(--mb-space-1);
  border-inline-start: 1px solid var(--mb-color-hairline);
}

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
@media (width < 40rem) {
  /* Only the page above and this one, so the breadcrumb stays on one line. */
  .crumbs li:nth-last-child(n + 3),
  .crumbs li:nth-last-child(2) .separator {
    display: none;
  }

  /*
   * The tabs scroll in what the tools leave, so both stay on one line. Filter chips need the
   * whole width, so with them the tools take a line of their own.
   */
  .view-row:not(:has(.filters > *)) {
    flex-wrap: nowrap;
  }

  .view-row:not(:has(.filters > *)) .views {
    flex: 1 1 0;
  }
}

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
