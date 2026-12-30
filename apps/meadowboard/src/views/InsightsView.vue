<script setup lang="ts">
import PageCrumbs from './PageCrumbs.vue';
import { announce, MbButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import {
  addDays,
  getInsightSeries,
  niceTicks,
  viewerTimeZone,
  type InsightChart,
  type InsightSeries,
} from '../connection/insights.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import {
  useRecords,
  type Cycle,
  type Item,
  type Project,
  type Status,
  type Team,
} from '../workspace/index.ts';
import { agingColumns, agingPoints } from './aging.ts';
import AgingWorkChart from './AgingWorkChart.vue';
import { downloadCsv as saveCsv } from './download.ts';
import { useMinuteClock } from './status-age.ts';
import { velocityPoints } from './velocity.ts';
import VelocityChart from './VelocityChart.vue';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import { formatDay, localToday, useProjectReleases } from './releases.ts';
import PageHeading from './PageHeading.vue';

/** Insights for a project, or for every project of a team. */
const props = defineProps<{ projectKey?: string; teamKey?: string }>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();
const account = useAccount();

const projects = useRecords<Project>('project');
const project = computed(() =>
  props.projectKey ? projects.value.find((p) => p.key === props.projectKey) : undefined,
);
const teams = useRecords<Team>('team');
const team = computed(() =>
  props.teamKey ? teams.value.find((x) => x.key === props.teamKey) : undefined,
);
const cycleRecords = useRecords<Cycle>('cycle');
const cycles = computed(() =>
  cycleRecords.value
    .filter((c) => c.project_id === project.value?.id)
    .toSorted((a, b) => b.starts_on.localeCompare(a.starts_on)),
);
const releases = useProjectReleases(() => project.value?.id);
const releaseList = computed(() => [...releases.value.unreleased, ...releases.value.released]);

usePageTitle(() => {
  const name = project.value?.name ?? team.value?.name;
  return name ? t('insights.pageTitle', { project: name }) : t('notFound.heading');
});

/** Aging work and velocity are worked out on this device from the work as it is now. */
const CHARTS = ['burn_up', 'cumulative_flow', 'cycle_time', 'flow', 'aging', 'velocity'] as const;
/** Charts of durations in hours, which always count items. */
const HOURS_CHARTS: readonly string[] = ['cycle_time', 'flow'];
const PERIODS = [2, 4, 12] as const;
/** Velocity compares a project's cycles, so it is offered only for a project that has some. */
const chartNames = computed(() =>
  CHARTS.filter((name) => name !== 'velocity' || cycles.value.length > 0),
);
const route = useRoute();
const chart = ref<(typeof CHARTS)[number]>('burn_up');
/**
 * A link can start the page on a chart with `?chart=<name>`, as the Cycles page does. Velocity is
 * offered only once the project's cycles have loaded, so wait for it, unless a chart is picked
 * first.
 */
const linkedChart = CHARTS.find((name) => name === route.query.chart);
let followLink = linkedChart !== undefined;
watch(
  chartNames,
  (names) => {
    if (!followLink || !linkedChart || !names.includes(linkedChart)) return;
    chart.value = linkedChart;
    followLink = false;
  },
  { immediate: true },
);
watch(chart, (name) => {
  if (name !== linkedChart) followLink = false;
});
/**
 * `all`, `cycle:<id>` or `release:<id>`. A link can start the page on one cycle or release with
 * `?cycle=<id>` or `?release=<id>`, as the Cycles and Releases pages do.
 */
function initialScope(): string {
  const { cycle, release } = route.query;
  if (typeof cycle === 'string' && cycles.value.some((c) => c.id === cycle))
    return `cycle:${cycle}`;
  if (typeof release === 'string' && releaseList.value.some((r) => r.id === release))
    return `release:${release}`;
  return 'all';
}
const scope = ref(initialScope());
/** Count items, or sum their estimates. Cycle time and flow always count items. */
const MEASURES = ['count', 'estimate'] as const;
// A link can also set the period (`?weeks=12`) and the measure (`?measure=estimate`).
const weeks = ref<(typeof PERIODS)[number]>(
  PERIODS.find((n) => String(n) === route.query.weeks) ?? 4,
);
const measure = ref<(typeof MEASURES)[number]>(
  MEASURES.find((name) => name === route.query.measure) ?? 'count',
);
/**
 * The address follows what is picked, so it can be shared, bookmarked or reopened where it was
 * left. The defaults (burn-up of all items over four weeks, counting items) add nothing.
 */
