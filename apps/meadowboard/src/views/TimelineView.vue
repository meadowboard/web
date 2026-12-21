<script setup lang="ts">
import { announce, MbButton, MbIconButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, useId, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import {
  compareRank,
  useRecords,
  type Item,
  type Project,
  type Release,
  type Status,
} from '../workspace/index.ts';
import EmptyState from './EmptyState.vue';
import { useItemFilters } from './item-filters.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import { formatDay, localToday } from './releases.ts';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';
import {
  addDays,
  daysBetween,
  firstDayOfWeek,
  isDay,
  place,
  startOfWeek,
  weekday,
} from './timeline.ts';
import ViewBar from './ViewBar.vue';

/**
 * A project's items on a calendar: one row per item with a start or due day, its bar spanning
 * those days, over a window of six weeks that moves with Earlier, Today and Later. Release
 * target days are marked. Dates are changed on the item page, so nothing here needs dragging.
 * The window's first day lives in the URL (`from`), with the filters.
 *
 * Without a project it is the workspace Roadmap (`specs/views.md`): the top-level items with a
 * due day, of every project that is not archived, grouped by project.
 */
const props = defineProps<{ projectKey?: string }>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();

const WEEKS = 6;
const LENGTH = WEEKS * 7;
/** How far Earlier and Later move the window. */
const STEP = 14;

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');
const allReleases = useRecords<Release>('release');
const roadmap = computed(() => !props.projectKey);
const project = computed(() =>
  props.projectKey ? projects.value.find((p) => p.key === props.projectKey) : undefined,
);
/** The projects shown: the one project, or for the Roadmap every project not archived, by name. */
const shownProjects = computed(() =>
  project.value
    ? [project.value]
    : roadmap.value
      ? projects.value
          .filter((p) => !p.archived_at)
          .toSorted((a, b) => a.name.localeCompare(b.name, formattingLocale(i18n.locale.value)))
      : [],
);
const projectById = computed(() => new Map(projects.value.map((p) => [p.id, p])));
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const statusById = computed(() => new Map(allStatuses.value.map((s) => [s.id, s])));
const { queryValue, setQuery, matches, filtering } = useItemFilters(project, {
  withStatus: true,
});

usePageTitle(() =>
  project.value
    ? t('timeline.pageTitle', { project: project.value.name })
    : roadmap.value
      ? t('roadmap.heading')
      : t('notFound.heading'),
);

const locale = computed(() => formattingLocale(i18n.locale.value));
const today = localToday();
const firstDay = computed(() => firstDayOfWeek(locale.value));
/** The window starts a week before this week, so recent work stays in view. */
const defaultFrom = computed(() => addDays(startOfWeek(today, firstDay.value), -7));
const from = computed(() => {
  const value = queryValue('from');
  return isDay(value) ? value : defaultFrom.value;
});
const to = computed(() => addDays(from.value, LENGTH - 1));

const days = computed(() =>
  Array.from({ length: LENGTH }, (_, index) => {
    const day = addDays(from.value, index);
    return { day, weekend: weekday(day) >= 6, today: day === today };
  }),
);

const monthFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { month: 'short', year: 'numeric', timeZone: 'UTC' }),
);
const dayFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { day: 'numeric', timeZone: 'UTC' }),
);
const rangeFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }),
);

/** The month labels above the days: one per month, spanning its days in the window. */
const months = computed(() => {
  const result: { label: string; column: number; span: number }[] = [];
  days.value.forEach(({ day }, index) => {
    const label = monthFormat.value.format(Date.parse(day));
    const last = result.at(-1);
    if (last?.label === label) last.span += 1;
    else result.push({ label, column: index, span: 1 });
  });
  return result;
});

const rangeLabel = computed(() =>
  rangeFormat.value.formatRange(Date.parse(from.value), Date.parse(to.value)),
);

const shownIds = computed(() => new Set(shownProjects.value.map((p) => p.id)));
const projectItems = computed(() =>
  allItems.value.filter(
    (item) =>
      shownIds.value.has(item.project_id) &&
      !item.archived_at &&
      (!roadmap.value || (!item.parent_item_id && isDay(item.due_on))) &&
      matches(item),
  ),
);
const firstKnownDay = (item: Item) =>
  isDay(item.start_on) ? item.start_on : isDay(item.due_on) ? item.due_on : undefined;
