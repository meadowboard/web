<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref, useId } from 'vue';
import type { LocalRecord } from '@meadowboard/sync-core';
import type { Field } from '../connection/config.ts';
import type { TimelineEvent } from '../connection/timeline.ts';
import { valueInWords } from '../fields/item-fields.ts';
import { useI18n } from '../i18n/index.ts';
import {
  useRecords,
  type Actor,
  type Cycle,
  type Item,
  type Label,
  type Project,
  type Release,
  type Status,
} from '../workspace/index.ts';
import { fullTime, relativeTime } from '../public/format.ts';
import ActorAvatar from './ActorAvatar.vue';
import { activityLines, foldRuns, type ActivityNames } from './activity.ts';
import { useItemTimeline } from './item-timeline.ts';
import { formatDay } from './releases.ts';
import { statusName } from './status-name.ts';

/**
 * What happened to an item, newest first, from its timeline on the server: changes, comments,
 * attachments, links and proposals, each with who made it and when.
 */
const props = defineProps<{
  item: Item;
  /**
   * Shows only the newest entries, without the heading or "Show older activity": a short
   * excerpt of the trace, as the review queue's context. The caller names the excerpt.
   */
  limit?: number;
}>();
const i18n = useI18n();
const { t, locale } = i18n;
const id = useId();

const actors = useRecords<Actor>('actor');
const statuses = useRecords<Status>('status');
const cycles = useRecords<Cycle>('cycle');
const releases = useRecords<Release>('release');
const labels = useRecords<Label>('label');
const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');
const allFields = useRecords<Field & LocalRecord>('field');
// Archived fields too, so earlier changes still read by name.
const fields = computed(() =>
  allFields.value.filter((f) => f.project_id === null || f.project_id === props.item.project_id),
);

const byId = <T extends { id: string }>(list: T[], key: string) => list.find((r) => r.id === key);

const names = computed<ActivityNames>(() => {
  const listFormat = new Intl.ListFormat(locale.value, { type: 'conjunction' });
  return {
    actor: (key) => byId(actors.value, key)?.display_name,
    status: (key) => {
      const status = byId(statuses.value, key);
      return status ? statusName(i18n, status) : undefined;
    },
    cycle: (key) => byId(cycles.value, key)?.name,
    release: (key) => byId(releases.value, key)?.name,
    label: (key) => byId(labels.value, key)?.name,
    item: (key) => {
      const other = byId(items.value, key);
      const project = other && byId(projects.value, other.project_id);
      if (!other) return undefined;
      return project && other.number != null
        ? t('activity.itemName', {
            reference: `${project.key}-${other.number}`,
            title: other.title,
          })
        : other.title;
    },
    priority: (value) => t('items.priority', { priority: String(value) }),
    day: (value) => formatDay(i18n, value),
    time: (value) => formatTime(value),
    list: (values) => listFormat.format(values),
    field: (key, value) => {
      const field = fields.value.find((f) => f.key === key);
      return field
        ? {
            name: field.name,
            value: valueInWords(field, value, {
              actor: (id) => byId(actors.value, id)?.display_name,
              day: (day) => formatDay(i18n, day),
              number: (n) => i18n.n(n),
              list: (values) => listFormat.format(values),
              yes: t('item.customFields.yes'),
              no: t('item.customFields.no'),
              unknown: t('activity.fieldValueUnknown'),
              someone: t('activity.someone'),
            }),
          }
        : undefined;
    },
  };
});