const router = useRouter();
watch([chart, scope, weeks, measure], ([name, picked, period, by]) => {
  const [kind, scopeId] = picked.split(':');
  const wanted = {
    chart: name === 'burn_up' ? undefined : name,
    cycle: kind === 'cycle' ? scopeId : undefined,
    release: kind === 'release' ? scopeId : undefined,
    weeks: period === 4 ? undefined : String(period),
    measure: by === 'count' ? undefined : by,
  };
  if (
    (Object.keys(wanted) as (keyof typeof wanted)[]).every(
      (key) => route.query[key] === wanted[key],
    )
  )
    return;
  void router.replace({ query: { ...route.query, ...wanted } });
});
const today = localToday();

const scopedCycle = computed(() =>
  scope.value.startsWith('cycle:')
    ? cycles.value.find((c) => `cycle:${c.id}` === scope.value)
    : undefined,
);

const query = computed(() => {
  // Velocity is worked out on this device and asks the server for nothing.
  if (chart.value === 'velocity') return undefined;
  const conditions: unknown[] = [];
  if (project.value) conditions.push({ field: 'project', op: 'in', value: [project.value.id] });
  else if (team.value) conditions.push({ field: 'team', op: 'in', value: [team.value.id] });
  else return undefined;
  const [kind, scopeId] = scope.value.split(':');
  if (kind === 'cycle' || kind === 'release')
    conditions.push({ field: kind, op: 'in', value: [scopeId] });
  const cycle = scopedCycle.value;
  const from = cycle ? cycle.starts_on : addDays(today, -7 * weeks.value + 1);
  const to = cycle ? cycle.ends_on : today;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  // Aging work draws how long finished work took as a reference, from cycle time's summary.
  const aging = chart.value === 'aging';
  return {
    chart: aging ? ('cycle_time' as const) : (chart.value as InsightChart),
    filter: { all: conditions },
    from,
    to,
    interval: aging || days > 60 ? ('week' as const) : ('day' as const),
    measure: aging || HOURS_CHARTS.includes(chart.value) ? ('count' as const) : measure.value,
    time_zone: viewerTimeZone(),
    today,
  };
});

// Aging work in progress, from the items on this device.
const allItems = useRecords<Item>('item');
const allStatuses = useRecords<Status>('status');
const scopeProjects = computed(() =>
  project.value
    ? [project.value]
    : projects.value.filter((p) => team.value && p.team_id === team.value.id && !p.archived_at),
);
const projectsById = computed(() => new Map(scopeProjects.value.map((p) => [p.id, p])));
const agingColumnList = computed(() => agingColumns(allStatuses.value, scopeProjects.value));
const now = useMinuteClock();
const agingItems = computed(() => {
  const [kind, scopeId] = scope.value.split(':');
  return allItems.value.filter(
    (item) =>
      projectsById.value.has(item.project_id) &&
      (kind === 'cycle' ? item.cycle_id === scopeId : true) &&
      (kind === 'release' ? item.release_id === scopeId : true),
  );
});
const aging = computed(() => agingPoints(agingItems.value, agingColumnList.value, now.value));
const velocity = computed(() =>
  project.value
    ? velocityPoints(
        cycleRecords.value,
        allItems.value,
        allStatuses.value,
        project.value.id,
        measure.value,
        today,
      )
    : [],
);
/** The time within which 85% of the work finished in the period was done, in hours. */
const finishedWithin = computed(() => {
  const hours = series.value?.chart === 'cycle_time' ? series.value.summary?.p85_hours : undefined;
  return typeof hours === 'number' && hours > 0 ? hours : undefined;
});

const series = ref<InsightSeries>();
const problem = ref<string>();
const loading = ref(false);
let request = 0;

