<script setup lang="ts">
import { announce, MbButton, MbIcon, MbIconButton, MbMenuButton, toast } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { addDays } from '../connection/insights.ts';
import {
  readAllTimesheetEntries,
  readTimesheet,
  readTimesheetEntries,
  type Timesheet,
  type TimesheetEntry,
  type TimesheetQuery,
  type TimesheetRow,
} from '../connection/timesheet.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { firstDayOfWeek } from '../i18n/region.ts';
import { usePageTitle } from '../page-title.ts';
import { useTimer } from '../timer/timer.ts';
import { useRecords, useServerEvents, type Project } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { downloadCsv } from './download.ts';
import { formatDay, localToday } from './releases.ts';
import {
  clockMinutes,
  columnMinutes,
  csvHours,
  periodAround,
  timesheetColumns,
  type TimesheetColumn,
  type TimesheetPeriod,
} from './timesheet.ts';

/**
 * Time logged over a week or a month, per person and project, with the entries behind it.
 * It starts on the viewer's own week. The server adds it up from the items the viewer can see.
 */
const i18n = useI18n();
const { t, locale } = i18n;
const id = useId();
const account = useAccount();
usePageTitle(() => t('timesheet.heading'));

const format = computed(() => formattingLocale(locale.value));
const { groups, byId } = useActorGroups();
const projectRecords = useRecords<Project>('project');
const projects = computed(() => {
  const collator = new Intl.Collator(format.value);
  return projectRecords.value.toSorted((a, b) => collator.compare(a.name, b.name));
});
const projectById = computed(() => new Map(projectRecords.value.map((p) => [p.id, p])));

// What is shown lives in the address, so it can be shared, bookmarked and gone back to. The
// defaults (the viewer's own current week, every project) add nothing to it.
const route = useRoute();
const router = useRouter();
const today = localToday();
const mine = account?.account.actorId ?? '';
const EVERYONE = 'everyone';
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
const isDay = (value: string | undefined): value is string =>
  value !== undefined &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(Date.parse(value)).toISOString().startsWith(value);
function show(change: Record<string, string | undefined>) {
  void router.replace({ query: { ...route.query, ...change } });
}
const period = computed<TimesheetPeriod>({
  get: () => (route.query.period === 'month' ? 'month' : 'week'),
  set: (value) => show({ period: value === 'month' ? value : undefined }),
});
const day = computed(() => {
  const asked = text(route.query.day);
  return isDay(asked) ? asked : today;
});
const person = computed({
  get: () => text(route.query.person) ?? mine,
  set: (value) => show({ person: value === mine ? undefined : value }),
});
/** The project's id. The address has its key, which people can read. */
const projectId = computed({
  get: () => projectRecords.value.find((p) => p.key === route.query.project)?.id ?? '',
  set: (value) => show({ project: projectById.value.get(value)?.key }),
});

