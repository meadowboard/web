<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { niceTicks } from '../connection/insights.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { cycleDates } from './cycles.ts';
import { downloadCsv } from './download.ts';
import { averageVelocity, type VelocityPoint } from './velocity.ts';

/**
 * Velocity: for each recent cycle, a pair of bars for the work planned in it and the work
 * finished, with the average of the last ended cycles as a dashed line. The table below holds the
 * same numbers for keyboard and screen reader users.
 */
const props = defineProps<{
  points: readonly VelocityPoint[];
  measure: 'count' | 'estimate';
  /** The name of the downloaded CSV file. */
  fileName: string;
  /** The id of the chart's heading, which names the picture together with its summary. */
  titleId: string;
}>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();

const numberFormat = computed(
  () => new Intl.NumberFormat(formattingLocale(i18n.locale.value), { maximumFractionDigits: 1 }),
);
const format = (value: number) => numberFormat.value.format(value);
const cycleName = (point: VelocityPoint) =>
  point.current ? t('insights.velocity.current', { cycle: point.cycle.name }) : point.cycle.name;

const average = computed(() => averageVelocity(props.points));
const hasData = computed(() => props.points.some((p) => p.planned > 0 || p.completed > 0));
const summary = computed(() => {
  if (props.points.length === 0) return t('insights.velocity.empty');
  const avg = average.value;
  if (!avg) return t('insights.velocity.noneEnded');
  return t(
    props.measure === 'estimate'
      ? 'insights.summary.velocity.estimate'
      : 'insights.summary.velocity',
    { cycles: avg.cycles, average: avg.value },
  );
});

/** Downloads the table as CSV, with ISO dates, for a spreadsheet. */
function download() {
  const header = [
    t('insights.velocity.cycle'),
    t('insights.velocity.starts'),
    t('insights.velocity.ends'),
    t('insights.velocity.planned'),
    t('insights.series.completed'),
  ];
  const rows = props.points.map((point) => [
    point.cycle.name,
    point.cycle.starts_on,
    point.cycle.ends_on,
    String(point.planned),
    String(point.completed),
  ]);
  downloadCsv(props.fileName, [header, ...rows]);
  announce(t('insights.csv.done', { count: rows.length }));
}

// Geometry, at the frame's real width so text keeps its size.
const frame = ref<HTMLElement>();
const width = ref(640);
const HEIGHT = 240;
const PAD = { top: 12, bottom: 32, start: 44, end: 16 };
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
  niceTicks(Math.max(1, ...props.points.map((p) => Math.max(p.planned, p.completed)))),
);
const yMax = computed(() => ticks.value.at(-1) ?? 1);
const plotWidth = computed(() => width.value - PAD.start - PAD.end);
const plotHeight = HEIGHT - PAD.top - PAD.bottom;
const band = computed(() => plotWidth.value / Math.max(1, props.points.length));
const center = (index: number) => PAD.start + band.value * (index + 0.5);
const y = (value: number) => PAD.top + plotHeight - (value / yMax.value) * plotHeight;
/** Two thin bars per cycle with a 2px gap between them. */
const barWidth = computed(() => Math.max(4, Math.min(24, band.value * 0.3)));
const GAP = 2;

const bars = computed(() =>
  props.points.map((point, index) => {
    const mid = center(index);
    return {
      point,
      planned: { x: mid - GAP / 2 - barWidth.value, y: y(point.planned) },
      completed: { x: mid + GAP / 2, y: y(point.completed) },
    };
  }),
);
const baseline = computed(() => y(0));

/** A cycle's name, shortened with an ellipsis to fit under its bars. */
function shortName(point: VelocityPoint): string {
  const room = Math.max(3, Math.floor(band.value / 7));
  const name = point.cycle.name;
  return name.length > room ? `${name.slice(0, room - 1)}…` : name;
}

// Hover: the cycle under the pointer, anywhere in its band.
const hover = ref<number>();
function onPointer(event: PointerEvent) {
  const svg = event.currentTarget as SVGSVGElement;
  const box = svg.getBoundingClientRect();
  if (box.width === 0) return;
  const px = ((event.clientX - box.left) / box.width) * width.value;
  const index = Math.floor((px - PAD.start) / band.value);
  hover.value = index >= 0 && index < props.points.length ? index : undefined;
}
const hovered = computed(() => (hover.value === undefined ? undefined : bars.value[hover.value]));
const tooltipStyle = computed(() => {
  const bar = hovered.value;
  if (hover.value === undefined || !bar) return {};
  const x = center(hover.value);
  const top = `${Math.max(0, Math.min(bar.planned.y, bar.completed.y) - 12)}px`;
  return x > width.value * 0.6
    ? { insetInlineEnd: `${width.value - x + barWidth.value + 8}px`, insetBlockStart: top }
    : { insetInlineStart: `${x + barWidth.value + 8}px`, insetBlockStart: top };
});
</script>