async function load() {
  const q = query.value;
  if (!account || !q) return;
  const mine = ++request;
  loading.value = true;
  const answer = await getInsightSeries(q);
  if (mine !== request) return;
  loading.value = false;
  if (answer.kind === 'ok') {
    series.value = answer.series;
    problem.value = undefined;
  } else {
    series.value = undefined;
    problem.value =
      answer.reasonKey === 'insight.too_many_items' ? 'insights.tooMany' : 'insights.failed';
  }
}

watch(query, load, { immediate: true, deep: true });

/**
 * The series of each chart. Burn-up and cycle time draw two lines, the first being the one the
 * chart is about. Cumulative flow stacks its five stages, done at the bottom.
 */
const LINES: Record<InsightChart, { key: string; label: string }[]> = {
  cumulative_flow: [
    { key: 'done', label: 'insights.series.done' },
    { key: 'review', label: 'insights.series.review' },
    { key: 'in_progress', label: 'insights.series.in_progress' },
    { key: 'todo', label: 'insights.series.todo' },
    { key: 'backlog', label: 'insights.series.backlog' },
  ],
  burn_up: [
    { key: 'completed', label: 'insights.series.completed' },
    { key: 'scope', label: 'insights.series.scope' },
  ],
  cycle_time: [
    { key: 'p50_hours', label: 'insights.series.p50' },
    { key: 'p85_hours', label: 'insights.series.p85' },
  ],
  // Where finished work waited: from ready to done, and in review alone.
  flow: [
    { key: 'lead_p50_hours', label: 'insights.series.lead' },
    { key: 'review_p50_hours', label: 'insights.series.reviewWait' },
  ],
};
/** The counts the flow table adds after its lines. */
const FLOW_COUNTS = [
  { key: 'completed', label: 'insights.series.finished' },
  { key: 'by_agents', label: 'insights.series.byAgents' },
  { key: 'first_pass', label: 'insights.series.firstPass' },
  { key: 'reworked', label: 'insights.series.reworked' },
];
const shownChart = computed(() => series.value?.chart ?? 'burn_up');
const stacked = computed(() => shownChart.value === 'cumulative_flow');
// Most projects have no review status: their review band would always be empty.
const lines = computed(() =>
  LINES[shownChart.value].filter(
    (line) =>
      line.key !== 'review' || (series.value?.points ?? []).some((p) => (p.values.review ?? 0) > 0),
  ),
);
const points = computed(() => series.value?.points ?? []);
const hasData = computed(() =>
  points.value.some((p) => lines.value.some((line) => (p.values[line.key] ?? 0) > 0)),
);

const numberFormat = computed(
  () => new Intl.NumberFormat(formattingLocale(i18n.locale.value), { maximumFractionDigits: 1 }),
);
const shortDay = computed(
  () =>
    new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }),
);
const dayLabel = (day: string) => shortDay.value.format(Date.parse(day));
function valueText(value: number | null | undefined): string {
  if (value === null || value === undefined) return t('insights.noValue');
  return HOURS_CHARTS.includes(series.value?.chart ?? '')
    ? t('insights.hours', { value })
    : numberFormat.value.format(value);
}

const summary = computed(() => {
  const last = points.value.at(-1);
  if (!series.value || !last) return '';
  if (series.value.chart === 'cumulative_flow') {
    return t('insights.summary.cumulative_flow', {
      backlog: last.values.backlog ?? 0,
      todo: last.values.todo ?? 0,
      inProgress: last.values.in_progress ?? 0,
      review: last.values.review ?? 0,
      done: last.values.done ?? 0,
    });
  }
  if (series.value.chart === 'flow') {
    const total = (key: string) => points.value.reduce((sum, p) => sum + (p.values[key] ?? 0), 0);
    return t('insights.summary.flow', {
      count: total('completed'),
      byAgents: total('by_agents'),
      firstPass: total('first_pass'),
      reworked: total('reworked'),
    });
  }
  if (series.value.chart === 'cycle_time') {
    const count = points.value.reduce((sum, p) => sum + (p.values.completed ?? 0), 0);
    return t('insights.summary.cycle_time', { count });
  }
  return t(
    series.value.measure === 'estimate'
      ? 'insights.summary.burn_up.estimate'
      : 'insights.summary.burn_up',
    {
      completed: last.values.completed ?? 0,
      scope: last.values.scope ?? 0,
    },
  );
});