const firstDay = computed(() => firstDayOfWeek(locale.value));
const range = computed(() => periodAround(period.value, day.value, firstDay.value));
const isCurrent = computed(() => today >= range.value.from && today <= range.value.to);
const columns = computed(() => timesheetColumns(period.value, range.value, firstDay.value));
const rangeText = computed(() => {
  if (period.value === 'month')
    return new Intl.DateTimeFormat(format.value, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(Date.parse(range.value.from));
  return new Intl.DateTimeFormat(format.value, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).formatRange(Date.parse(range.value.from), Date.parse(range.value.to));
});
function move(step: -1 | 1) {
  const next = step < 0 ? addDays(range.value.from, -1) : addDays(range.value.to, 1);
  const around = periodAround(period.value, next, firstDay.value);
  show({ day: today >= around.from && today <= around.to ? undefined : around.from });
}

const query = computed<TimesheetQuery>(() => ({
  ...range.value,
  ...(projectId.value ? { projectId: projectId.value } : {}),
  ...(person.value && person.value !== EVERYONE ? { spentBy: person.value } : {}),
}));

const sheet = shallowRef<Timesheet>();
const entries = shallowRef<TimesheetEntry[]>([]);
const nextCursor = ref<string | null>(null);
const failed = ref(false);
const loading = ref(false);
/** Only the newest request's answer counts. */
let request = 0;

async function load() {
  if (!account) return;
  const own = ++request;
  loading.value = true;
  const [answer, page] = await Promise.all([
    readTimesheet(query.value),
    readTimesheetEntries(query.value),
  ]);
  if (own !== request) return;
  loading.value = false;
  failed.value = !answer || !page;
  sheet.value = answer;
  entries.value = page?.entries ?? [];
  nextCursor.value = page?.nextCursor ?? null;
}
watch(query, (now, before) => {
  if (JSON.stringify(now) !== JSON.stringify(before)) void load();
});
void load();

/** Reads it again when time was logged, but not once more entries were opened: they'd close. */
const refresh = () => {
  if (entries.value.length <= 25) void load();
};
useServerEvents('worklog.', refresh);
const { logged, duration } = useTimer();
watch(logged, refresh);
onMounted(() => window.addEventListener('online', load));
onBeforeUnmount(() => window.removeEventListener('online', load));

async function loadMore() {
  if (!nextCursor.value) return;
  const own = request;
  const page = await readTimesheetEntries(query.value, nextCursor.value);
  if (own !== request) return;
  if (!page) {
    announce(t('worklog.moreFailed'));
    return;
  }
  const known = new Set(entries.value.map((e) => e.worklog.id));
  entries.value = [...entries.value, ...page.entries.filter((e) => !known.has(e.worklog.id))];
  nextCursor.value = page.nextCursor;
}

const actorName = (actorId: string) =>
  byId.value.get(actorId)?.display_name ?? t('worklog.someone');
const projectName = (key: string) =>
  projectById.value.get(key)?.name ?? t('timesheet.unknownProject');
const spentBy = (entry: TimesheetEntry) =>
  entry.worklog.spent_by_actor_id ?? entry.worklog.actor_id;

/** The rows by person, both sorted by name. */
const people = computed(() => {
  const collator = new Intl.Collator(format.value);
  const byPerson = Map.groupBy(sheet.value?.rows ?? [], (row) => row.spent_by_actor_id);
  return [...byPerson]
    .map(([actorId, rows]) => ({
      actorId,
      name: actorName(actorId),
      rows: rows.toSorted((a, b) =>
        collator.compare(projectName(a.project_id), projectName(b.project_id)),
      ),
      total: total(rows),
    }))
    .toSorted((a, b) => collator.compare(a.name, b.name));
});
const total = (rows: readonly TimesheetRow[]) =>
  rows.reduce((sum, row) => sum + row.total_minutes, 0);
/** One person's sheet needs no row for their name: it is what the page was asked for. */
const grouped = computed(() => person.value === EVERYONE);
const allRows = computed(() => sheet.value?.rows ?? []);

const clock = (minutes: number) => clockMinutes(minutes, format.value);
const dayFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(format.value, { ...options, timeZone: 'UTC' });
/** A column's heading: short to look at, since the page's heading has the month, and in full. */
function columnText(column: TimesheetColumn): { short: string; full: string } {
  const from = Date.parse(column.from);
  const to = Date.parse(column.to);
  return period.value === 'week'
    ? {
        short: dayFormat({ weekday: 'short', day: 'numeric' }).format(from),
        full: dayFormat({ weekday: 'long', month: 'long', day: 'numeric' }).format(from),
      }
    : {
        short: dayFormat({ day: 'numeric' }).formatRange(from, to),
        full: dayFormat({ month: 'long', day: 'numeric' }).formatRange(from, to),
      };
}
const holdsToday = (column: TimesheetColumn) => today >= column.from && today <= column.to;

// The table scrolls sideways where it doesn't fit, so it can take focus to scroll by keyboard.
const scroller = ref<HTMLElement>();
const scrolls = ref(false);
let observer: ResizeObserver | undefined;
watch(scroller, (element) => {
  observer?.disconnect();
  if (!element || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(() => {
    scrolls.value = element.scrollWidth > element.clientWidth + 1;
  });
  observer.observe(element);
  if (element.firstElementChild) observer.observe(element.firstElementChild);
});
onBeforeUnmount(() => observer?.disconnect());

const exporting = ref(false);
const fileName = (kind: string) => `${kind}-${range.value.from}-${range.value.to}.csv`;
async function download(kind: string) {
  if (kind === 'days') {
    const rows = people.value.flatMap(({ name, rows: own }) =>
      own.flatMap((row) =>
        row.days.map((d) => [
          name,
          projectById.value.get(row.project_id)?.key ?? '',
          projectName(row.project_id),
          d.date,
          String(d.minutes),
          csvHours(d.minutes),
        ]),
      ),
    );
    downloadCsv(fileName('timesheet'), [
      [
        t('timesheet.person'),
        t('timesheet.csv.projectKey'),
        t('timesheet.project'),
        t('worklog.day'),
        t('worklog.minutes'),
        t('worklog.hours'),
      ],
      ...rows,
    ]);
    announce(t('insights.csv.done', { count: rows.length }));
    return;
  }
  if (exporting.value) return;
  exporting.value = true;
  const all = await readAllTimesheetEntries(query.value);
  exporting.value = false;
  if (!all) {
    toast(t('timesheet.exportFailed'), { kind: 'error' });
    return;
  }
  downloadCsv(fileName('time-entries'), [
    [
      t('worklog.day'),
      t('timesheet.person'),
      t('timesheet.project'),
      t('timesheet.item'),
      t('timesheet.itemTitle'),
      t('worklog.minutes'),
      t('worklog.hours'),
      t('worklog.note'),
      t('timesheet.loggedBy'),
    ],
    ...all.map((entry) => [
      entry.worklog.spent_on,
      actorName(spentBy(entry)),
      projectName(entry.project_id),
      entry.item_ref,
      entry.item_title,
      String(entry.worklog.minutes),
      csvHours(entry.worklog.minutes),
      entry.worklog.note ?? '',
      actorName(entry.worklog.actor_id),
    ]),
  ]);
  announce(t('insights.csv.done', { count: all.length }));
}
</script>

<template>
  <h1 tabindex="-1">{{ t('timesheet.heading') }}</h1>
  <p v-if="!account" class="help">{{ t('timesheet.noServer') }}</p>
  <template v-else>
    <div class="controls">
      <div class="when">
        <span class="back">
          <MbIconButton
            icon="chevron-end"
            :label="t(`timesheet.previous.${period}`)"
            @click="move(-1)"
          />
        </span>
        <h2 :id="`${id}-range`" aria-live="polite">{{ rangeText }}</h2>
        <MbIconButton icon="chevron-end" :label="t(`timesheet.next.${period}`)" @click="move(1)" />
        <MbButton v-if="!isCurrent" variant="quiet" size="sm" @click="show({ day: undefined })">{{
          t(`timesheet.current.${period}`)
        }}</MbButton>
      </div>
      <div class="filters">
        <div class="field">
          <label :for="`${id}-period`">{{ t('timesheet.period') }}</label>
          <select :id="`${id}-period`" v-model="period">
            <option value="week">{{ t('timesheet.period.week') }}</option>
            <option value="month">{{ t('timesheet.period.month') }}</option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-person`">{{ t('timesheet.person') }}</label>
          <select :id="`${id}-person`" v-model="person">
            <option :value="mine">{{ t('timesheet.me') }}</option>
            <option :value="EVERYONE">{{ t('timesheet.everyone') }}</option>
            <template v-for="group in groups" :key="group.kind">
              <optgroup
                v-if="group.actors.some((a) => a.id !== mine)"
                :label="t(`timesheet.kind.${group.kind}`)"
              >
                <option
                  v-for="actor in group.actors.filter((a) => a.id !== mine)"
                  :key="actor.id"
                  translate="no"
                  :value="actor.id"
                >
                  {{ actor.display_name }}
                </option>
              </optgroup>
            </template>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-project`">{{ t('timesheet.project') }}</label>
          <select :id="`${id}-project`" v-model="projectId">
            <option value="">{{ t('timesheet.allProjects') }}</option>
            <option v-for="p in projects" :key="p.id" translate="no" :value="p.id">
              {{ p.name }}
            </option>
          </select>
        </div>
        <MbMenuButton
          v-if="allRows.length > 0"
          class="download"
          align="end"
          :items="[
            { id: 'days', label: t('timesheet.csv.days') },
            { id: 'entries', label: t('timesheet.csv.entries') },
          ]"
          @select="download"
          >{{ t('table.download.csv') }}</MbMenuButton
        >
      </div>
    </div>

    <p v-if="failed" class="problem" role="alert">{{ t('timesheet.failed') }}</p>
    <p v-else-if="!sheet" class="help">{{ t('timesheet.loading') }}</p>
    <div v-else-if="allRows.length === 0" class="empty">
      <MbIcon name="clock" />
      <p>{{ t('timesheet.empty') }}</p>
      <p class="help">{{ t('timesheet.emptyHelp') }}</p>
    </div>
    <template v-else>
      <div
        ref="scroller"
        class="scroller"
        :role="scrolls ? 'region' : undefined"
        :aria-labelledby="scrolls ? `${id}-range` : undefined"
        :tabindex="scrolls ? 0 : undefined"
      >
        <!-- The roles stay when the phone layout below stops displaying it as a table. -->
        <table
          role="table"
          :style="{ '--columns': columns.length + 1 }"
          :aria-labelledby="`${id}-range`"
          :aria-busy="loading"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col" class="name">{{ t('timesheet.project') }}</th>
              <th
                role="columnheader"
                v-for="column in columns"
                :key="column.from"
                scope="col"
                :class="{ today: holdsToday(column) }"
                :aria-current="holdsToday(column) ? 'date' : undefined"
              >
                <span aria-hidden="true">{{ columnText(column).short }}</span>
                <span class="mb-visually-hidden">{{ columnText(column).full }}</span>
              </th>
              <th role="columnheader" scope="col" class="total">{{ t('timesheet.total') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup" v-for="entry in people" :key="entry.actorId">
            <tr role="row" v-if="grouped" class="person">
              <th role="rowheader" scope="rowgroup" class="name" translate="no">
                {{ entry.name }}
              </th>
              <td
                role="cell"
                v-for="(minutes, index) in columnMinutes(entry.rows, columns)"
                :key="index"
              >
                <template v-if="minutes > 0">
                  <span aria-hidden="true">{{ clock(minutes) }}</span>
                  <span class="mb-visually-hidden">{{ duration(minutes) }}</span>
                </template>
              </td>
              <td role="cell" class="total">
                <span aria-hidden="true">{{ clock(entry.total) }}</span>
                <span class="mb-visually-hidden">{{ duration(entry.total) }}</span>
              </td>
            </tr>
            <tr role="row" v-for="row in entry.rows" :key="row.project_id">
              <th
                role="rowheader"
                scope="row"
                class="name"
                :class="{ nested: grouped }"
                translate="no"
              >
                {{ projectName(row.project_id) }}
              </th>
              <td
                role="cell"
                v-for="(minutes, index) in columnMinutes([row], columns)"
                :key="index"
              >
                <template v-if="minutes > 0">
                  <span aria-hidden="true">{{ clock(minutes) }}</span>
                  <span class="mb-visually-hidden">{{ duration(minutes) }}</span>
                </template>
              </td>
              <td role="cell" class="total">
                <span aria-hidden="true">{{ clock(row.total_minutes) }}</span>
                <span class="mb-visually-hidden">{{ duration(row.total_minutes) }}</span>
              </td>
            </tr>
          </tbody>
          <tfoot role="rowgroup">
            <tr role="row">
              <th role="rowheader" scope="row" class="name">{{ t('timesheet.total') }}</th>
              <td
                role="cell"
                v-for="(minutes, index) in columnMinutes(allRows, columns)"
                :key="index"
              >
                <template v-if="minutes > 0">
                  <span aria-hidden="true">{{ clock(minutes) }}</span>
                  <span class="mb-visually-hidden">{{ duration(minutes) }}</span>
                </template>
              </td>
              <td role="cell" class="total" data-timesheet-total>
                <span aria-hidden="true">{{ clock(sheet.total_minutes) }}</span>
                <span class="mb-visually-hidden">{{ duration(sheet.total_minutes) }}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <section :aria-labelledby="`${id}-entries`" class="entries">
        <h2 :id="`${id}-entries`">{{ t('timesheet.entries') }}</h2>
        <ul>
          <li v-for="entry in entries" :key="entry.worklog.id">
            <span class="entry-minutes">{{ duration(entry.worklog.minutes) }}</span>
            <span class="entry-item">
              <RouterLink
                v-if="projectById.get(entry.project_id)"
                :to="{
                  name: 'item',
                  params: {
                    projectKey: projectById.get(entry.project_id)!.key,
                    itemId: entry.worklog.item_id,
                  },
                }"
                ><span class="reference" translate="no">{{ entry.item_ref }}</span>{{ ' '
                }}{{ entry.item_title }}</RouterLink
              >
              <template v-else>{{ entry.item_title }}</template>
              <span v-if="entry.worklog.note" class="entry-note">{{ entry.worklog.note }}</span>
            </span>
            <span class="entry-when">{{
              grouped
                ? t('worklog.entry', {
                    name: actorName(spentBy(entry)),
                    day: formatDay(i18n, entry.worklog.spent_on),
                  })
                : formatDay(i18n, entry.worklog.spent_on)
            }}</span>
          </li>
        </ul>
        <MbButton v-if="nextCursor" variant="quiet" size="sm" @click="loadMore">{{
          t('worklog.more')
        }}</MbButton>
      </section>
    </template>
  </template>
</template>

<style scoped>
.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.problem {
  color: var(--mb-color-danger);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: var(--mb-space-3) var(--mb-space-5);
  margin-block-end: var(--mb-space-5);
}

.when,
.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
}

.filters {
  align-items: end;
  gap: var(--mb-space-3);
}

h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
}