const scheduled = computed(() =>
  projectItems.value
    .filter((item) => firstKnownDay(item))
    .toSorted((a, b) => firstKnownDay(a)!.localeCompare(firstKnownDay(b)!) || compareRank(a, b)),
);
const rows = computed(() =>
  scheduled.value.flatMap((item) => {
    const placement = place(item.start_on, item.due_on, from.value, LENGTH);
    return placement ? [{ item, placement }] : [];
  }),
);
const outside = computed(() => scheduled.value.length - rows.value.length);
/** The rows by project, in the projects' order; the Roadmap names each group. */
const groups = computed(() =>
  shownProjects.value
    .map((p) => ({ project: p, rows: rows.value.filter((row) => row.item.project_id === p.id) }))
    .filter((group) => group.rows.length > 0),
);
const itemLink = (item: Item) => ({
  name: 'item',
  params: { projectKey: projectById.value.get(item.project_id)?.key ?? '', itemId: item.id },
});
const unscheduled = computed(() =>
  projectItems.value.filter((item) => !firstKnownDay(item)).toSorted(compareRank),
);

const releases = computed(() =>
  allReleases.value
    .filter(
      (r) =>
        r.project_id === project.value?.id &&
        isDay(r.target_on) &&
        r.target_on >= from.value &&
        r.target_on <= to.value,
    )
    .map((r) => ({ release: r, column: daysBetween(from.value, r.target_on!) }))
    .toSorted((a, b) => a.column - b.column),
);

/** What a bar says to a screen reader: its days, in words. */
function datesText(item: Item): string {
  const start = isDay(item.start_on) ? formatDay(i18n, item.start_on) : undefined;
  const due = isDay(item.due_on) ? formatDay(i18n, item.due_on) : undefined;
  if (start && due) return t('timeline.dates.range', { start, due });
  return start ? t('timeline.dates.start', { start }) : t('timeline.dates.due', { due });
}

function category(item: Item): string {
  return statusById.value.get(item.status_id)?.category ?? 'todo';
}

async function move(days: number | 'today') {
  const next = days === 'today' ? defaultFrom.value : addDays(from.value, days);
  await setQuery('from', next === defaultFrom.value ? '' : next);
  announce(
    t('timeline.showing', {
      range: rangeFormat.value.formatRange(Date.parse(next), Date.parse(addDays(next, LENGTH - 1))),
    }),
  );
}

// Tell screen reader users how many items match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
let cleared = false;
const shownCount = computed(() => projectItems.value.length);
watch([shownCount, filtering], ([count, active], [oldCount, wasActive]) => {
  if (count === oldCount && active === wasActive) return;
  if (!active && !wasActive) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    announce(t(cleared ? 'items.filter.cleared' : 'items.filter.result', { count }));
    cleared = false;
  }, 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));

// The Roadmap has nothing to show until a top-level item has a due day.
const hasItems = computed(() =>
  roadmap.value
    ? projectItems.value.length > 0
    : allItems.value.some((item) => shownIds.value.has(item.project_id)),
);
</script>

