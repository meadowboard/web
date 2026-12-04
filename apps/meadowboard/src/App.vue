<script setup lang="ts">
import { MbLiveRegion } from '@meadowboard/ui';
import { computed, nextTick, ref } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useI18n } from './i18n/index.ts';
import CommandPalette from './CommandPalette.vue';
import SyncState from './SyncState.vue';
import UpdatePrompt from './UpdatePrompt.vue';
import { useRecords, type Project } from './workspace/index.ts';

const { t, locale } = useI18n();
const main = ref<HTMLElement>();

const route = useRoute();
// The sidebar marks the section and project the current page belongs to, even on nested pages
// such as an item or the board.
const currentProject = computed(() => route.params.projectKey);
const inProjects = computed(() => route.path.startsWith('/projects'));

// Active projects, for quick switching from the sidebar.
const allProjects = useRecords<Project>('project');
const projects = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return allProjects.value
    .filter((project) => !project.archived_at)
    .toSorted((a, b) => collator.compare(a.name, b.name));
});

// After client-side navigation, move focus to the new page's heading so screen readers
// announce it and keyboard users start from the top of the new content.
useRouter().afterEach(async (to, from) => {
  // A query-only change (such as a filter) is not a new page; leave focus where it is.
  if (!from.matched.length || to.path === from.path) return;
  await nextTick();
  (main.value?.querySelector<HTMLElement>('h1') ?? main.value)?.focus();
});
</script>

<template>
  <a class="skip-link" href="#main">{{ t('app.skipToMain') }}</a>
  <UpdatePrompt />
  <div class="app-shell">
    <header class="app-header">
      <span class="brand" translate="no">
        <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" width="26" height="26">
          <path class="blade" d="M4 29V20Q4 14 10 14V29Z" />
          <path class="blade" d="M13 29V10Q13 3 19 3V29Z" />
          <path class="blade blade--light" d="M22 29V15Q22 9 28 9V29Z" />
        </svg>
        <span>meadowboard</span>
      </span>
      <CommandPalette />
      <nav :aria-label="t('nav.main')" class="app-nav">
        <ul>
          <li>
            <RouterLink :to="{ name: 'projects' }" :class="{ 'is-current': inProjects }">
              <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="18" height="18">
                <rect x="3.5" y="4" width="7" height="16" rx="2" />
                <rect x="13.5" y="4" width="7" height="10" rx="2" />
              </svg>
              {{ t('projects.heading') }}
            </RouterLink>
          </li>
          <li>
            <RouterLink :to="{ name: 'team' }">
              <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="18" height="18">
                <circle cx="9" cy="8.5" r="3.5" />
                <path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" />
                <rect x="15" y="5" width="6" height="6" rx="1.5" />
              </svg>
              {{ t('team.heading') }}
            </RouterLink>
          </li>
          <li>
            <RouterLink :to="{ name: 'search' }">
              <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="18" height="18">
                <circle cx="11" cy="11" r="6.5" />
                <path d="m20 20-4.2-4.2" />
              </svg>
              {{ t('search.heading') }}
            </RouterLink>
          </li>
          <li>
            <RouterLink :to="{ name: 'preferences' }">
              <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="18" height="18">
                <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
                <circle cx="15" cy="7" r="2" />
                <circle cx="9" cy="17" r="2" />
              </svg>
              {{ t('preferences.heading') }}
            </RouterLink>
          </li>
        </ul>
      </nav>
      <nav v-if="projects.length > 0" :aria-label="t('nav.projects')" class="project-nav">
        <ul>
          <li v-for="project in projects" :key="project.id">
            <RouterLink
              :to="{ name: 'project', params: { projectKey: project.key } }"
              :class="{ 'is-current': currentProject === project.key }"
            >
              <span class="project-key" translate="no">{{ project.key }}</span>
              <span class="project-name">{{ project.name }}</span>
            </RouterLink>
          </li>
        </ul>
      </nav>
      <SyncState />
    </header>
    <main id="main" ref="main" class="app-main" tabindex="-1">
      <RouterView />
    </main>
  </div>
  <MbLiveRegion />
</template>