// Geometry. The chart is drawn at its real width so text keeps its size.
const frame = ref<HTMLElement>();
const width = ref(640);
const HEIGHT = 240;
const PAD = { top: 12, bottom: 28, start: 44 };
/**
 * Series names are written at the end of their line or band, so identity never rests on colour
 * or the legend alone. A narrow chart has no room for them and keeps the legend only.
 */
const LABEL_ROOM = 120;
const directLabels = computed(() => width.value >= 480);
const padEnd = computed(() => (directLabels.value ? LABEL_ROOM : 16));
let observer: ResizeObserver | undefined;
// The frame appears once the first series arrives, so watch for it rather than mounting.
watch(frame, (element) => {
  observer?.disconnect();
  if (!element || typeof ResizeObserver === 'undefined') return;
  observer ??= new ResizeObserver(([entry]) => {
    if (entry) width.value = Math.max(280, Math.round(entry.contentRect.width));
  });
  observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());

const ticks = computed(() =>
  niceTicks(
    Math.max(
      0,
      ...points.value.map((p) =>
        stacked.value
          ? lines.value.reduce((sum, l) => sum + (p.values[l.key] ?? 0), 0)
          : Math.max(0, ...lines.value.map((l) => p.values[l.key] ?? 0)),
      ),
    ),
  ),
);
const yMax = computed(() => ticks.value.at(-1) ?? 1);
const plotWidth = computed(() => width.value - PAD.start - padEnd.value);
const plotHeight = HEIGHT - PAD.top - PAD.bottom;
const x = (index: number) =>
  PAD.start +
  (points.value.length <= 1
    ? plotWidth.value / 2
    : (index / (points.value.length - 1)) * plotWidth.value);
const y = (value: number) => PAD.top + plotHeight - (value / yMax.value) * plotHeight;

/** One SVG path per line; a missing value (no finished items) breaks the line. */
const paths = computed(() =>
  (stacked.value ? [] : lines.value).map((line) => {
    let d = '';
    let pen = false;
    points.value.forEach((point, index) => {
      const value = point.values[line.key];
      if (value === null || value === undefined) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
      pen = true;
    });
    return { ...line, d };
  }),
);
/** Cumulative flow: each stage is the band between the stages below it and itself. */
const areas = computed(() => {
  if (!stacked.value) return [];
  const below = points.value.map(() => 0);
  return lines.value.map((line) => {
    const lower = [...below];
    points.value.forEach((point, index) => {
      below[index]! += point.values[line.key] ?? 0;
    });
    const top = below.map((value, index) => `${x(index).toFixed(1)} ${y(value).toFixed(1)}`);
    const bottom = lower
      .map((value, index) => `${x(index).toFixed(1)} ${y(value).toFixed(1)}`)
      .toReversed();
    return { ...line, d: `M${top.join('L')}L${bottom.join('L')}Z` };
  });
});

/** Single values that no line joins get a dot, so they stay visible. */
const dots = computed(() =>
  (stacked.value ? [] : lines.value).flatMap((line, lineIndex) =>
    points.value.flatMap((point, index) => {
      const value = point.values[line.key];
      const prev = points.value[index - 1]?.values[line.key];
      const next = points.value[index + 1]?.values[line.key];
      const alone = (prev === null || prev === undefined) && (next === null || next === undefined);
      return value !== null && value !== undefined && alone
        ? [{ key: `${line.key}-${index}`, line: lineIndex, cx: x(index), cy: y(value) }]
        : [];
    }),
  ),
);
/** A name for each line at its last value, or each band at its middle, kept 13px apart. */
const endLabels = computed(() => {
  if (!directLabels.value || points.value.length === 0) return [];
  const last = points.value.length - 1;
  let wanted: { key: string; label: string; index: number; y: number }[];
  if (stacked.value) {
    let below = 0;
    wanted = lines.value.flatMap((line, index) => {
      const value = points.value[last]!.values[line.key] ?? 0;
      const middle = below + value / 2;
      below += value;
      // A band thinner than a line of text is named by the legend only.
      const thick = (value / yMax.value) * plotHeight >= 13;
      return thick ? [{ key: line.key, label: line.label, index, y: y(middle) }] : [];
    });
  } else {
    wanted = lines.value.flatMap((line, index) => {
      const at = points.value.findLastIndex((p) => p.values[line.key] != null);
      const value = at < 0 ? undefined : points.value[at]!.values[line.key];
      return value == null ? [] : [{ key: line.key, label: line.label, index, y: y(value) }];
    });
  }
  // Top to bottom, each at least a line below the one above.
  const placed = wanted.toSorted((a, b) => a.y - b.y);
  placed.forEach((label, i) => {
    const above = placed[i - 1];
    if (above && label.y - above.y < 13) label.y = above.y + 13;
  });
  return placed;
});

const xLabels = computed(() => {
  const n = points.value.length;
  if (n === 0) return [];
  const picks = n <= 2 ? [...Array(n).keys()] : [0, Math.floor((n - 1) / 2), n - 1];
  return picks.map((index) => ({
    index,
    x: x(index),
    text: dayLabel(points.value[index]!.date),
    anchor: index === 0 ? 'start' : index === n - 1 ? 'end' : 'middle',
  }));
});

// Hover: a crosshair on the nearest point, with its values.
const hover = ref<number>();
function onPointer(event: PointerEvent) {
  const svg = event.currentTarget as SVGSVGElement;
  const box = svg.getBoundingClientRect();
  const n = points.value.length;
  if (n === 0 || box.width === 0) return;
  const px = ((event.clientX - box.left) / box.width) * width.value;
  const ratio = (px - PAD.start) / plotWidth.value;
  hover.value = Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))));
}
const hovered = computed(() => (hover.value === undefined ? undefined : points.value[hover.value]));
const tooltipStyle = computed(() => {
  if (hover.value === undefined) return {};
  const left = x(hover.value);
  const flip = left > width.value * 0.6;
  return flip
    ? { insetInlineEnd: `${width.value - left + 8}px` }
    : { insetInlineStart: `${left + 8}px` };
});