/* The one chevron there is points forward; back is the same one turned round. */
.back :deep(.mb-icon) {
  rotate: 180deg;
}

.field label {
  display: block;
  margin-block-end: var(--mb-space-1);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.field select {
  min-block-size: var(--mb-control-md);
  max-inline-size: 12rem;
  /* 16px or more on touch screens, so iOS doesn't zoom in on focus. */
  font-size: max(var(--mb-font-size-sm), 1em);
}

@media (pointer: coarse) {
  .field select {
    font-size: max(1rem, 16px);
  }
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--mb-space-2);
  padding-block: var(--mb-space-8);
  text-align: center;
}

.empty p {
  margin: 0;
}

.scroller {
  /* Holds the visually hidden text too, which would widen the page otherwise. */
  position: relative;
  overflow-x: auto;
}

.scroller:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

table {
  inline-size: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}

th,
td {
  padding: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
  text-align: end;
  white-space: nowrap;
}

thead th {
  color: var(--mb-color-text-muted);
  font-weight: 500;
}

thead .today {
  color: var(--mb-color-text);
  font-weight: 700;
}

/* The names and the totals stay in view while the days between them scroll. */
.name,
.total {
  position: sticky;
  background-color: var(--mb-color-bg);
}

.name {
  inset-inline-start: 0;
  max-inline-size: 16rem;
  font-weight: 500;
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}

