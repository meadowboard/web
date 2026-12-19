<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { localToday } from '../views/releases.ts';
import type { PublicItem } from './api.ts';
import { relativeDay, shortDay, statusLabel } from './format.ts';
import MeadowMeter from './MeadowMeter.vue';
import PublicItemLine from './PublicItemLine.vue';
import { buildRoadmap, categoryOf, daysBetween, type ReleaseProgress } from './roadmap.ts';
import { usePublicProject } from './state.ts';

/**
 * The roadmap of a public project: the releases coming up, on a trail from the soonest, then the
 * open work that no release holds yet (now, next, later), then what has shipped.
 */
const i18n = useI18n();
const { t } = i18n;
const { snapshot } = usePublicProject();
const today = localToday();

const data = computed(() => snapshot.value!);
const key = computed(() => data.value.project.key);
const roadmap = computed(() => buildRoadmap(data.value));
const statuses = computed(() => new Map(data.value.statuses.map((status) => [status.id, status])));
const categoryFor = (item: PublicItem) => categoryOf(item, statuses.value);
const statusFor = (item: PublicItem) => statusLabel(i18n, statuses.value.get(item.status_id));

const overdue = (entry: ReleaseProgress) =>
  entry.release.target_on !== null && daysBetween(today, entry.release.target_on) < 0;

/** Each horizon shows this many items; the rest are one press away. */
const SHOWN = 8;
const horizons = computed(
  () =>
    [
      { id: 'now', items: roadmap.value.now },
      { id: 'next', items: roadmap.value.next },
      { id: 'later', items: roadmap.value.later },
    ] as const,
);
const isEmpty = computed(
  () =>
    roadmap.value.upcoming.length === 0 &&
    roadmap.value.shipped.length === 0 &&
    horizons.value.every((horizon) => horizon.items.length === 0),
);
</script>