const formatTime = (iso: string) =>
  i18n.d(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

/** Who did it: the actor, and for an agent or app, the person it acted for. */
function who(event: TimelineEvent): string {
  const actor = names.value.actor(event.actor.id) ?? t('activity.someone');
  const principal =
    event.on_behalf_of && event.on_behalf_of.id !== event.actor.id
      ? (names.value.actor(event.on_behalf_of.id) ?? t('activity.someone'))
      : undefined;
  return principal ? t('activity.onBehalf', { actor, principal }) : actor;
}

const timeline = useItemTimeline(
  () => props.item.id,
  () => props.item.updated_at,
);
const events = computed(() => timeline.value?.events ?? []);
const state = computed(() => timeline.value?.state ?? 'loading');
const cursor = computed(() => timeline.value?.cursor ?? null);
const loadingMore = computed(() => timeline.value?.loadingMore ?? false);
const loadMore = () => timeline.value?.loadMore();

type Shape = Pick<Actor, 'kind' | 'display_name'>;

/** The actor's shape for the rail; an actor this device doesn't know still gets its kind. */
function shapeOf(ref: TimelineEvent['actor']): Shape {
  const actor = byId(actors.value, ref.id);
  return actor ?? { kind: ref.kind as Actor['kind'], display_name: t('activity.someone') };
}

const lines = computed(() =>
  events.value.flatMap((event) => {
    const delegated = event.on_behalf_of && event.on_behalf_of.id !== event.actor.id;
    return activityLines(event, names.value).map((line, index) => ({
      key: `${event.id}-${index}`,
      text: t(`activity.line.${line.key}`, { actor: who(event), ...line.params }),
      at: event.occurred_at,
      imported: Boolean(event.imported),
      erased: Boolean(event.erased_at),
      who: who(event),
      by: `${event.actor.id}|${delegated ? event.on_behalf_of!.id : ''}`,
      change: event.type === 'item.updated',
      actor: shapeOf(event.actor),
      principal: delegated ? shapeOf(event.on_behalf_of!) : undefined,
    }));
  }),
);

/** Runs of field changes by one actor within ten minutes fold into one line. */
const entries = computed(() => {
  const folded = foldRuns(lines.value);
  return props.limit === undefined ? folded : folded.slice(0, props.limit);
});

// Relative times ("5 minutes ago") move on while the page is open.
const now = ref(new Date());
const tick = setInterval(() => (now.value = new Date()), 60_000);
onBeforeUnmount(() => clearInterval(tick));
const ago = (at: string) => relativeTime(i18n, at, now.value);
const full = (at: string) => fullTime(i18n, at);
</script>

<template>
  <component
    :is="limit === undefined ? 'section' : 'div'"
    class="activity"
    :aria-labelledby="limit === undefined ? `${id}-heading` : undefined"
  >
    <h2 v-if="limit === undefined" :id="`${id}-heading`">{{ t('activity.heading') }}</h2>
    <p v-if="state === 'failed'" class="note">{{ t('activity.unavailable') }}</p>
    <p v-else-if="state === 'ready' && entries.length === 0" class="note">
      {{ t('activity.empty') }}
    </p>
    <ol v-else-if="entries.length > 0" class="trace">
      <li
        v-for="entry in entries"
        :key="entry.key"
        :class="['entry', { run: entry.lines.length > 1 }]"
      >
        <span class="node">
          <ActorAvatar :actor="entry.actor" :principal="entry.principal" size="sm" />
        </span>
        <details v-if="entry.lines.length > 1" class="fold">
          <summary class="line">
            <svg class="chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M6 3.5 10.5 8 6 12.5" />
            </svg>
            <span class="text">
              {{ t('activity.run', { actor: entry.who, count: entry.lines.length }) }}
            </span>
            <span class="meta">
              <time :datetime="entry.at" :title="full(entry.at)">{{ ago(entry.at) }}</time>
            </span>
          </summary>
          <ol class="folded">
            <li v-for="line in entry.lines" :key="line.key" class="line">
              <span class="text">{{ line.text }}</span>
              <span class="meta">
                <time :datetime="line.at" :title="full(line.at)">{{ ago(line.at) }}</time>
              </span>
            </li>
          </ol>
        </details>
        <div v-else class="line">
          <span class="text">{{ entry.text }}</span>
          <span class="meta">
            <time :datetime="entry.at" :title="full(entry.at)">{{ ago(entry.at) }}</time>
            <span v-if="entry.imported" class="imported">{{ t('activity.imported') }}</span>
            <span v-if="entry.erased" class="imported">{{ t('activity.erased') }}</span>
          </span>
        </div>
      </li>
    </ol>
    <MbButton
      v-if="state === 'ready' && cursor && limit === undefined"
      variant="secondary"
      :busy="loadingMore"
      class="more"
      @click="loadMore"
    >
      {{ t('activity.older') }}
    </MbButton>
  </component>
</template>

<style scoped>
.activity h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-lg);
}

.note {
  margin: 0;
  color: var(--mb-color-text-muted);
}

/*
 * The trace: a hairline rail with one node per entry, the actor's shape, so a run of agent
 * squares among people's circles shows at a glance where an agent worked.
 */
.trace {
  position: relative;
  display: grid;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.trace::before {
  position: absolute;
  inset-block: var(--mb-space-2);
  inset-inline-start: calc(var(--mb-avatar-sm) / 2 - 0.5px);
  border-inline-start: 1px solid var(--mb-color-hairline);
  content: '';
}

.entry {
  position: relative;
  display: grid;
  grid-template-columns: var(--mb-avatar-sm) minmax(0, 1fr);
  align-items: start;
  gap: var(--mb-space-3);
}

.node {
  display: grid;
  padding-block: 0.25rem;
  background: var(--mb-color-bg);
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--mb-space-3);
  min-block-size: 1.75rem;
  padding-block: 0.25rem;
}

summary.line {
  justify-content: start;
  column-gap: var(--mb-space-2);
  cursor: pointer;
  border-radius: var(--mb-radius-sm);
  list-style: none;
}

summary.line::-webkit-details-marker {
  display: none;
}

summary.line .meta {
  margin-inline-start: auto;
}

.chevron {
  flex: none;
  align-self: center;
  inline-size: 0.875rem;
  block-size: 0.875rem;
  overflow: visible;
  transform-origin: center;
  fill: none;
  stroke: var(--mb-color-text-subtle);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.chevron:dir(rtl) {
  transform: scaleX(-1);
}

.fold[open] .chevron {
  transform: rotate(90deg);
}

@media (prefers-reduced-motion: no-preference) {
  .chevron {
    transition: transform var(--mb-duration-fast) ease-out;
  }
}

@media (forced-colors: active) {
  .chevron {
    stroke: CanvasText;
  }
}

.folded {
  margin: 0;
  padding: 0;
  padding-inline-start: calc(0.875rem + var(--mb-space-2));
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

.text {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.meta {
  display: inline-flex;
  gap: var(--mb-space-2);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
}

.imported {
  padding-inline: var(--mb-space-1);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
}

.more {
  margin-block-start: var(--mb-space-2);
}
</style>
