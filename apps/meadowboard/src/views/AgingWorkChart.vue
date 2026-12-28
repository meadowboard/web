<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { niceTicks } from '../connection/insights.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import type { Item, Project } from '../workspace/index.ts';
import type { AgingColumn, AgingPoint } from './aging.ts';
import { downloadCsv } from './download.ts';
import { formatStatusAge, statusAge } from './status-age.ts';
import { statusName } from './status-name.ts';

/**
 * Aging work in progress: every item under way as a dot, in the column of its status, as high as
 * the days it has spent there. Items that have waited far longer than the rest stand out at the
 * top. The table below holds the same items, oldest first, with links, for keyboard and screen
 * reader users.
 */
const props = defineProps<{
  points: readonly AgingPoint[];
  columns: readonly AgingColumn[];
  projects: ReadonlyMap<string, Project>;
  now: number;
  /** The time within which 85% of the recently finished work was done, in hours. */
  finishedWithin?: number;
  /** The name of the downloaded CSV file. */
  fileName: string;
  /** The id of the chart's heading, which names the picture together with its summary. */
  titleId: string;
}>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();

const columnName = (column: AgingColumn) =>
  column.status ? statusName(i18n, column.status) : t(column.categoryKey ?? '');
const reference = (item: Item) => {
  const key = props.projects.get(item.project_id)?.key;
  return key && item.number != null ? `${key}-${item.number}` : '';
};
const itemLink = (item: Item) => ({
  name: 'item',
  params: { projectKey: props.projects.get(item.project_id)?.key ?? '', itemId: item.id },
});
const age = (item: Item) => {
  const value = statusAge(item, props.now);
  return value ? formatStatusAge(i18n, value, 'long') : '';
};

/** A length of time in hours, as whole days, or whole hours under a day. */
const duration = (hours: number) =>
  formatStatusAge(
    i18n,
    hours >= 24
      ? { value: Math.round(hours / 24), unit: 'day' }
      : { value: Math.max(1, Math.round(hours)), unit: 'hour' },
    'long',
  );
const finishedNote = computed(() =>
  props.finishedWithin
    ? t('insights.aging.finishedWithin', { age: duration(props.finishedWithin) })
    : '',
);
const reachDays = computed(() => (props.finishedWithin ? props.finishedWithin / 24 : undefined));

/**
 * Downloads the table as CSV: unrounded days and the instant each item entered its status, for a
 * spreadsheet.
 */
function download() {
  const header = [
    t('insights.aging.reference'),
    t('insights.aging.item'),
    t('item.field.status'),
    t('insights.aging.daysColumn'),
    t('insights.aging.since'),
  ];
  const rows = props.points.map((point) => [
    reference(point.item),
    point.item.title,
    columnName(props.columns[point.column]!),
    String(Math.round(point.days * 100) / 100),
    point.item.status_changed_at ?? point.item.created_at ?? '',
  ]);
  downloadCsv(props.fileName, [header, ...rows]);
  announce(t('insights.csv.done', { count: rows.length }));
}

const summary = computed(() => {
  const oldest = props.points[0];
  if (!oldest) return t('insights.aging.empty');
  return t('insights.summary.aging', {
    count: props.points.length,
    item: reference(oldest.item) || oldest.item.title,
    status: columnName(props.columns[oldest.column]!),
    age: age(oldest.item),
  });
});

const showNote = computed(() => !!finishedNote.value && props.points.length > 0);

// Geometry, at the frame's real width so text keeps its size.
const frame = ref<HTMLElement>();
const width = ref(640);
const HEIGHT = 260;
const PAD = { top: 12, bottom: 32, start: 44, end: 16 };
const RADIUS = 6;
let observer: ResizeObserver | undefined;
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
  niceTicks(Math.max(1, reachDays.value ?? 0, ...props.points.map((p) => p.days))),
);
const yMax = computed(() => ticks.value.at(-1) ?? 1);
const plotWidth = computed(() => width.value - PAD.start - PAD.end);
const plotHeight = HEIGHT - PAD.top - PAD.bottom;
const band = computed(() => plotWidth.value / Math.max(1, props.columns.length));
const center = (column: number) => PAD.start + band.value * (column + 0.5);
const y = (days: number) => PAD.top + plotHeight - (days / yMax.value) * plotHeight;

