<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed, onMounted, onUnmounted, shallowRef, watch } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { normaliseKey } from './api.ts';
import { fullTime, relativeTime } from './format.ts';
import EmbedCode from './EmbedCode.vue';
import MeadowMeter from './MeadowMeter.vue';
import { categoryOf } from './roadmap.ts';
import { createPublicProjectState, providePublicProject } from './state.ts';

/**
 * The frame of a public project's pages, for anyone with the link: the project's name, how far
 * along it is, and its Roadmap and Board. Nothing here needs an account, and nothing can be
 * changed.
 */
const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;
const route = useRoute();

const state = createPublicProjectState(props.projectKey);
providePublicProject(state);
const { snapshot, failure, loading } = state;
onMounted(() => void state.reload());

// When the connection comes back, the page loads the current state by itself.
const online = () => void state.reload();
onMounted(() => globalThis.addEventListener('online', online));
onUnmounted(() => globalThis.removeEventListener('online', online));

// "Updated 5 minutes ago" stays true while the page is open.
const now = shallowRef(new Date());
const tick = setInterval(() => (now.value = new Date()), 30_000);
onUnmounted(() => clearInterval(tick));

const key = computed(() => normaliseKey(props.projectKey));
const project = computed(() => snapshot.value?.project);
const onItem = computed(() => route.name === 'public-item');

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

// The masthead shows the description's first paragraph; the rest is for people who open it.
const summary = computed(() => project.value?.description_md.split(/\n\s*\n/u)[0]?.trim() ?? '');

// A stale copy is shown only with a note saying so.
const stale = computed(() => Boolean(snapshot.value && failure.value));
const retryIn = computed(() =>
  failure.value?.kind === 'rate-limited' ? failure.value.retryAfter : undefined,
);

watch(
  [project, () => route.name],
  () => {
    const name = project.value?.name;
    if (!name) return;
    if (route.name === 'public-item') return; // The item page sets its own title.
    const page =
      route.name === 'public-board'
        ? t('public.title.board', { project: name })
        : t('public.title.roadmap', { project: name });
    document.title = t('app.documentTitle', { page });
  },
  { immediate: true },
);
</script>