/** Downloaded files start with the project's or team's key. */
const filePrefix = computed(() => project.value?.key ?? team.value?.key ?? 'insights');

/** The table's value columns after the day: the lines, then the chart's counts. */
const tableColumns = computed(() => [
  ...lines.value,
  ...(shownChart.value === 'cycle_time'
    ? [{ key: 'completed', label: 'insights.series.finished' }]
    : shownChart.value === 'cumulative_flow'
      ? [{ key: 'cancelled', label: 'insights.series.cancelled' }]
      : shownChart.value === 'flow'
        ? FLOW_COUNTS
        : []),
]);

/**
 * Downloads the table as CSV, with the values unrounded and days in ISO 8601, for a spreadsheet.
 * Columns in hours say so in their heading, since the cells hold bare numbers.
 */
function downloadCsv() {
  const chartName = series.value?.chart;
  if (!chartName || points.value.length === 0) return;
  const hours = (key: string) => key.endsWith('_hours');
  const header = [
    tableDateHeading.value,
    ...tableColumns.value.map((column) =>
      hours(column.key)
        ? t('insights.csv.hoursColumn', { column: t(column.label) })
        : t(column.label),
    ),
  ];
  const body = points.value.map((point) => [
    point.date,
    ...tableColumns.value.map((column) => {
      const value = point.values[column.key];
      return value === null || value === undefined ? '' : String(value);
    }),
  ]);
  saveCsv(`${filePrefix.value}-${chartName.replaceAll('_', '-')}.csv`, [header, ...body]);
  announce(t('insights.csv.done', { count: points.value.length }));
}

const tableDateHeading = computed(() =>
  t(series.value?.interval === 'week' ? 'insights.table.week' : 'insights.table.day'),
);
</script>