<template>
  <div class="roadmap">
    <h2 class="mb-visually-hidden">{{ t('public.view.roadmap') }}</h2>

    <section v-if="roadmap.upcoming.length" class="block" aria-labelledby="roadmap-upcoming">
      <h3 id="roadmap-upcoming" class="block-heading">{{ t('public.roadmap.upcoming') }}</h3>
      <ol class="trail">
        <li
          v-for="(entry, index) in roadmap.upcoming"
          :key="entry.release.id"
          :class="['stop', { 'stop--overdue': overdue(entry) }]"
        >
          <p class="when">
            <template v-if="entry.release.target_on">
              <time class="when-day" :datetime="entry.release.target_on">
                {{ shortDay(i18n, entry.release.target_on, today) }}
              </time>
              <span v-if="overdue(entry)" class="when-relative">
                {{ t('public.roadmap.overdue') }}
              </span>
              <time v-else class="when-relative" :datetime="entry.release.target_on">
                {{ relativeDay(i18n, entry.release.target_on, today) }}
              </time>
            </template>
            <span v-else class="when-relative">{{ t('public.roadmap.noDate') }}</span>
          </p>
          <span class="node" aria-hidden="true"></span>
          <article class="release" :aria-labelledby="`release-${entry.release.id}`">
            <h4 :id="`release-${entry.release.id}`" class="release-name">
              {{ entry.release.name }}
            </h4>
            <div class="release-progress">
              <MeadowMeter
                :done="entry.done"
                :in-progress="entry.inProgress"
                :waiting="entry.waiting"
              />
              <p class="release-progress-text">
                {{
                  entry.items.length === 0
                    ? t('public.roadmap.releaseEmpty')
                    : t('public.roadmap.releaseProgress', {
                        done: entry.done,
                        total: entry.items.length,
                        inProgress: entry.inProgress,
                      })
                }}
              </p>
            </div>
            <div v-if="entry.release.description_md.trim()" class="release-description">
              <MarkdownView :source="entry.release.description_md" :heading-level="4" />
            </div>
            <details v-if="entry.items.length" class="more" :open="index === 0">
              <summary>
                <MbIcon name="chevron-end" class="disclosure" />
                {{ t('public.roadmap.releaseItems', { count: entry.items.length }) }}
              </summary>
              <ul class="lines">
                <PublicItemLine
                  v-for="item in entry.items"
                  :key="item.id"
                  :item="item"
                  :project-key="key"
                  :category="categoryFor(item)"
                  :status-name="statusFor(item)"
                />
              </ul>
            </details>
          </article>
        </li>
      </ol>
    </section>

    <section
      v-if="horizons.some((horizon) => horizon.items.length)"
      class="block"
      aria-labelledby="roadmap-open"
    >
      <h3 id="roadmap-open" class="block-heading">
        {{ roadmap.upcoming.length ? t('public.roadmap.unplanned') : t('public.roadmap.open') }}
      </h3>
      <div class="horizons">
        <section
          v-for="horizon in horizons"
          :key="horizon.id"
          :class="['horizon', `horizon--${horizon.id}`]"
          :aria-labelledby="`horizon-${horizon.id}`"
        >
          <h4 :id="`horizon-${horizon.id}`" class="horizon-heading">
            {{ t(`public.roadmap.${horizon.id}`) }}
            <span class="count">{{ t('public.count', { count: horizon.items.length }) }}</span>
          </h4>
          <p class="horizon-help">{{ t(`public.roadmap.${horizon.id}Help`) }}</p>
          <ul v-if="horizon.items.length" class="lines">
            <PublicItemLine
              v-for="item in horizon.items.slice(0, SHOWN)"
              :key="item.id"
              :item="item"
              :project-key="key"
              :category="categoryFor(item)"
              :status-name="statusFor(item)"
            />
          </ul>
          <p v-else class="horizon-empty">{{ t('public.roadmap.horizonEmpty') }}</p>
          <details v-if="horizon.items.length > SHOWN" class="more">
            <summary>
              <MbIcon name="chevron-end" class="disclosure" />
              {{ t('public.roadmap.showMore', { count: horizon.items.length - SHOWN }) }}
            </summary>
            <ul class="lines">
              <PublicItemLine
                v-for="item in horizon.items.slice(SHOWN)"
                :key="item.id"
                :item="item"
                :project-key="key"
                :category="categoryFor(item)"
                :status-name="statusFor(item)"
              />
            </ul>
          </details>
        </section>
      </div>
    </section>

    <section v-if="roadmap.shipped.length" class="block" aria-labelledby="roadmap-shipped">
      <h3 id="roadmap-shipped" class="block-heading">{{ t('public.roadmap.shipped') }}</h3>
      <ol class="shipped">
        <li v-for="entry in roadmap.shipped" :key="entry.release.id" class="shipped-row">
          <details class="shipped-details">
            <summary>
              <MbIcon name="chevron-end" class="disclosure" />
              <span class="shipped-name">{{ entry.release.name }}</span>
              <time class="shipped-when" :datetime="entry.release.released_at!">
                {{
                  t('public.roadmap.releasedOn', {
                    date: shortDay(i18n, entry.release.released_at!.slice(0, 10), today),
                  })
                }}
              </time>
              <span class="shipped-count">
                {{ t('public.roadmap.releaseItems', { count: entry.items.length }) }}
              </span>
            </summary>
            <div v-if="entry.release.description_md.trim()" class="release-description">
              <MarkdownView :source="entry.release.description_md" :heading-level="4" />
            </div>
            <ul v-if="entry.items.length" class="lines">
              <PublicItemLine
                v-for="item in entry.items"
                :key="item.id"
                :item="item"
                :project-key="key"
                :category="categoryFor(item)"
                :status-name="statusFor(item)"
              />
            </ul>
          </details>
        </li>
      </ol>
    </section>

    <section v-if="isEmpty" class="empty" aria-labelledby="roadmap-empty">
      <h3 id="roadmap-empty" class="empty-heading">{{ t('public.roadmap.emptyHeading') }}</h3>
      <p class="empty-body">{{ t('public.roadmap.emptyBody') }}</p>
    </section>
  </div>
</template>

<style scoped>
.roadmap {
  display: grid;
  gap: var(--mb-space-12);
}

.block {
  display: grid;
  gap: var(--mb-space-4);
}

.block-heading {
  margin: 0;
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-display);
  font-weight: 680;
  line-height: var(--mb-line-height-display);
  letter-spacing: -0.025em;
}