<template>
  <a class="skip-link" href="#main">{{ t('app.skipToMain') }}</a>
  <div class="public-shell">
    <header :class="['masthead', { 'masthead--compact': onItem }]">
      <div class="masthead-bar">
        <span class="brand" translate="no">
          <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32">
            <path class="blade" d="M4 29V20Q4 14 10 14V29Z" />
            <path class="blade" d="M13 29V10Q13 3 19 3V29Z" />
            <path class="blade blade--light" d="M22 29V15Q22 9 28 9V29Z" />
          </svg>
          <span>meadowboard</span>
        </span>
        <a class="sign-in" :href="`/projects/${encodeURIComponent(key)}`">
          {{ t('public.signIn') }}
        </a>
      </div>

      <div v-if="project" class="masthead-body">
        <p class="eyebrow">
          <span class="key" translate="no">{{ project.key }}</span>
          <span class="public-tag">{{ t('public.badge') }}</span>
        </p>
        <p v-if="onItem" class="project-name">
          <RouterLink :to="{ name: 'public-roadmap', params: { projectKey: key } }">
            {{ project.name }}
          </RouterLink>
        </p>
        <template v-else>
          <h1 class="project-name" tabindex="-1">{{ project.name }}</h1>
          <div v-if="summary" class="summary">
            <MarkdownView :source="summary" :heading-level="2" />
          </div>
          <div class="growth">
            <MeadowMeter
              :done="totals.done"
              :in-progress="totals.inProgress"
              :waiting="totals.waiting"
              :slots="48"
              size="lg"
            />
            <p class="growth-text">
              {{
                t('public.totals', {
                  done: totals.done,
                  inProgress: totals.inProgress,
                  waiting: totals.waiting,
                })
              }}
              <span class="dot" aria-hidden="true">·</span>
              <time :datetime="snapshot!.fetchedAt" :title="fullTime(i18n, snapshot!.fetchedAt)">
                {{ t('public.loadedAt', { when: relativeTime(i18n, snapshot!.fetchedAt, now) }) }}
              </time>
            </p>
          </div>
          <div class="view-row">
            <nav class="views" :aria-label="t('public.views')">
              <RouterLink
                :to="{ name: 'public-roadmap', params: { projectKey: key } }"
                class="view-link"
                exact-active-class="is-current"
              >
                <MbIcon name="roadmap" />
                {{ t('public.view.roadmap') }}
              </RouterLink>
              <RouterLink
                :to="{ name: 'public-board', params: { projectKey: key } }"
                class="view-link"
                exact-active-class="is-current"
              >
                <MbIcon name="layout-board" />
                {{ t('public.view.board') }}
              </RouterLink>
            </nav>
            <EmbedCode :project-key="key" :project-name="project.name" />
          </div>
        </template>
      </div>
    </header>

    <main id="main" class="public-main" tabindex="-1">
      <p v-if="stale" class="notice" role="status">
        <MbIcon name="offline" />
        <span>
          {{
            failure?.kind === 'rate-limited'
              ? t('public.staleBusy', { seconds: retryIn ?? 0, hasSeconds: retryIn ? 'yes' : 'no' })
              : t('public.staleOffline', { when: relativeTime(i18n, snapshot!.fetchedAt, now) })
          }}
        </span>
      </p>

      <RouterView v-if="snapshot" />

      <section v-else-if="failure" class="problem" aria-labelledby="public-problem">
        <svg class="problem-art" viewBox="0 0 48 24" aria-hidden="true" focusable="false">
          <rect x="4" y="18" width="9" height="5" rx="2" />
          <rect x="19.5" y="18" width="9" height="5" rx="2" />
          <rect x="35" y="18" width="9" height="5" rx="2" />
        </svg>
        <h1 id="public-problem" class="problem-heading" tabindex="-1">
          {{
            failure.kind === 'not-found'
              ? t('public.notFound.heading')
              : failure.kind === 'rate-limited'
                ? t('public.busy.heading')
                : t('public.offline.heading')
          }}
        </h1>
        <p class="problem-body">
          {{
            failure.kind === 'not-found'
              ? t('public.notFound.body', { key })
              : failure.kind === 'rate-limited'
                ? t('public.busy.body', {
                    seconds: retryIn ?? 0,
                    hasSeconds: retryIn ? 'yes' : 'no',
                  })
                : t('public.offline.body')
          }}
        </p>
        <div class="problem-actions">
          <button
            v-if="failure.kind !== 'not-found'"
            type="button"
            class="retry"
            :disabled="loading"
            @click="state.reload()"
          >
            {{ t('public.retry') }}
          </button>
          <a class="sign-in-inline" :href="`/projects/${encodeURIComponent(key)}`">
            {{ t('public.notFound.signIn') }}
          </a>
        </div>
      </section>

      <p v-else class="loading" role="status">{{ t('public.loading') }}</p>
    </main>

    <footer class="public-footer">
      <p>
        {{ t('public.footer') }}
      </p>
    </footer>
  </div>
</template>

<style scoped>
.skip-link {
  position: absolute;
  inset-block-start: var(--mb-space-2);
  inset-inline-start: var(--mb-space-2);
  z-index: 20;
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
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

.public-shell {
  display: flex;
  flex-direction: column;
  min-block-size: 100dvh;
  background-color: var(--mb-color-bg);
}

/* The masthead: the project's name in display type on the ground colour, with the meadow of
   its work along the bottom edge. */
.masthead {
  padding-block: var(--mb-space-4) var(--mb-space-6);
  padding-inline: var(--public-gutter);
  border-block-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-ground);
}

.masthead--compact {
  padding-block-end: var(--mb-space-4);
}

.public-shell {
  --public-gutter: max(var(--mb-space-4), (100% - 72rem) / 2);
}