<template>
  <template v-if="project || roadmap">
    <ProjectHeader v-if="project" :project="project">
      <template #tools>
        <ViewBar
          v-if="hasItems"
          :project="project"
          :statuses="statuses"
          with-status
          @cleared="cleared = true"
        />
      </template>
    </ProjectHeader>
    <template v-else>
      <h1 tabindex="-1">{{ t('roadmap.heading') }}</h1>
      <p class="note">{{ t('roadmap.help') }}</p>
    </template>
    <EmptyState
      v-if="!hasItems"
      :heading="t(roadmap ? 'roadmap.emptyHeading' : 'items.emptyHeading')"
      >{{ t(roadmap ? 'roadmap.emptyBody' : 'items.emptyBody') }}</EmptyState
    >
    <template v-else>
      <div class="toolbar">
        <h2 :id="`${id}-range`" class="range">{{ rangeLabel }}</h2>
        <!-- Quiet, like a calendar's: arrows either side of Today. -->
        <div class="moves">
          <MbIconButton
            icon="chevron-end"
            size="sm"
            class="earlier"
            :label="t('timeline.earlier')"
            @click="move(-STEP)"
          />
          <MbButton variant="quiet" size="sm" @click="move('today')">{{
            t('timeline.today')
          }}</MbButton>
          <MbIconButton
            icon="chevron-end"
            size="sm"
            :label="t('timeline.later')"
            @click="move(STEP)"
          />
        </div>
      </div>

      <div
        class="scroller"
        role="region"
        :aria-labelledby="`${id}-range`"
        tabindex="0"
        :style="{ '--days': LENGTH }"
      >
        <div class="timeline">
          <div class="head" aria-hidden="true">
            <span class="corner"></span>
            <div class="months">
              <span
                v-for="month in months"
                :key="month.column"
                class="month"
                :style="{ gridColumn: `${month.column + 1} / span ${month.span}` }"
                >{{ month.label }}</span
              >
            </div>
            <span class="corner"></span>
            <div class="days">
              <span
                v-for="d in days"
                :key="d.day"
                class="day"
                :class="{ weekend: d.weekend, today: d.today }"
                >{{ dayFormat.format(Date.parse(d.day)) }}</span
              >
            </div>
          </div>

          <div class="body">
            <div class="grid-lines" aria-hidden="true">
              <span
                v-for="d in days"
                :key="d.day"
                :class="{ weekend: d.weekend, today: d.today }"
              ></span>
            </div>

            <div v-if="releases.length > 0" class="row releases-row">
              <h3 class="row-title releases-title">{{ t('timeline.releases') }}</h3>
              <ul class="track" :aria-label="t('timeline.releases')">
                <li
                  v-for="{ release, column } in releases"
                  :key="release.id"
                  class="release"
                  :style="{ gridColumn: `${column + 1} / span 1` }"
                >
                  <span class="release-name">{{ release.name }}</span>
                  <span class="mb-visually-hidden">{{
                    t('timeline.releaseTarget', { day: formatDay(i18n, release.target_on!) })
                  }}</span>
                </li>
              </ul>
            </div>

            <p v-if="rows.length === 0" class="row none">
              {{ t('timeline.noneInRange') }}
            </p>
            <template v-for="group in groups" v-else :key="group.project.id">
              <h3 v-if="roadmap" class="row group-title" translate="no">
                {{ group.project.name }}
              </h3>
              <ul
                class="rows"
                :aria-label="
                  roadmap
                    ? t('roadmap.itemsLabel', { project: group.project.name })
                    : t('timeline.itemsLabel')
                "
              >
                <li
                  v-for="{ item, placement } in group.rows"
                  :key="item.id"
                  class="row"
                  :data-item-id="item.id"
                >
                  <span class="row-title">
                    <StatusGlyph :category="category(item)" />
                    <RouterLink :to="itemLink(item)">{{ item.title }}</RouterLink>
                    <span class="mb-visually-hidden">
                      {{ statusName(i18n, statusById.get(item.status_id)!) }}, {{ datesText(item) }}
                    </span>
                  </span>
                  <span class="track" aria-hidden="true">
                    <span
                      class="bar"
                      :class="[
                        `bar--${placement.kind}`,
                        `bar--${category(item)}`,
                        {
                          'bar--before': placement.startsBefore,
                          'bar--after': placement.endsAfter,
                        },
                      ]"
                      :style="{ gridColumn: `${placement.column + 1} / span ${placement.span}` }"
                    ></span>
                  </span>
                </li>
              </ul>
            </template>
          </div>
        </div>
      </div>
      <p v-if="outside > 0" class="note">{{ t('timeline.outside', { count: outside }) }}</p>

      <section
        v-if="unscheduled.length > 0"
        class="unscheduled"
        :aria-labelledby="`${id}-unscheduled`"
      >
        <h2 :id="`${id}-unscheduled`">
          {{ t('timeline.unscheduled', { count: unscheduled.length }) }}
        </h2>
        <p class="note">{{ t('timeline.unscheduledHelp') }}</p>
        <ul>
          <li v-for="item in unscheduled" :key="item.id">
            <StatusGlyph :category="category(item)" />
            <RouterLink :to="itemLink(item)">{{ item.title }}</RouterLink>
          </li>
        </ul>
      </section>
    </template>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.note {
  color: var(--mb-color-text-muted);
}

.note {
  margin-block: var(--mb-space-2) 0;
  font-size: var(--mb-font-size-sm);
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
  margin-block-end: var(--mb-space-3);
}

.range {
  margin: 0;
  font-size: var(--mb-font-size-md, 1rem);
}

.moves {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
}

/* One chevron icon for both arrows; `scale` turns it round and still composes with RTL mirroring. */
.moves :deep(.earlier .mb-icon) {
  scale: -1 1;
}

.scroller {
  /* Narrower titles on small screens, so the days stay readable. */
  --title: clamp(8rem, 38vw, 14rem);
  --day: 2rem;

  container-type: inline-size;
  overflow-x: auto;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
}

.scroller:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.timeline {
  inline-size: calc(var(--title) + var(--days) * var(--day));
  font-size: var(--mb-font-size-sm);
}

/* Every row is the title column then one column per day. */
.head,
.row {
  display: grid;
  grid-template-columns: var(--title) 1fr;
}

.months,
.days,
.track,
.grid-lines {
  display: grid;
  grid-template-columns: repeat(var(--days), var(--day));
}

.corner,
.row-title {
  position: sticky;
  z-index: 1;
  inset-inline-start: 0;
  background-color: var(--mb-color-bg);
  border-inline-end: 1px solid var(--mb-color-hairline);
}