/* The trail: releases as stops along a line, dates on the start side. */
.trail {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.stop {
  --node: 0.75rem;

  position: relative;
  display: grid;
  grid-template-columns: 1.5rem minmax(0, 1fr);
  grid-template-areas:
    'node when'
    'line card';
  column-gap: var(--mb-space-3);
  padding-block-end: var(--mb-space-6);
}

/* The line runs from each stop's node to the next one. */
.stop::before {
  content: '';
  position: absolute;
  inset-block: 0.75rem 0;
  inset-inline-start: calc(0.75rem - 0.5px);
  border-inline-start: 1px solid var(--mb-color-border);
}

.stop:last-child::before {
  border-inline-start-style: dashed;
}

@media (width >= 48rem) {
  .stop {
    grid-template-columns: 8.5rem 1.5rem minmax(0, 1fr);
    grid-template-areas: 'when node card';
  }

  .stop::before {
    inset-inline-start: calc(8.5rem + var(--mb-space-3) + 0.75rem - 0.5px);
  }

  .when {
    justify-items: end;
    text-align: end;
  }
}

.node {
  grid-area: node;
  z-index: 1;
  align-self: start;
  justify-self: center;
  inline-size: var(--node);
  block-size: var(--node);
  margin-block-start: 0.375rem;
  border: 2px solid var(--mb-color-status-fill);
  border-radius: 50%;
  background-color: var(--mb-color-bg);
}

.stop:first-child .node {
  background-color: var(--mb-color-status-fill);
}

.when {
  grid-area: when;
  display: grid;
  align-content: start;
  margin: 0 0 var(--mb-space-2);
}

.when-day {
  font-size: var(--mb-font-size-lg);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}

.when-relative {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.stop--overdue .when-relative {
  color: var(--mb-color-danger);
  font-weight: 600;
}

.release {
  grid-area: card;
  display: grid;
  gap: var(--mb-space-3);
  padding: var(--mb-space-4) var(--mb-space-5);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-1);
}

.release-name {
  margin: 0;
  font-size: var(--mb-font-size-xl);
  font-weight: 650;
  line-height: var(--mb-line-height-xl);
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}

.release-progress {
  display: grid;
  gap: var(--mb-space-1-5);
}

.release-progress-text {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.release-description {
  max-inline-size: 44rem;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-md);
}

.release-description :deep(> :first-child) {
  margin-block-start: 0;
}

.release-description :deep(> :last-child) {
  margin-block-end: 0;
}

.more > summary,
.shipped-details > summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  list-style: none;
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-link);
  font-weight: 550;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

.more > summary::-webkit-details-marker,
.shipped-details > summary::-webkit-details-marker {
  display: none;
}

.disclosure {
  transition: transform var(--mb-duration-fast) var(--mb-ease-standard);
}

details[open] > summary > .disclosure {
  transform: rotate(90deg);
}

:dir(rtl) details[open] > summary > .disclosure {
  transform: rotate(-90deg);
}

@media (hover: hover) {
  .more > summary:hover,
  .shipped-details > summary:hover {
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
}

.lines {
  margin: var(--mb-space-1) 0 0;
  padding: 0;
  list-style: none;
}

/* Now, next, later: three columns that stack on narrow screens. */
.horizons {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  gap: var(--mb-space-4);
}

.horizon {
  display: grid;
  align-content: start;
  gap: var(--mb-space-1);
  padding: var(--mb-space-4);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-sunken);
}

.horizon--now {
  border: 1px solid var(--mb-color-status-fill);
  background-color: var(--mb-color-raised);
}

.horizon-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mb-space-2);
  margin: 0;
  font-size: var(--mb-font-size-lg);
  font-weight: 650;
}

.count {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 450;
  font-variant-numeric: tabular-nums;
}

.horizon-help,
.horizon-empty {
  margin: 0 0 var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.shipped {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.shipped-row {
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.shipped-details > summary {
  color: var(--mb-color-text);
}

.shipped-name {
  font-weight: 600;
}

.shipped-when,
.shipped-count {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 450;
  font-variant-numeric: tabular-nums;
}

.shipped-details[open] {
  padding-block-end: var(--mb-space-3);
}

.empty {
  display: grid;
  gap: var(--mb-space-2);
  max-inline-size: 36rem;
}

.empty-heading {
  margin: 0;
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-display);
  letter-spacing: -0.025em;
}

.empty-body {
  margin: 0;
  color: var(--mb-color-text-muted);
}

@media (forced-colors: active) {
  .node {
    border-color: CanvasText;
  }

  .stop:first-child .node {
    background-color: CanvasText;
  }

  .horizon,
  .release {
    border: 1px solid CanvasText;
  }
}
</style>
