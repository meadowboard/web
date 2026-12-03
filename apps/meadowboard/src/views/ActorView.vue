<script setup lang="ts">
import { computed, useId } from 'vue';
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
import { useActorGroups } from './actors.ts';
import NotFoundView from './NotFoundView.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ actorId: string }>();
const i18n = useI18n();
const { t } = i18n;
const id = useId();

const { byId } = useActorGroups();
const actor = computed(() => byId.value.get(props.actorId));
usePageTitle(() => actor.value?.display_name ?? t('notFound.heading'));

const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');
const statuses = useRecords<Status>('status');

interface Row {
  item: Item;
  reference?: string;
  status?: Status;
}

/** The actor's items by project (sorted by name), open ones and finished ones apart. */
const work = computed(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  const statusById = new Map(statuses.value.map((s) => [s.id, s]));
  const byProject = new Map<string, { open: Row[]; finished: Row[] }>();
  for (const item of items.value) {
    if (item.assignee_actor_id !== props.actorId) continue;
    const status = statusById.get(item.status_id);
    const entry = byProject.get(item.project_id) ?? { open: [], finished: [] };
    const finished = status?.category === 'done' || status?.category === 'cancelled';
    (finished ? entry.finished : entry.open).push({ item, status });
    byProject.set(item.project_id, entry);
  }
  return projects.value
    .filter((project) => byProject.has(project.id))
    .toSorted((a, b) => collator.compare(a.name, b.name))
    .map((project) => {
      const entry = byProject.get(project.id)!;
      const withRef = (row: Row): Row => ({
        ...row,
        reference: row.item.number != null ? `${project.key}-${row.item.number}` : undefined,
      });
      const byRank = (a: Row, b: Row) => compareRank(a.item, b.item);
      return {
        project,
        open: entry.open.toSorted(byRank).map(withRef),
        finished: entry.finished.toSorted(byRank).map(withRef),
      };
    });
});

const openCount = computed(() => work.value.reduce((sum, group) => sum + group.open.length, 0));
const finishedCount = computed(() =>
  work.value.reduce((sum, group) => sum + group.finished.length, 0),
);
</script>

<template>
  <template v-if="actor">
    <nav :aria-label="t('nav.breadcrumb')" class="breadcrumb">
      <ol>
        <li>
          <RouterLink :to="{ name: 'team' }">{{ t('team.heading') }}</RouterLink>
        </li>
        <li aria-current="page">{{ actor.display_name }}</li>
      </ol>
    </nav>
    <h1 tabindex="-1">{{ actor.display_name }}</h1>
    <p class="summary">
      <span class="kind">{{ t(`team.kind.${actor.kind}`) }}</span>
      {{ ' ' }}
      <span>{{ t('team.work', { open: openCount, done: finishedCount }) }}</span>
    </p>
    <p v-if="openCount === 0" class="empty">{{ t('team.nothingOpen') }}</p>
    <template v-for="group in work" :key="group.project.id">
      <section v-if="group.open.length > 0" :aria-labelledby="`${id}-${group.project.id}`">
        <h2 :id="`${id}-${group.project.id}`">{{ group.project.name }}</h2>
        <ul class="items">
          <li v-for="row in group.open" :key="row.item.id">
            <RouterLink
              :to="{
                name: 'item',
                params: { projectKey: group.project.key, itemId: row.item.id },
              }"
            >
              <span v-if="row.reference" class="reference" translate="no">{{ row.reference }}</span
              >{{ ' ' }}<span>{{ row.item.title }}</span>
            </RouterLink>
            {{ ' ' }}
            <span class="status">{{ statusName(i18n, row.status) }}</span>
          </li>
        </ul>
      </section>
    </template>
    <details v-if="finishedCount > 0" class="finished">
      <summary>{{ t('team.finished', { count: finishedCount }) }}</summary>
      <ul class="items">
        <template v-for="group in work" :key="group.project.id">
          <li v-for="row in group.finished" :key="row.item.id">
            <RouterLink
              :to="{
                name: 'item',
                params: { projectKey: group.project.key, itemId: row.item.id },
              }"
            >
              <span v-if="row.reference" class="reference" translate="no">{{ row.reference }}</span
              >{{ ' ' }}<span>{{ row.item.title }}</span>
            </RouterLink>
            {{ ' ' }}
            <span class="status">{{
              t('team.finishedContext', {
                project: group.project.name,
                status: statusName(i18n, row.status),
              })
            }}</span>
          </li>
        </template>
      </ul>
    </details>
  </template>
  <NotFoundView v-else />
</template>

<style scoped>
.breadcrumb ol {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: 0 0 var(--mb-space-2);
  padding: 0;
  list-style: none;
}

.breadcrumb li + li::before {
  content: '/';
  margin-inline-end: var(--mb-space-2);
  color: var(--mb-color-text-muted);
}

.breadcrumb a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  color: var(--mb-color-link);
}

.breadcrumb li[aria-current='page'] {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
}

.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block: calc(-1 * var(--mb-space-2)) var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.kind {
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: 999px;
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
}

.empty {
  color: var(--mb-color-text-muted);
}

section + section {
  margin-block-start: var(--mb-space-4);
}

h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-lg);
}

.items {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.items li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--mb-space-2);
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-border);
}

.items a {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-target-size);
  color: var(--mb-color-link);
  overflow-wrap: anywhere;
}

.reference {
  font-family: ui-monospace, monospace;
}

.status {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.finished {
  margin-block-start: var(--mb-space-6);
}

.finished summary {
  display: flex;
  align-items: center;
  min-block-size: var(--mb-target-size);
  font-weight: 600;
  cursor: pointer;
}
</style>