.head {
  border-block-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.head .corner {
  background-color: var(--mb-color-surface);
}

.month {
  padding-block: var(--mb-space-1) 0;
  padding-inline: var(--mb-space-2);
  overflow: hidden;
  font-weight: 650;
  white-space: nowrap;
  text-overflow: clip;
}

.day {
  padding-block: var(--mb-space-1);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.day.weekend {
  color: var(--mb-color-text-subtle);
}

.day.today {
  color: var(--mb-color-on-accent);
  background-color: var(--mb-color-accent);
  border-radius: var(--mb-radius-sm, 0.25rem);
  font-weight: 650;
}

.body {
  position: relative;
}

/* Weekend shading and the today line sit behind the rows, past the title column. */
.grid-lines {
  position: absolute;
  inset-block: 0;
  inset-inline-start: var(--title);
  pointer-events: none;
}

.grid-lines .weekend {
  background-color: var(--mb-color-sunken);
}

.grid-lines .today {
  box-shadow: inset 2px 0 0 var(--mb-color-accent);
}

.grid-lines .today:dir(rtl) {
  box-shadow: inset -2px 0 0 var(--mb-color-accent);
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  position: relative;
  min-block-size: var(--mb-control-md);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.rows:last-child .row:last-child {
  border-block-end: 0;
}

/* The Roadmap's project groups: a row across the whole timeline, above the grid lines. */
.group-title {
  position: relative;
  display: flex;
  align-items: center;
  margin: 0;
  padding-inline: var(--mb-space-3);
  background-color: var(--mb-color-surface);
  font-size: var(--mb-font-size-sm);
  font-weight: 650;
}

.row-title {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-inline-size: 0;
  margin: 0;
  padding-inline: var(--mb-space-3);
  font-size: inherit;
  font-weight: 500;
}

.row-title a {
  overflow: hidden;
  color: var(--mb-color-text);
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (hover: hover) {
  .row-title a:hover {
    text-decoration: underline;
  }
}

.row-title a:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.track {
  align-items: center;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bar {
  block-size: 0.875rem;
  margin-inline: 2px;
  border: 1px solid var(--mb-color-accent);
  border-radius: 999px;
  background-color: var(--mb-color-accent-soft);
}

.bar--in_progress,
.bar--review {
  background-color: var(--mb-color-accent);
}

.bar--done,
.bar--cancelled {
  border-color: var(--mb-color-border);
  background-color: var(--mb-color-sunken);
}

/* A bar that runs past the window has a square end there. */
.bar--before {
  margin-inline-start: 0;
  border-start-start-radius: 0;
  border-end-start-radius: 0;
}

.bar--after {
  margin-inline-end: 0;
  border-start-end-radius: 0;
  border-end-end-radius: 0;
}

/* One known day: a diamond for a due day, a dot for a start day. */
.bar--due,
.bar--start {
  justify-self: center;
  inline-size: 0.75rem;
  block-size: 0.75rem;
  margin: 0;
}

.bar--due {
  border-radius: 2px;
  rotate: 45deg;
}

/* Stays in view and wraps within the visible part of the timeline, however far it scrolls. */
.none {
  position: sticky;
  inset-inline-start: 0;
  display: block;
  box-sizing: border-box;
  inline-size: 100cqi;
  margin: 0;
  padding: var(--mb-space-4);
  padding-inline-start: calc(var(--title) + var(--mb-space-3));
  color: var(--mb-color-text-muted);
}

.releases-row {
  background-color: var(--mb-color-surface);
}

.releases-title {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
  background-color: var(--mb-color-surface);
}

.release {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 0;
  overflow: visible;
  white-space: nowrap;
  border-inline-start: 2px solid var(--mb-color-text);
  padding-inline-start: var(--mb-space-1);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.unscheduled {
  margin-block-start: var(--mb-space-6);
}

.unscheduled h2 {
  margin: 0;
  font-size: var(--mb-font-size-md, 1rem);
}

.unscheduled ul {
  display: flex;
  flex-direction: column;
  margin-block: var(--mb-space-2) 0;
  padding: 0;
  list-style: none;
}

.unscheduled li {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

@media (forced-colors: active) {
  .scroller {
    border-color: CanvasText;
  }

  .bar {
    forced-color-adjust: none;
    border-color: CanvasText;
    background-color: Canvas;
  }

  .bar--in_progress,
  .bar--review {
    background-color: Highlight;
  }

  .grid-lines .today {
    box-shadow: inset 2px 0 0 Highlight;
  }

  .day.today {
    forced-color-adjust: none;
    background-color: Highlight;
    color: HighlightText;
  }
}
</style>