.total {
  inset-inline-end: 0;
  font-weight: 600;
}

.nested {
  padding-inline-start: var(--mb-space-5);
  color: var(--mb-color-text-muted);
  font-weight: 400;
}

.person > *,
tfoot > tr > * {
  font-weight: 600;
}

tfoot > tr > * {
  border-block-end: 0;
}

.entries {
  margin-block-start: var(--mb-space-8);
}

.entries ul {
  margin: var(--mb-space-2) 0;
  padding: 0;
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

.entries li {
  display: grid;
  grid-template-columns: 6.5rem minmax(0, 1fr) auto;
  align-items: baseline;
  gap: var(--mb-space-1) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.entry-minutes {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.entry-item {
  overflow-wrap: anywhere;
}

.entry-item a {
  color: inherit;
}

.reference {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
}

.entry-note {
  display: block;
  color: var(--mb-color-text-muted);
}

.entry-when {
  color: var(--mb-color-text-muted);
}

@media (width < 40rem) {
  /*
   * Every column fits a phone: each row puts its name on a line of its own, above its numbers.
   * All rows share the table's columns, which widen, and then scroll, only for very long times.
   */
  table {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(min-content, 1fr));
    font-size: 0.875rem;
  }

  thead,
  tbody,
  tfoot,
  tr {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
  }

  th,
  td {
    padding-inline: 0.125rem;
  }

  thead th {
    white-space: normal;
    font-size: 0.75rem;
  }

  .name,
  .total {
    position: static;
  }

  .name {
    grid-column: 1 / -1;
    max-inline-size: none;
    padding-block-end: 0;
    border-block-end: 0;
  }

  td {
    padding-block-start: 0.125rem;
  }

  /* Names head their own lines, so their column needs no heading to look at. */
  thead .name {
    position: absolute;
    overflow: hidden;
    inline-size: 1px;
    block-size: 1px;
    padding: 0;
    clip-path: inset(50%);
  }

  .nested {
    padding-inline-start: var(--mb-space-3);
  }

  .field {
    flex: 1 1 8rem;
  }

  .field select {
    inline-size: 100%;
    max-inline-size: none;
  }

  .entries li {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .entry-item {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
