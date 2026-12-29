<script setup lang="ts">
import PageCrumbs from './PageCrumbs.vue';
import { computed, ref, useId, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { getAgent, type Agent } from '../connection/agents.ts';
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
import { isKnownKind, useActorGroups } from './actors.ts';
import { useInbox } from './inbox.ts';
import NotFoundView from './NotFoundView.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ actorId: string }>();
const i18n = useI18n();
const { t, list } = i18n;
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

/** For an agent: who it acts for, how much it may do alone, and what waits for review. */
const agent = ref<Agent>();
watch(
  () => [props.actorId, actor.value?.kind] as const,
  async ([actorId, kind]) => {
    agent.value = undefined;
    if (kind !== 'agent') return;
    const found = await getAgent(actorId);
    if (props.actorId === actorId) agent.value = found;
  },
  { immediate: true },
);
const ownerName = computed(() => {
  const ownerId = agent.value?.details.owner_actor_id;
  return (ownerId && byId.value.get(ownerId)?.display_name) || t('agents.ownerUnknown');
});
const scopesText = computed(() => {
  const scopes = agent.value?.details.granted_scopes ?? [];
  return scopes.length === 0
    ? t('agents.scopes.none')
    : list(scopes.map((scope) => t(`authorize.scope.${scope.replace(':', '.')}`)));
});
/** Whether the agent may work: active, paused (since when) or disabled. */
const stateText = computed(() => {
  if (!agent.value) return '';
  if (agent.value.status === 'disabled') return t('agents.status.disabled');
  const pausedAt = agent.value.paused_at;
  if (!pausedAt) return t('agents.status.active');
  const date = new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(pausedAt));
  return t('actor.agent.pausedSince', { date });
});
const { proposals } = useInbox();
const waiting = computed(
  () => proposals.value.filter((proposal) => proposal.proposer_actor_id === props.actorId).length,
);

const openCount = computed(() => work.value.reduce((sum, group) => sum + group.open.length, 0));
const finishedCount = computed(() =>
  work.value.reduce((sum, group) => sum + group.finished.length, 0),
);
</script>

<template>
  <template v-if="actor">
    <PageCrumbs
      class="crumbs"
      :links="[{ label: t('team.heading'), to: { name: 'team' } }]"
      :current="actor.display_name"
      :current-translate="false"
    />
    <h1 tabindex="-1">{{ actor.display_name }}</h1>
    <p class="summary">
      <template v-if="isKnownKind(actor.kind)">
        <span class="kind">{{ t(`team.kind.${actor.kind}`) }}</span>
        {{ ' ' }}
      </template>
      <span>{{ t('team.work', { open: openCount, done: finishedCount }) }}</span>
    </p>
    <section v-if="agent" class="agent" :aria-labelledby="`${id}-agent`">
      <h2 :id="`${id}-agent`">{{ t('actor.agent.heading') }}</h2>
      <p v-if="agent.details.description" translate="no">{{ agent.details.description }}</p>
      <dl>
        <div>
          <dt>{{ t('actor.agent.state') }}</dt>
          <dd data-agent-state>
            {{ stateText }}
            <span v-if="agent.status === 'active' && agent.paused_at" class="hint">{{
              t('agents.pausedHint')
            }}</span>
          </dd>
        </div>
        <div>
          <dt>{{ t('actor.agent.actsFor') }}</dt>
          <dd>{{ ownerName }}</dd>
        </div>
        <div>
          <dt>{{ t('agents.autonomy') }}</dt>
          <dd>
            {{ t(`agents.autonomy.${agent.details.autonomy_level}`) }}
            <span class="hint">{{
              t(`agents.autonomy.${agent.details.autonomy_level}.hint`)
            }}</span>
          </dd>
        </div>
        <div>
          <dt>{{ t('agents.scopes') }}</dt>
          <dd>{{ scopesText }}</dd>
        </div>
      </dl>
      <p class="links">
        <RouterLink
          v-if="waiting > 0"
          class="waiting"
          :to="{ name: 'inbox', query: { agent: props.actorId } }"
          >{{ t('agents.waiting', { count: waiting }) }}</RouterLink
        >
        <RouterLink :to="{ name: 'agents' }">{{ t('actor.agent.manage') }}</RouterLink>
      </p>
    </section>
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
.crumbs {
  margin-block-end: var(--mb-space-2);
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

.agent {
  max-inline-size: 44rem;
  margin-block-end: var(--mb-space-6);
}

.agent p {
  margin-block: 0 var(--mb-space-2);
}

.agent dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin-block: 0 var(--mb-space-3);
}

.agent dl div {
  display: contents;
}

.agent dt {
  color: var(--mb-color-text-muted);
}

.agent dd {
  margin: 0;
}

.agent .hint {
  display: block;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-3);
}

.links a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
  color: var(--mb-color-link);
}

/* Proposals waiting for review: the highlight pill, as on the Agents page. */
.links .waiting {
  min-block-size: 1.5rem;
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-highlight);
  box-shadow: inset 0 0 0 1px var(--mb-color-highlight-edge);
  color: var(--mb-color-on-highlight);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
  text-decoration: none;
}

@media (hover: hover) {
  .links .waiting:hover {
    background-color: var(--mb-color-highlight-hover);
  }
}

@media (forced-colors: active) {
  .links .waiting {
    border: 1px solid LinkText;
  }
}

@media (width < 40rem) {
  .agent dl {
    grid-template-columns: 1fr;
    gap: 0;
  }

  .agent dd {
    margin-block-end: var(--mb-space-2);
  }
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
  min-block-size: var(--mb-control-md);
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
  min-block-size: var(--mb-control-md);
  font-weight: 600;
  cursor: pointer;
}
</style>
