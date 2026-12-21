<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed, onMounted, onUnmounted, watch } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { normaliseKey } from './api.ts';
import { embedTheme, provideEmbedded } from './embed.ts';
import MeadowMeter from './MeadowMeter.vue';
import { categoryOf } from './roadmap.ts';
import { createPublicProjectState, providePublicProject } from './state.ts';

/**
 * A public project's roadmap or board for another site's page, in an iframe: a slim header with
 * the project's name and progress, and a link to the full public page. Links open in a new tab.
 */
const props = defineProps<{ projectKey: string }>();
const { t } = useI18n();
const route = useRoute();
const router = useRouter();

const state = createPublicProjectState(props.projectKey);
providePublicProject(state);
provideEmbedded();
const { snapshot, failure } = state;
onMounted(() => void state.reload());
const online = () => void state.reload();
onMounted(() => globalThis.addEventListener('online', online));
onUnmounted(() => globalThis.removeEventListener('online', online));

// The host page can ask for its own colour scheme; the visitor's saved choice is left alone.
const theme = embedTheme(location.search);
if (theme) {
  const more = globalThis.matchMedia?.('(prefers-contrast: more)').matches;
  document.documentElement.dataset.theme = more ? `high-contrast-${theme}` : theme;
}

const key = computed(() => normaliseKey(props.projectKey));
const project = computed(() => snapshot.value?.project);
const view = computed(() => (route.name === 'embed-board' ? 'board' : 'roadmap'));
const fullPage = computed(
  () =>
    router.resolve({
      name: view.value === 'board' ? 'public-board' : 'public-roadmap',
      params: { projectKey: key.value },
    }).href,
);
const totals = computed(() => {
  const value = snapshot.value;
  if (!value) return { done: 0, inProgress: 0, waiting: 0 };
  const statuses = new Map(value.statuses.map((status) => [status.id, status]));
  const count = (...categories: string[]) =>
    value.items.filter((item) => categories.includes(categoryOf(item, statuses))).length;
  return {
    done: count('done'),
    inProgress: count('in_progress', 'review'),
    waiting: count('todo', 'backlog'),
  };
});

watch(
  [project, view],
  () => {
    const name = project.value?.name;
    if (!name) return;
    const page =
      view.value === 'board'
        ? t('public.title.board', { project: name })
        : t('public.title.roadmap', { project: name });
    document.title = t('app.documentTitle', { page });
  },
  { immediate: true },
);
</script>

<template>
  <div class="embed">
    <header class="embed-header">
      <div class="embed-title">
        <h1 v-if="project" class="embed-name">
          {{ project.name }}
          <span class="embed-view">{{ t(`public.view.${view}`) }}</span>
        </h1>
        <p v-if="project" class="embed-growth">
          <MeadowMeter
            :done="totals.done"
            :in-progress="totals.inProgress"
            :waiting="totals.waiting"
            :slots="24"
          />
          <span>
            {{
              t('public.totals', {
                done: totals.done,
                inProgress: totals.inProgress,
                waiting: totals.waiting,
              })
            }}
          </span>
        </p>
      </div>
      <a class="embed-open" :href="fullPage" target="_blank" rel="noopener">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" focusable="false">
            <path class="blade" d="M4 29V20Q4 14 10 14V29Z" />
            <path class="blade" d="M13 29V10Q13 3 19 3V29Z" />
            <path class="blade blade--light" d="M22 29V15Q22 9 28 9V29Z" />
          </svg>
        </span>
        {{ t('public.embed.open') }}
        <MbIcon name="external" />
        <span class="mb-visually-hidden">{{ t('public.embed.newTab') }}</span>
      </a>
    </header>

    <main id="main" class="embed-main">
      <RouterView v-if="snapshot" />
      <section v-else-if="failure" class="problem" aria-labelledby="embed-problem">
        <h1 id="embed-problem" class="problem-heading">
          {{
            failure.kind === 'not-found'
              ? t('public.notFound.heading')
              : failure.kind === 'rate-limited'
                ? t('public.busy.heading')
                : t('public.offline.heading')
          }}
        </h1>
        <button
          v-if="failure.kind !== 'not-found'"
          type="button"
          class="retry"
          @click="state.reload()"
        >
          {{ t('public.retry') }}
        </button>
      </section>
      <p v-else class="loading" role="status">{{ t('public.loading') }}</p>
    </main>
  </div>
</template>

<style scoped>
.embed {
  --public-gutter: var(--mb-space-4);

  display: flex;
  flex-direction: column;
  min-block-size: 100dvh;
  background-color: var(--mb-color-bg);
}

.embed-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  padding-inline: var(--public-gutter);
  border-block-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-ground);
}

.embed-title {
  display: grid;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

.embed-name {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--mb-space-2);
  margin: 0;
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-xl);
  font-weight: 680;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.embed-view {
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-family);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  letter-spacing: 0;
}

.embed-growth {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.embed-open {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-2) var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font-weight: 550;
  text-decoration: none;
  white-space: nowrap;
}

@media (hover: hover) {
  .embed-open:hover {
    background-color: var(--mb-color-hover);
  }
}

.brand-mark svg {
  display: block;
  inline-size: 1.125rem;
  block-size: 1.125rem;
}

.blade {
  fill: var(--mb-color-status-fill);
}

.blade--light {
  fill: var(--mb-color-highlight-edge);
}

.embed-main {
  flex: 1;
  padding: var(--mb-space-5) var(--public-gutter);
}

.problem {
  display: grid;
  justify-items: start;
  gap: var(--mb-space-3);
}

.problem-heading {
  margin: 0;
  font-size: var(--mb-font-size-lg);
}

.retry {
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  font-weight: 550;
}

.loading {
  color: var(--mb-color-text-muted);
}

@media (forced-colors: active) {
  .blade,
  .blade--light {
    fill: CanvasText;
  }
}
</style>