/**
 * Dots of one column spread sideways in a fixed pattern, so items of the same age don't hide one
 * another and the picture is the same on every load.
 */
const SPREAD = [0, -1, 1, -2, 2];
const dots = computed(() => {
  const seen = new Map<number, number>();
  const step = Math.min(RADIUS * 2 + 2, band.value / 6);
  return props.points.map((point) => {
    const n = seen.get(point.column) ?? 0;
    seen.set(point.column, n + 1);
    return {
      point,
      cx: center(point.column) + SPREAD[n % SPREAD.length]! * step,
      cy: y(point.days),
    };
  });
});

const dayFormat = computed(
  () => new Intl.NumberFormat(formattingLocale(i18n.locale.value), { maximumFractionDigits: 0 }),
);

// Hover: the nearest dot within reach, which is larger than the dot itself.
const REACH = 16;
const hover = ref<number>();
function onPointer(event: PointerEvent) {
  const svg = event.currentTarget as SVGSVGElement;
  const box = svg.getBoundingClientRect();
  if (box.width === 0) return;
  const px = ((event.clientX - box.left) / box.width) * width.value;
  const py = ((event.clientY - box.top) / box.height) * HEIGHT;
  let best: number | undefined;
  let bestDistance = REACH;
  dots.value.forEach((dot, index) => {
    const distance = Math.hypot(dot.cx - px, dot.cy - py);
    if (distance <= bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  hover.value = best;
}
const hovered = computed(() => (hover.value === undefined ? undefined : dots.value[hover.value]));
const tooltipStyle = computed(() => {
  const dot = hovered.value;
  if (!dot) return {};
  const top = `${Math.max(0, dot.cy - 12)}px`;
  return dot.cx > width.value * 0.6
    ? { insetInlineEnd: `${width.value - dot.cx + 12}px`, insetBlockStart: top }
    : { insetInlineStart: `${dot.cx + 12}px`, insetBlockStart: top };
});
</script>

<template>
  <div class="aging">
    <p class="help">{{ t('insights.aging.help') }}</p>
    <div aria-live="polite">
      <p :id="`${id}-summary`" class="summary">{{ summary }}</p>
      <p v-if="showNote" :id="`${id}-note`" class="summary">{{ finishedNote }}</p>
    </div>
    <p v-if="columns.length === 0" class="help">{{ t('insights.aging.noStatuses') }}</p>
    <template v-else-if="points.length > 0">
      <div ref="frame" class="frame">
        <svg
          role="img"
          :aria-labelledby="`${titleId} ${id}-summary${showNote ? ` ${id}-note` : ''}`"
          :width="width"
          :height="HEIGHT"
          :viewBox="`0 0 ${width} ${HEIGHT}`"
          @pointermove="onPointer"
          @pointerleave="hover = undefined"
        >
          <!-- Formatted numbers, not translatable text. -->
          <g class="grid" translate="no">
            <g v-for="tick in ticks" :key="tick">
              <line :x1="PAD.start" :x2="width - PAD.end" :y1="y(tick)" :y2="y(tick)" />
              <text :x="PAD.start - 6" :y="y(tick)" text-anchor="end" dominant-baseline="middle">
                {{ t('insights.days', { value: tick }) }}
              </text>
            </g>
          </g>
          <g class="columns">
            <line
              v-for="(column, index) in columns.slice(1)"
              :key="column.key"
              class="divider"
              :x1="PAD.start + band * (index + 1)"
              :x2="PAD.start + band * (index + 1)"
              :y1="PAD.top"
              :y2="PAD.top + plotHeight"
            />
            <text
              v-for="(column, index) in columns"
              :key="`label-${column.key}`"
              class="column-label"
              :x="center(index)"
              :y="HEIGHT - 10"
              text-anchor="middle"
            >
              {{ columnName(column) }}
            </text>
          </g>
          <g v-if="reachDays !== undefined" class="reach">
            <line :x1="PAD.start" :x2="width - PAD.end" :y1="y(reachDays)" :y2="y(reachDays)" />
            <text :x="width - PAD.end" :y="y(reachDays) - 6" text-anchor="end">
              {{ t('insights.aging.finishedWithinLabel', { age: duration(finishedWithin!) }) }}
            </text>
          </g>
          <circle
            v-for="(dot, index) in dots"
            :key="dot.point.item.id"
            :class="['dot', { active: index === hover }]"
            :cx="dot.cx"
            :cy="dot.cy"
            :r="RADIUS"
          />
        </svg>
        <div v-if="hovered" class="tooltip" :style="tooltipStyle" aria-hidden="true">
          <p class="tooltip-title">
            <span v-if="reference(hovered.point.item)" translate="no">{{
              reference(hovered.point.item)
            }}</span>
            {{ hovered.point.item.title }}
          </p>
          <p>
            {{
              t('items.row.statusAge', {
                age: age(hovered.point.item),
                status: columnName(columns[hovered.point.column]!),
              })
            }}
          </p>
        </div>
      </div>
      <details>
        <summary>{{ t('insights.table') }}</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{{ t('insights.aging.item') }}</th>
              <th scope="col">{{ t('item.field.status') }}</th>
              <th scope="col">{{ t('items.column.statusAge') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="point in points" :key="point.item.id">
              <th scope="row">
                <RouterLink :to="itemLink(point.item)">
                  <span v-if="reference(point.item)" class="ref" translate="no">{{
                    reference(point.item)
                  }}</span>
                  {{ point.item.title }}
                </RouterLink>
              </th>
              <td class="status">{{ columnName(columns[point.column]!) }}</td>
              <td>
                <span aria-hidden="true" translate="no">{{
                  t('insights.days', { value: dayFormat.format(Math.floor(point.days)) })
                }}</span>
                <span class="mb-visually-hidden">{{ age(point.item) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <MbButton class="download" variant="secondary" size="sm" @click="download">
          {{ t('table.download.csv') }}
        </MbButton>
      </details>
    </template>
  </div>
</template>

<style scoped>
.help {
  margin: 0 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.summary {
  margin: 0 0 var(--mb-space-3);
  font-variant-numeric: tabular-nums;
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

.divider {
  stroke: var(--mb-color-hairline);
  stroke-width: 1;
  stroke-dasharray: 2 4;
}

.column-label {
  fill: var(--mb-color-text);
  font-size: 12px;
  font-weight: 500;
}

/* One series in the accent colour; each dot keeps a 2px surface ring so overlapping dots stay
   apart. */
.reach line {
  stroke: var(--mb-color-text-muted);
  stroke-width: 1.5;
  stroke-dasharray: 6 4;
}

.reach text {
  fill: var(--mb-color-text-muted);
  font-size: 11px;
}

.dot {
  fill: var(--mb-color-accent);
  stroke: var(--mb-color-surface);
  stroke-width: 2;
}

.dot.active {
  stroke: var(--mb-color-text);
}

.tooltip {
  position: absolute;
  max-inline-size: 18rem;
  padding: var(--mb-space-2) var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-surface);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
  pointer-events: none;
}

.tooltip p {
  margin: 0;
}

.tooltip-title {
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

td:last-child {
  text-align: end;
}

tbody th {
  font-weight: normal;
}

tbody a {
  display: inline-block;
  min-block-size: 24px;
  color: inherit;
}

.ref {
  color: var(--mb-color-text-muted);
}

@media (forced-colors: active) {
  .reach line {
    stroke: CanvasText;
  }

  .reach text {
    fill: CanvasText;
  }

  .dot {
    fill: CanvasText;
    stroke: Canvas;
  }
}
</style>