<template>
  <div class="velocity">
    <p class="help">{{ t('insights.velocity.help') }}</p>
    <p :id="`${id}-summary`" class="summary" aria-live="polite">{{ summary }}</p>
    <template v-if="points.length > 0">
      <p v-if="!hasData" class="help">{{ t('insights.empty') }}</p>
      <template v-else>
        <ul class="legend">
          <li data-bar="planned">
            <svg width="12" height="12" aria-hidden="true">
              <rect x="1" y="1" width="10" height="10" rx="2" />
            </svg>
            {{ t('insights.velocity.planned') }}
          </li>
          <li data-bar="completed">
            <svg width="12" height="12" aria-hidden="true">
              <rect x="1" y="1" width="10" height="10" rx="2" />
            </svg>
            {{ t('insights.series.completed') }}
          </li>
        </ul>
        <div ref="frame" class="frame">
          <svg
            role="img"
            :aria-labelledby="`${titleId} ${id}-summary`"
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
                  {{ format(tick) }}
                </text>
              </g>
            </g>
            <g v-for="(bar, index) in bars" :key="bar.point.cycle.id">
              <rect
                v-if="hover === index"
                class="band"
                :x="PAD.start + band * index"
                :y="PAD.top"
                :width="band"
                :height="plotHeight"
              />
              <rect
                data-bar="planned"
                :class="{ current: bar.point.current }"
                :x="bar.planned.x"
                :y="bar.planned.y"
                :width="barWidth"
                :height="Math.max(0, baseline - bar.planned.y)"
                rx="2"
              />
              <rect
                data-bar="completed"
                :class="{ current: bar.point.current }"
                :x="bar.completed.x"
                :y="bar.completed.y"
                :width="barWidth"
                :height="Math.max(0, baseline - bar.completed.y)"
                rx="2"
              />
              <text
                class="cycle-label"
                translate="no"
                :x="center(index)"
                :y="HEIGHT - 10"
                text-anchor="middle"
              >
                {{ shortName(bar.point) }}
              </text>
            </g>
            <g v-if="average" class="average">
              <line
                :x1="PAD.start"
                :x2="width - PAD.end"
                :y1="y(average.value)"
                :y2="y(average.value)"
              />
              <text :x="width - PAD.end" :y="y(average.value) - 6" text-anchor="end">
                {{ t('insights.velocity.averageLabel', { value: average.value }) }}
              </text>
            </g>
          </svg>
          <div v-if="hovered" class="tooltip" :style="tooltipStyle" aria-hidden="true">
            <p class="tooltip-title" translate="no">{{ cycleName(hovered.point) }}</p>
            <p>
              {{
                t('insights.velocity.tooltip', {
                  completed: hovered.point.completed,
                  planned: hovered.point.planned,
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
                <th scope="col">{{ t('insights.velocity.cycle') }}</th>
                <th scope="col">{{ t('insights.velocity.dates') }}</th>
                <th scope="col">{{ t('insights.velocity.planned') }}</th>
                <th scope="col">{{ t('insights.series.completed') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="point in points" :key="point.cycle.id">
                <th scope="row" translate="no">{{ cycleName(point) }}</th>
                <td>{{ cycleDates(i18n, point.cycle) }}</td>
                <td>{{ format(point.planned) }}</td>
                <td>{{ format(point.completed) }}</td>
              </tr>
            </tbody>
          </table>
          <MbButton class="download" variant="secondary" size="sm" @click="download">
            {{ t('table.download.csv') }}
          </MbButton>
        </details>
      </template>
    </template>
  </div>
</template>

<style scoped>
.velocity {
  --bar-planned: var(--mb-color-chart-ramp-1);
  --bar-completed: var(--mb-color-accent);
}

.help {
  margin: 0 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.summary {
  margin: 0 0 var(--mb-space-3);
  font-variant-numeric: tabular-nums;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-4);
  margin: 0 0 var(--mb-space-2);
  padding: 0;
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

.legend li {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
}

[data-bar='planned'] rect,
rect[data-bar='planned'] {
  fill: var(--bar-planned);
}

[data-bar='completed'] rect,
rect[data-bar='completed'] {
  fill: var(--bar-completed);
}

/* The running cycle isn't over yet: its bars get a dashed outline. */
rect.current {
  stroke: var(--mb-color-text-muted);
  stroke-width: 1;
  stroke-dasharray: 3 2;
}

.band {
  fill: var(--mb-color-hairline);
  opacity: 0.5;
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

.cycle-label {
  fill: var(--mb-color-text);
  font-size: 12px;
}

.average line {
  stroke: var(--mb-color-text-muted);
  stroke-width: 1.5;
  stroke-dasharray: 6 4;
}

.average text {
  fill: var(--mb-color-text-muted);
  font-size: 11px;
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

tbody th {
  font-weight: normal;
}

@media (forced-colors: active) {
  .velocity {
    --bar-planned: Canvas;
    --bar-completed: CanvasText;
  }

  [data-bar='planned'] rect,
  rect[data-bar='planned'] {
    stroke: CanvasText;
  }

  .average line {
    stroke: CanvasText;
  }

  .average text {
    fill: CanvasText;
  }
}
</style>
