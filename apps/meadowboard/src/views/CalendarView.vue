<script setup lang="ts">
import { announce, MbButton, MbIcon, MbIconButton } from '@meadowboard/ui';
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
  type Status,
} from '../workspace/index.ts';
import { addMonths, isMonth, monthOf, monthWeeks } from './calendar.ts';
import EmptyState from './EmptyState.vue';
import { useItemFilters } from './item-filters.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import { localToday } from './releases.ts';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';
import { firstDayOfWeek, isDay, weekday } from './timeline.ts';
import ViewBar from './ViewBar.vue';

/**
 * A project's items on a month calendar (`specs/views.md`, Calendar): each item sits on its due
 * day. The month is a table, one row per week and one column per weekday, so screen readers name
 * the weekday of each cell; on a narrow screen it turns into a list of the days that have items.
 * Items without a due day are counted under the grid. A repeating item shows once, on the due day
 * of its open occurrence. Due days are changed on the item page. The month lives in the URL
 * (`month`), with the filters.
 */
const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();

const projects = useRecords<Project>('project');
const allItems = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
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
  project.value ? t('calendar.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const locale = computed(() => formattingLocale(i18n.locale.value));
const today = localToday();
const thisMonth = monthOf(today);
const month = computed(() => {
  const value = queryValue('month');
  return isMonth(value) ? value : thisMonth;
});
const weeks = computed(() => monthWeeks(month.value, firstDayOfWeek(locale.value)));

const monthFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric', timeZone: 'UTC' }),
);
const monthLabel = (value: string) => monthFormat.value.format(Date.parse(`${value}-01`));
const weekdayFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' }),
);
const weekdayLongFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { weekday: 'long', timeZone: 'UTC' }),
);
const dayNumberFormat = computed(
  () => new Intl.DateTimeFormat(locale.value, { day: 'numeric', timeZone: 'UTC' }),
);
const fullDayFormat = computed(
  () =>
    new Intl.DateTimeFormat(locale.value, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }),
);
/** The weekday columns, from the first week's days. */
const weekdays = computed(() =>
  (weeks.value[0] ?? []).map((day) => ({
    short: weekdayFormat.value.format(Date.parse(day)),
    long: weekdayLongFormat.value.format(Date.parse(day)),
  })),
);

const projectItems = computed(() =>
  allItems.value.filter(
    (item) => item.project_id === project.value?.id && !item.archived_at && matches(item),
  ),
);
const gridStart = computed(() => weeks.value[0]![0]!);
const gridEnd = computed(() => weeks.value.at(-1)![6]!);
/** The matching items on each day of the grid, in rank order. */
const byDay = computed(() => {
  const days = new Map<string, Item[]>();
  for (const item of projectItems.value) {
    const due = item.due_on;
    if (!isDay(due) || due < gridStart.value || due > gridEnd.value) continue;
    days.set(due, [...(days.get(due) ?? []), item]);
  }
  for (const list of days.values()) list.sort(compareRank);
  return days;
});
const withoutDue = computed(() => projectItems.value.filter((item) => !isDay(item.due_on)).length);
const shownCount = computed(() => [...byDay.value.values()].reduce((sum, l) => sum + l.length, 0));

const statusText = (item: Item) => {
  const status = statusById.value.get(item.status_id);
  return status ? statusName(i18n, status) : '';
};
const category = (item: Item) => statusById.value.get(item.status_id)?.category ?? 'todo';
const itemLink = (item: Item) => ({
  name: 'item',
  params: { projectKey: props.projectKey, itemId: item.id },
});

async function show(next: string) {
  await setQuery('month', next === thisMonth ? '' : next);
  announce(t('calendar.showing', { month: monthLabel(next) }));
}

// Tell screen reader users how many items match, once typing pauses.
let announceTimer: ReturnType<typeof setTimeout> | undefined;
let cleared = false;
const matchCount = computed(() => projectItems.value.length);
watch([matchCount, filtering], ([count, active], [oldCount, wasActive]) => {
  if (count === oldCount && active === wasActive) return;
  if (!active && !wasActive) return;
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    announce(t(cleared ? 'items.filter.cleared' : 'items.filter.result', { count }));
    cleared = false;
  }, 500);
});
onBeforeUnmount(() => clearTimeout(announceTimer));

const hasItems = computed(() =>
  allItems.value.some((item) => item.project_id === project.value?.id),
);
</script>