<style scoped>
.skip-link {
  position: absolute;
  inset-block-start: var(--mb-space-2);
  inset-inline-start: var(--mb-space-2);
  z-index: 20;
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-4);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-highlight);
  color: var(--mb-color-on-highlight);
  font-weight: 600;
  transform: translateY(-200%);
}

.skip-link:focus {
  transform: none;
}

.app-shell {
  display: grid;
  grid-template-columns: 14rem minmax(0, 1fr);
  min-block-size: 100vh;
  min-block-size: 100dvh;
}

.app-header {
  position: sticky;
  inset-block-start: 0;
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
  box-sizing: border-box;
  block-size: 100vh;
  block-size: 100dvh;
  overflow-y: auto;
  padding-block: var(--mb-space-5);
  padding-inline: var(--mb-space-3);
  border-inline-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-surface);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  align-self: flex-start;
  min-block-size: var(--mb-target-size);
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  font-family: var(--mb-font-display);
  font-size: 1.125rem;
  font-weight: 650;
  letter-spacing: -0.03em;
  text-decoration: none;
}

.blade {
  fill: var(--mb-color-accent);
}

.blade--light {
  fill: var(--mb-color-person);
  opacity: 0.75;
}

.app-header :deep(.palette-button) {
  inline-size: 100%;
}

.app-nav ul,
.project-nav ul {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.app-nav a,
.project-nav a {
  display: flex;
  align-items: center;
  gap: var(--mb-space-3);
  min-block-size: var(--mb-target-size-compact);
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  text-decoration: none;
}

.app-nav svg {
  flex: none;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.app-nav a:hover,
.project-nav a:hover {
  background-color: var(--mb-color-hairline);
}

/* The current place is marked by a surface and weight, not by colour alone: the section gets
   a raised pill, the open project a filled one. */
.app-nav a.router-link-active,
.app-nav a.is-current {
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  font-weight: 650;
}

.project-nav a.is-current {
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  font-weight: 650;
}

.project-nav {
  padding-block-start: var(--mb-space-4);
  border-block-start: 1px solid var(--mb-color-hairline);
}

.project-key {
  flex: none;
  min-inline-size: 2.5rem;
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

.is-current .project-key {
  color: inherit;
}

.project-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-header :deep(.sync-state) {
  margin-block-start: auto;
  margin-inline-start: 0;
  padding-inline: var(--mb-space-3);
}

.app-main {
  box-sizing: border-box;
  min-inline-size: 0;
  inline-size: 100%;
  max-inline-size: 110rem;
  padding-block: var(--mb-space-6) calc(var(--mb-space-8) + env(safe-area-inset-bottom));
  padding-inline: max(
    clamp(var(--mb-space-4), 3vw, var(--mb-space-8)),
    env(safe-area-inset-left),
    env(safe-area-inset-right)
  );
}

.app-main:focus {
  outline: none;
}

.app-main :deep(h1) {
  margin-block: 0 var(--mb-space-4);
  font-size: var(--mb-font-size-display);
}

/* Narrow screens: the sidebar becomes a top bar and the project list moves to its page. */
@media (width < 60rem) {
  .app-shell {
    display: block;
  }

  .app-header {
    position: static;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--mb-space-2) var(--mb-space-3);
    block-size: auto;
    /* Clear the notch and rounded corners when installed full screen. */
    padding-block: max(var(--mb-space-2), env(safe-area-inset-top)) var(--mb-space-2);
    padding-inline: max(var(--mb-space-3), env(safe-area-inset-left), env(safe-area-inset-right));
    border-inline-end: 0;
    border-block-end: 1px solid var(--mb-color-hairline);
  }

  .app-header :deep(.palette-button) {
    inline-size: auto;
    margin-inline-start: auto;
  }

  .app-nav {
    flex-basis: 100%;
  }

  .app-nav ul {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .app-nav a {
    min-block-size: var(--mb-target-size);
  }

  .project-nav {
    display: none;
  }

  .app-header :deep(.sync-state) {
    flex-basis: 100%;
    margin-block-start: 0;
  }
}

@media (forced-colors: active) {
  .app-nav a.router-link-active,
  .app-nav a.is-current,
  .project-nav a.is-current {
    outline: 2px solid Highlight;
  }

  .project-nav a.is-current {
    background-color: Highlight;
    color: HighlightText;
  }

  .blade {
    fill: CanvasText;
  }
}
</style>