@media (width >= 40rem) {
  .public-shell {
    --public-gutter: max(var(--mb-space-8), (100% - 72rem) / 2);
  }
}

.masthead-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  color: var(--mb-color-text);
  font-family: var(--mb-font-display);
  font-size: 1.0625rem;
  font-weight: 650;
  letter-spacing: -0.03em;
}

.brand svg {
  inline-size: 1.375rem;
  block-size: 1.375rem;
}

.blade {
  fill: var(--mb-color-status-fill);
}

.blade--light {
  fill: var(--mb-color-highlight-edge);
}

.sign-in,
.sign-in-inline,
.retry {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  font-weight: 550;
  text-decoration: none;
  cursor: pointer;
}

@media (hover: hover) {
  .sign-in:hover,
  .sign-in-inline:hover,
  .retry:hover {
    background-color: var(--mb-color-hover);
  }
}

.masthead-body {
  display: grid;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-8);
}

.masthead--compact .masthead-body {
  gap: var(--mb-space-1);
  margin-block-start: var(--mb-space-5);
}

.eyebrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.key {
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-1-5);
  border-radius: var(--mb-radius-xs);
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  font-family: var(--mb-font-mono);
  font-weight: 500;
  letter-spacing: 0.02em;
}

.public-tag {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

.project-name {
  margin: 0;
  color: var(--mb-color-text);
  font-family: var(--mb-font-display);
  font-size: clamp(2rem, 1.25rem + 3.5vw, 3.5rem);
  font-weight: 700;
  line-height: 1.02;
  letter-spacing: -0.035em;
  text-wrap: balance;
}

.project-name:focus {
  outline: none;
}

.masthead--compact .project-name {
  font-size: var(--mb-font-size-lg);
  font-weight: 650;
  letter-spacing: -0.015em;
}

.masthead--compact .project-name a {
  color: inherit;
  text-decoration: underline;
  text-decoration-color: var(--mb-color-border);
  text-underline-offset: 0.2em;
}

.summary {
  max-inline-size: var(--mb-prose-width, 44rem);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-md);
  line-height: var(--mb-line-height-md);
  text-wrap: pretty;
}

.summary :deep(p) {
  margin: 0;
}

.growth {
  display: grid;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-2);
}

.growth-text {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-1-5);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.view-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-start: var(--mb-space-3);
}

.views {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1);
  padding: var(--mb-space-1);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-sunken);
}

.view-link {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-weight: 550;
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

@media (hover: hover) {
  .view-link:hover {
    color: var(--mb-color-text);
  }
}

.view-link.is-current {
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-1);
  color: var(--mb-color-text);
  font-weight: 600;
}

.public-main {
  flex: 1;
  padding-block: var(--mb-space-8) var(--mb-space-12);
  padding-inline: var(--public-gutter);
}

.public-main:focus {
  outline: none;
}

.notice {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block: 0 var(--mb-space-6);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text-muted);
}

.loading {
  color: var(--mb-color-text-muted);
}

.problem {
  display: grid;
  justify-items: start;
  gap: var(--mb-space-3);
  max-inline-size: 36rem;
}

.problem-art {
  inline-size: 4rem;
  fill: var(--mb-color-status-track);
}

.problem-heading {
  margin: 0;
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-display);
  line-height: var(--mb-line-height-display);
  letter-spacing: -0.025em;
}

.problem-heading:focus {
  outline: none;
}

.problem-body {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-md);
}

.problem-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.public-footer {
  padding-block: var(--mb-space-6);
  padding-inline: var(--public-gutter);
  border-block-start: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.public-footer p {
  margin: 0;
}

@media (forced-colors: active) {
  .key {
    background-color: Canvas;
    color: CanvasText;
  }

  .key,
  .view-link.is-current {
    border: 1px solid CanvasText;
  }

  .blade,
  .blade--light,
  .problem-art {
    fill: CanvasText;
  }
}
</style>