<template>
  <template v-if="project">
    <ProjectHeader :project="project">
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
    <EmptyState v-if="!hasItems" :heading="t('items.emptyHeading')">{{
      t('items.emptyBody')
    }}</EmptyState>
    <template v-else>
      <div class="toolbar">
        <h2 :id="`${id}-month`" class="month">{{ monthLabel(month) }}</h2>
        <div class="moves">
          <MbIconButton
            icon="chevron-end"
            size="sm"
            class="earlier"
            :label="t('calendar.previous')"
            @click="show(addMonths(month, -1))"
          />
          <MbButton variant="quiet" size="sm" @click="show(thisMonth)">{{
            t('calendar.today')
          }}</MbButton>
          <MbIconButton
            icon="chevron-end"
            size="sm"
            :label="t('calendar.next')"
            @click="show(addMonths(month, 1))"
          />
        </div>
      </div>

      <div class="frame">
        <table class="calendar" :aria-labelledby="`${id}-month`">
          <thead>
            <tr>
              <th v-for="name in weekdays" :key="name.long" scope="col">
                <abbr :title="name.long">{{ name.short }}</abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="week in weeks" :key="week[0]">
              <td
                v-for="day in week"
                :key="day"
                :class="{
                  outside: monthOf(day) !== month,
                  today: day === today,
                  weekend: weekday(day) >= 6,
                  empty: !byDay.get(day),
                }"
                :aria-current="day === today ? 'date' : undefined"
              >
                <span class="date">
                  <span class="number" aria-hidden="true">{{
                    dayNumberFormat.format(Date.parse(day))
                  }}</span>
                  <span class="full">{{ fullDayFormat.format(Date.parse(day)) }}</span>
                </span>
                <ul v-if="byDay.get(day)" class="items">
                  <li v-for="item in byDay.get(day)" :key="item.id" :data-item-id="item.id">
                    <StatusGlyph :category="category(item)" />
                    <span class="mb-visually-hidden">{{ statusText(item) }}</span>
                    <RouterLink :to="itemLink(item)" class="title">{{ item.title }}</RouterLink>
                    <MbIcon v-if="item.recurrence" name="repeat" class="repeats" />
                    <span v-if="item.recurrence" class="mb-visually-hidden">{{
                      t('calendar.repeats')
                    }}</span>
                  </li>
                </ul>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="shownCount === 0" class="note">{{ t('calendar.noneThisMonth') }}</p>
      <p v-if="withoutDue > 0" class="note">
        {{ t('calendar.withoutDue', { count: withoutDue }) }}
      </p>
    </template>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
  margin-block-end: var(--mb-space-3);
}

.month {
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

.frame {
  container-type: inline-size;
}

.calendar {
  inline-size: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  border: 1px solid var(--mb-color-hairline);
  font-size: var(--mb-font-size-sm);
}

th {
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

abbr {
  text-decoration: none;
}

td {
  block-size: 6rem;
  padding: var(--mb-space-1);
  border: 1px solid var(--mb-color-hairline);
  vertical-align: top;
}

td.weekend {
  background-color: var(--mb-color-sunken);
}

td.outside .number {
  color: var(--mb-color-text-subtle);
}

.date {
  display: block;
  margin-block-end: var(--mb-space-1);
}

.number {
  display: inline-grid;
  place-items: center;
  min-inline-size: 1.5rem;
  min-block-size: 1.5rem;
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

td.today .number {
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  font-weight: 600;
}

/* The full date is for screen readers on a wide screen, and shown on a narrow one. */
.full {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.items {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.items li {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 0;
  min-block-size: 1.5rem;
}

.title {
  flex: 1 1 auto;
  min-inline-size: 0;
  overflow: hidden;
  color: var(--mb-color-text);
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (hover: hover) {
  .title:hover {
    text-decoration: underline;
  }
}

.repeats {
  flex: none;
  color: var(--mb-color-text-subtle);
}

.note {
  margin-block: var(--mb-space-2) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

@media (forced-colors: active) {
  .calendar,
  th,
  td {
    border-color: CanvasText;
  }

  td.today .number {
    forced-color-adjust: none;
    background-color: Highlight;
    color: HighlightText;
  }
}

/* On a narrow screen the grid becomes a list of the days that have items. */
@container (max-width: 40rem) {
  .calendar,
  .calendar tbody,
  .calendar tr,
  .calendar td {
    display: block;
  }

  .calendar {
    border: 0;
  }

  .calendar thead {
    display: none;
  }

  td {
    block-size: auto;
    padding-block: var(--mb-space-2);
    border: 0;
    border-block-end: 1px solid var(--mb-color-hairline);
  }

  td.empty:not(.today) {
    display: none;
  }

  td.weekend {
    background-color: transparent;
  }

  .number {
    display: none;
  }

  .full {
    position: static;
    inline-size: auto;
    block-size: auto;
    overflow: visible;
    clip-path: none;
    color: var(--mb-color-text-muted);
    font-size: var(--mb-font-size-xs);
    font-weight: 600;
  }

  td.today .full {
    color: var(--mb-color-text);
  }

  .items li {
    min-block-size: 2.75rem;
  }
}
</style>