<template>
  <div v-if="project || team">
    <ProjectHeader
      v-if="project"
      :project="project"
      :page="t('insights.heading')"
      :help="t('insights.help')"
    />
    <template v-else-if="team">
      <PageCrumbs
        class="crumbs"
        :links="[
          { label: t('teams.heading'), to: { name: 'teams' } },
          {
            label: team.name,
            to: { name: 'team-page', params: { teamKey: team.key } },
            translate: false,
          },
        ]"
      />
      <PageHeading :heading="t('insights.heading')" :help="t('insights.help.team')" />
    </template>
    <p v-if="!account" class="help">{{ t('insights.noServer') }}</p>
    <template v-else>
      <div class="controls">
        <fieldset class="charts">
          <legend>{{ t('insights.chart') }}</legend>
          <label v-for="name in chartNames" :key="name" class="choice">
            <input v-model="chart" type="radio" :name="`${id}-chart`" :value="name" />
            <span>{{ t(`insights.chart.${name}`) }}</span>
          </label>
        </fieldset>
        <div v-if="project && chart !== 'velocity'" class="field">
          <label :for="`${id}-scope`">{{ t('insights.items') }}</label>
          <select :id="`${id}-scope`" v-model="scope">
            <option value="all">{{ t('insights.items.all') }}</option>
            <optgroup v-if="cycles.length > 0" :label="t('insights.items.cycles')">
              <option
                v-for="cycle in cycles"
                :key="cycle.id"
                translate="no"
                :value="`cycle:${cycle.id}`"
              >
                {{ cycle.name }}
              </option>
            </optgroup>
            <optgroup v-if="releaseList.length > 0" :label="t('insights.items.releases')">
              <option
                v-for="release in releaseList"
                :key="release.id"
                translate="no"
                :value="`release:${release.id}`"
              >
                {{ release.name }}
              </option>
            </optgroup>
          </select>
        </div>
        <div v-if="!HOURS_CHARTS.includes(chart) && chart !== 'aging'" class="field">
          <label :for="`${id}-measure`">{{ t('insights.measure') }}</label>
          <select :id="`${id}-measure`" v-model="measure">
            <option v-for="name in MEASURES" :key="name" :value="name">
              {{ t(`insights.measure.${name}`) }}
            </option>
          </select>
        </div>
        <div v-if="chart !== 'velocity' && !scopedCycle" class="field">
          <label :for="`${id}-period`">{{ t('insights.period') }}</label>
          <select :id="`${id}-period`" v-model.number="weeks">
            <option v-for="n in PERIODS" :key="n" :value="n">
              {{ t('insights.period.weeks', { weeks: n }) }}
            </option>
          </select>
        </div>
        <p v-else-if="scopedCycle && chart !== 'velocity'" class="help period-note">
          {{
            t('insights.period.cycle', {
              from: formatDay(i18n, scopedCycle.starts_on),
              to: formatDay(i18n, scopedCycle.ends_on),
            })
          }}
        </p>
      </div>

      <section class="chart" :aria-labelledby="`${id}-title`" :aria-busy="loading">
        <h2 :id="`${id}-title`">{{ t(`insights.chart.${chart}`) }}</h2>
        <AgingWorkChart
          v-if="chart === 'aging'"
          :points="aging"
          :columns="agingColumnList"
          :projects="projectsById"
          :now="now"
          :finished-within="finishedWithin"
          :file-name="`${filePrefix}-aging-work.csv`"
          :title-id="`${id}-title`"
        />
        <VelocityChart
          v-else-if="chart === 'velocity'"
          :points="velocity"
          :measure="measure"
          :file-name="`${filePrefix}-velocity.csv`"
          :title-id="`${id}-title`"
        />
        <p v-else-if="problem" class="problem" role="alert">{{ t(problem) }}</p>
        <p v-else-if="!series" class="help">{{ t('insights.loading') }}</p>
        <template v-else>
          <p :id="`${id}-summary`" class="summary" aria-live="polite">{{ summary }}</p>
          <p v-if="!hasData" class="help">{{ t('insights.empty') }}</p>
          <template v-else>
            <ul class="legend">
              <li
                v-for="(line, index) in lines"
                :key="line.key"
                :data-line="stacked ? undefined : index"
                :data-area="stacked ? index : undefined"
              >
                <svg v-if="stacked" width="12" height="12" aria-hidden="true">
                  <rect x="0" y="0" width="12" height="12" rx="2" />
                </svg>
                <svg v-else width="20" height="8" aria-hidden="true">
                  <line x1="1" y1="4" x2="19" y2="4" />
                </svg>
                {{ t(line.label) }}
              </li>
            </ul>
            <div ref="frame" class="frame">
              <svg
                role="img"
                :aria-labelledby="`${id}-title ${id}-summary`"
                :width="width"
                :height="HEIGHT"
                :viewBox="`0 0 ${width} ${HEIGHT}`"
                @pointermove="onPointer"
                @pointerleave="hover = undefined"
              >
                <!-- Formatted numbers and dates, not translatable text. -->
                <g class="grid" translate="no">
                  <g v-for="tick in ticks" :key="tick">
                    <line :x1="PAD.start" :x2="width - padEnd" :y1="y(tick)" :y2="y(tick)" />
                    <text
                      :x="PAD.start - 6"
                      :y="y(tick)"
                      text-anchor="end"
                      dominant-baseline="middle"
                    >
                      {{
                        HOURS_CHARTS.includes(series.chart)
                          ? t('insights.hours', { value: tick })
                          : numberFormat.format(tick)
                      }}
                    </text>
                  </g>
                  <text
                    v-for="label in xLabels"
                    :key="label.index"
                    :x="label.x"
                    :y="HEIGHT - 8"
                    :text-anchor="label.anchor"
                  >
                    {{ label.text }}
                  </text>
                </g>
                <path
                  v-for="(area, index) in areas"
                  :key="area.key"
                  class="area"
                  :data-area="index"
                  :d="area.d"
                />
                <line
                  v-if="hover !== undefined"
                  class="crosshair"
                  :x1="x(hover)"
                  :x2="x(hover)"
                  :y1="PAD.top"
                  :y2="PAD.top + plotHeight"
                />
                <path
                  v-for="(path, index) in paths"
                  :key="path.key"
                  class="line"
                  :data-line="index"
                  :d="path.d"
                />
                <text
                  v-for="label in endLabels"
                  :key="`label-${label.key}`"
                  class="end-label"
                  :x="width - padEnd + 8"
                  :y="label.y"
                  dominant-baseline="middle"
                  aria-hidden="true"
                >
                  {{ t(label.label) }}
                </text>
                <circle
                  v-for="dot in dots"
                  :key="dot.key"
                  class="dot"
                  :data-line="dot.line"
                  :cx="dot.cx"
                  :cy="dot.cy"
                  r="4"
                />
              </svg>
              <div v-if="hovered" class="tooltip" :style="tooltipStyle" aria-hidden="true">
                <p class="tooltip-date">{{ formatDay(i18n, hovered.date) }}</p>
                <p v-for="line in lines" :key="line.key">
                  {{ t(line.label) }}: <strong>{{ valueText(hovered.values[line.key]) }}</strong>
                </p>
              </div>
            </div>
          </template>
          <details v-if="points.length > 0">
            <summary>{{ t('insights.table') }}</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">{{ tableDateHeading }}</th>
                  <th v-for="line in lines" :key="line.key" scope="col">{{ t(line.label) }}</th>
                  <th v-if="series.chart === 'cycle_time'" scope="col">
                    {{ t('insights.series.finished') }}
                  </th>
                  <th v-if="series.chart === 'cumulative_flow'" scope="col">
                    {{ t('insights.series.cancelled') }}
                  </th>
                  <template v-if="series.chart === 'flow'">
                    <th v-for="count in FLOW_COUNTS" :key="count.key" scope="col">
                      {{ t(count.label) }}
                    </th>
                  </template>
                </tr>
              </thead>
              <tbody translate="no">
                <tr v-for="point in points" :key="point.date">
                  <th scope="row">{{ formatDay(i18n, point.date) }}</th>
                  <td v-for="line in lines" :key="line.key">
                    {{ valueText(point.values[line.key]) }}
                  </td>
                  <td v-if="series.chart === 'cycle_time'">
                    {{ numberFormat.format(point.values.completed ?? 0) }}
                  </td>
                  <td v-if="series.chart === 'cumulative_flow'">
                    {{ numberFormat.format(point.values.cancelled ?? 0) }}
                  </td>
                  <template v-if="series.chart === 'flow'">
                    <td v-for="count in FLOW_COUNTS" :key="count.key">
                      {{ numberFormat.format(point.values[count.key] ?? 0) }}
                    </td>
                  </template>
                </tr>
              </tbody>
            </table>
            <MbButton class="download" variant="secondary" size="sm" @click="downloadCsv">
              {{ t('table.download.csv') }}
            </MbButton>
          </details>
        </template>
      </section>
    </template>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
