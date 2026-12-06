<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import type { LocalRecord } from '@meadowboard/sync-core';
import type { Field } from '../connection/config.ts';
import { readTimeline, type TimelineEvent } from '../connection/timeline.ts';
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
import { activityLines, type ActivityNames } from './activity.ts';
import { formatDay } from './releases.ts';
import { statusName } from './status-name.ts';

/**
 * What happened to an item, newest first, from its timeline on the server: changes, comments,
 * attachments, links and proposals, each with who made it and when.
 */
const props = defineProps<{ item: Item }>();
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

const events = ref<TimelineEvent[]>([]);
const cursor = ref<string | null>(null);
const state = ref<'loading' | 'ready' | 'failed'>('loading');
const loadingMore = ref(false);

async function load() {
  const itemId = props.item.id;
  const page = await readTimeline(itemId);
  if (itemId !== props.item.id) return;
  if (!page) {
    state.value = 'failed';
    return;
  }
  events.value = page.events;
  cursor.value = page.next_cursor;
  state.value = 'ready';
}

async function loadMore() {
  if (!cursor.value || loadingMore.value) return;
  loadingMore.value = true;
  const page = await readTimeline(props.item.id, cursor.value);
  loadingMore.value = false;
  if (!page) return;
  const seen = new Set(events.value.map((e) => e.id));
  events.value = [...events.value, ...page.events.filter((e) => !seen.has(e.id))];
  cursor.value = page.next_cursor;
}

// Load again for another item, and when a change to this one has reached the server.
watch(
  () => [props.item.id, props.item.updated_at] as const,
  ([itemId], old) => {
    if (!old || old[0] !== itemId) {
      state.value = 'loading';
      events.value = [];
    }
    void load();
  },
  { immediate: true },
);

const entries = computed(() =>
  events.value.flatMap((event) =>
    activityLines(event, names.value).map((line, index) => ({
      key: `${event.id}-${index}`,
      text: t(`activity.line.${line.key}`, { actor: who(event), ...line.params }),
      at: event.occurred_at,
      imported: Boolean(event.imported),
    })),
  ),
);
</script>

<template>
  <section class="activity" :aria-labelledby="`${id}-heading`">
    <h2 :id="`${id}-heading`">{{ t('activity.heading') }}</h2>
    <p v-if="state === 'failed'" class="note">{{ t('activity.unavailable') }}</p>
    <p v-else-if="state === 'ready' && entries.length === 0" class="note">
      {{ t('activity.empty') }}
    </p>
    <ol v-else-if="entries.length > 0" class="entries">
      <li v-for="entry in entries" :key="entry.key" class="entry">
        <span class="text">{{ entry.text }}</span>
        <span class="meta">
          <time :datetime="entry.at">{{ formatTime(entry.at) }}</time>
          <span v-if="entry.imported" class="imported">{{ t('activity.imported') }}</span>
        </span>
      </li>
    </ol>
    <MbButton
      v-if="state === 'ready' && cursor"
      variant="secondary"
      :busy="loadingMore"
      class="more"
      @click="loadMore"
    >
      {{ t('activity.older') }}
    </MbButton>
  </section>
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

.entries {
  margin: 0;
  padding: 0;
  list-style: none;
}

.entry {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--mb-space-3);
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.text {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.meta {
  display: inline-flex;
  gap: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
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