.crumbs {
  margin-block-end: var(--mb-space-2);
}

h1 {
  margin-block: 0 var(--mb-space-3);
}

.help {
  margin: 0 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--mb-space-3) var(--mb-space-5);
  margin-block-end: var(--mb-space-5);
}

.charts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.charts legend,
.field label {
  display: block;
  margin-block-end: var(--mb-space-1);
  padding: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.choice input {
  accent-color: var(--mb-color-accent);
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: 24px;
}

.field select {
  min-block-size: var(--mb-control-md);
}

.period-note {
  margin: 0;
}

.chart h2 {
  margin: 0 0 var(--mb-space-1);
  font-size: var(--mb-font-size-lg);
}

.summary {
  margin: 0 0 var(--mb-space-3);
  font-variant-numeric: tabular-nums;
}

.problem {
  color: var(--mb-color-danger);
}

/* Two lines: the one the chart is about in the accent colour, the other muted and dashed, so
   they differ in lightness and pattern, never in hue alone. */
.chart {
  --line-0: var(--mb-color-accent);
  --line-1: var(--mb-color-text-muted);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin: 0 0 var(--mb-space-2);
  padding: 0;
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

.legend li {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
}

.legend line,
.line {
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

[data-line='0'] line,
.line[data-line='0'] {
  stroke: var(--line-0);
}

[data-line='1'] line,
.line[data-line='1'] {
  stroke: var(--line-1);
  stroke-dasharray: 4 4;
}

.dot[data-line='0'] {
  fill: var(--line-0);
}

.dot[data-line='1'] {
  fill: var(--line-1);
}

.dot {
  stroke: var(--mb-color-surface);
  stroke-width: 2;
}

.frame {
  position: relative;
  inline-size: 100%;
  max-inline-size: 64rem;
  overflow: hidden;
}

.frame svg {
  display: block;
  max-inline-size: 100%;
  touch-action: pan-y;
}

.grid line {
  stroke: var(--mb-color-hairline);
  stroke-width: 1;
}

.grid text {
  fill: var(--mb-color-text-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.end-label {
  fill: var(--mb-color-text);
  font-size: 12px;
  font-weight: 500;
}

.crosshair {
  stroke: var(--mb-color-text-muted);
  stroke-width: 1;
}

.tooltip {
  position: absolute;
  inset-block-start: 0;
  padding: var(--mb-space-2) var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-surface);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
  pointer-events: none;
  white-space: nowrap;
}

.tooltip p {
  margin: 0;
}

.tooltip-date {
  font-weight: 600;
}

.download {
  margin-block-start: var(--mb-space-3);
}

details {
  margin-block-start: var(--mb-space-4);
}

summary {
  cursor: pointer;
  min-block-size: 24px;
}

table {
  margin-block-start: var(--mb-space-2);
  border-collapse: collapse;
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}

th,
td {
  padding: var(--mb-space-1) var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
  text-align: start;
}

td {
  text-align: end;
}

/* Cumulative flow: an ordinal one-hue ramp, the most prominent step for done. Each band is
   outlined in the surface colour, so neighbours stay apart. */
.area {
  stroke: var(--mb-color-surface);
  stroke-width: 2;
  stroke-linejoin: round;
}

[data-area='0'] rect,
.area[data-area='0'] {
  fill: var(--mb-color-chart-ramp-5);
}

[data-area='1'] rect,
.area[data-area='1'] {
  fill: var(--mb-color-chart-ramp-4);
}

[data-area='2'] rect,
.area[data-area='2'] {
  fill: var(--mb-color-chart-ramp-3);
}

[data-area='3'] rect,
.area[data-area='3'] {
  fill: var(--mb-color-chart-ramp-2);
}

[data-area='4'] rect,
.area[data-area='4'] {
  fill: var(--mb-color-chart-ramp-1);
}

@media (forced-colors: active) {
  .area {
    stroke: Canvas;
  }

  .chart {
    --line-0: CanvasText;
    --line-1: GrayText;
  }
}
</style>
