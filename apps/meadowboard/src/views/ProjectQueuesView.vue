<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import {
  activeClaim,
  compareRank,
  useRecords,
  type Actor,
  type Item,
  type Project,
  type Proposal,
  type Status,
} from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import EmptyState from './EmptyState.vue';
import { useInbox } from './inbox.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import StatusGlyph from './StatusGlyph.vue';
import { formatStatusAge, statusAge } from './status-age.ts';
import { statusName } from './status-name.ts';

/**
 * A project's queues: the work that waits for people, so agents can go on. Finished work to
 * review comes first, since a full review status holds back new work; then changes agents
 * proposed, ideas still being shaped into work an agent can take, and what agents hold now.
 * It is the home of a Relay project, and any project can open it.
 */
const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;

const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');
const { proposals } = useInbox();

const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
usePageTitle(() =>
  project.value ? t('queues.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const projectStatuses = computed(() =>
  statuses.value
    .filter((s) => s.project_id === project.value?.id)
    .toSorted((a, b) => a.position - b.position),
);
const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));
const live = computed(() =>
  items.value
    .filter((item) => item.project_id === project.value?.id && !item.archived_at)
    .toSorted(compareRank),
);
const itemById = computed(() => new Map(live.value.map((item) => [item.id, item])));
const categoryOf = (item: Item) => statusById.value.get(item.status_id)?.category;
const inCategory = (category: Status['category']) =>
  live.value.filter((item) => categoryOf(item) === category);

// Claims lapse with time, so the clock is checked each minute.
const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 60_000);
onBeforeUnmount(() => clearInterval(tick));

/** Finished work to review, the longest waiting first. */
const review = computed(() =>
  inCategory('review').toSorted((a, b) => waitingSince(a) - waitingSince(b) || compareRank(a, b)),
);
const waitingSince = (item: Item) =>
  Date.parse(item.status_changed_at ?? item.created_at ?? '') || Number.POSITIVE_INFINITY;
/** For how long an item has waited in review, as the locale writes it. */
function waited(item: Item): string | undefined {
  const age = statusAge(item, now.value);
  return age && t('queues.waiting', { age: formatStatusAge(i18n, age, 'long') });
}
/** Each review status with a limit, how full it is: a full one stops agents getting new work. */
const reviewLimits = computed(() =>
  projectStatuses.value
    .filter((s) => s.category === 'review' && s.wip_limit != null)
    .map((status) => ({
      status,
      limit: status.wip_limit!,
      count: review.value.filter((item) => item.status_id === status.id).length,
    })),
);

/** Changes proposed to this project's items, or to the project itself, oldest first. */
const answers = computed(() =>
  proposals.value.filter((proposal) =>
    proposal.item_id
      ? itemById.value.has(proposal.item_id)
      : proposal.mutation.args.project_id === project.value?.id,
  ),
);
const actorName = (actorId: string | null | undefined) =>
  (actorId && actorById.value.get(actorId)?.display_name) || t('inbox.someone');
function changeText(proposal: Proposal): string {
  const title = proposal.mutation.args.title;
  return t('inbox.review.change', {
    name: proposal.mutation.name,
    item: (proposal.item_id && itemById.value.get(proposal.item_id)?.title) || t('inbox.anItem'),
    title: typeof title === 'string' ? title : '',
  });
}

/** A proposed change to an item is decided on the item's page; others in the inbox. */
const answerLink = (proposal: Proposal) => {
  const item = proposal.item_id ? itemById.value.get(proposal.item_id) : undefined;
  return item ? itemLink(item) : { name: 'inbox' };
};

const shaping = computed(() => inCategory('backlog'));
const ready = computed(() => inCategory('todo').filter((item) => !activeClaim(item, now.value)));
const working = computed(() =>
  live.value.flatMap((item) => {
    const holder = activeClaim(item, now.value);
    return holder ? [{ item, holder }] : [];
  }),
);

const nothingWaits = computed(
  () => review.value.length === 0 && answers.value.length === 0 && shaping.value.length === 0,
);

const reference = (item: Item) =>
  item.number != null && project.value ? `${project.value.key}-${item.number}` : '';
const itemLink = (item: Item) => ({
  name: 'item',
  params: { projectKey: props.projectKey, itemId: item.id },
});
const metCount = (item: Item) => (item.criteria ?? []).filter((c) => c.met).length;
</script>

<template>
  <div v-if="project" class="queues">
    <ProjectHeader :project="project" />
    <p class="summary">{{ t('queues.ready', { count: ready.length }) }}</p>

    <EmptyState v-if="nothingWaits" blades="all" :level="2" :heading="t('queues.emptyHeading')">{{
      t('queues.emptyBody')
    }}</EmptyState>

    <section v-if="review.length > 0" class="block" aria-labelledby="queues-review">
      <h2 id="queues-review">
        {{ t('queues.review') }} <span class="count">{{ review.length }}</span>
      </h2>
      <p class="help">{{ t('queues.reviewHelp') }}</p>
      <p
        v-for="entry in reviewLimits"
        :key="entry.status.id"
        :class="['limit', { full: entry.count >= entry.limit }]"
      >
        <MbIcon v-if="entry.count >= entry.limit" name="alert" />
        {{
          t(entry.count >= entry.limit ? 'queues.reviewFull' : 'queues.reviewRoom', {
            status: statusName(i18n, entry.status),
            count: entry.count,
            limit: entry.limit,
          })
        }}
      </p>
      <ul class="rows">
        <li v-for="item in review" :key="item.id" class="row">
          <StatusGlyph category="review" />
          <span class="mb-visually-hidden">{{
            statusName(i18n, statusById.get(item.status_id)!)
          }}</span>
          <span class="reference" translate="no">{{ reference(item) }}</span>
          <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
          <span v-if="waited(item)" class="where">{{ waited(item) }}</span>
          <span v-if="item.assignee_actor_id && actorById.get(item.assignee_actor_id)" class="who">
            <ActorAvatar :actor="actorById.get(item.assignee_actor_id)!" size="sm" />
            <span class="mb-visually-hidden">{{
              t('home.recentAssignee', {
                name: actorById.get(item.assignee_actor_id)!.display_name,
              })
            }}</span>
          </span>
        </li>
      </ul>
    </section>

    <section v-if="answers.length > 0" class="block" aria-labelledby="queues-answers">
      <h2 id="queues-answers">
        {{ t('queues.answers') }} <span class="count">{{ answers.length }}</span>
      </h2>
      <p class="help">{{ t('queues.answersHelp') }}</p>
      <ul class="rows">
        <li v-for="proposal in answers" :key="proposal.id" class="row">
          <MbIcon name="review" class="icon" />
          <RouterLink class="title" :to="answerLink(proposal)">{{
            changeText(proposal)
          }}</RouterLink>
          <span class="where">{{
            t('inbox.review.by', { proposer: actorName(proposal.proposer_actor_id) })
          }}</span>
        </li>
      </ul>
    </section>

    <section v-if="shaping.length > 0" class="block" aria-labelledby="queues-shaping">
      <h2 id="queues-shaping">
        {{ t('queues.shaping') }} <span class="count">{{ shaping.length }}</span>
      </h2>
      <p class="help">{{ t('queues.shapingHelp') }}</p>
      <ul class="rows">
        <li v-for="item in shaping" :key="item.id" class="row">
          <StatusGlyph category="backlog" />
          <span class="mb-visually-hidden">{{
            statusName(i18n, statusById.get(item.status_id)!)
          }}</span>
          <span class="reference" translate="no">{{ reference(item) }}</span>
          <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
          <span :class="['where', { missing: !item.criteria?.length }]">{{
            t('queues.criteria', { met: metCount(item), total: item.criteria?.length ?? 0 })
          }}</span>
        </li>
      </ul>
    </section>

    <section v-if="working.length > 0" class="block" aria-labelledby="queues-working">
      <h2 id="queues-working">
        {{ t('queues.working') }} <span class="count">{{ working.length }}</span>
      </h2>
      <ul class="rows">
        <li v-for="{ item, holder } in working" :key="item.id" class="row">
          <StatusGlyph
            v-if="statusById.get(item.status_id)"
            :category="statusById.get(item.status_id)!.category"
          />
          <span v-if="statusById.get(item.status_id)" class="mb-visually-hidden">{{
            statusName(i18n, statusById.get(item.status_id)!)
          }}</span>
          <span class="reference" translate="no">{{ reference(item) }}</span>
          <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
          <span class="where">
            <ActorAvatar v-if="actorById.get(holder)" :actor="actorById.get(holder)!" size="sm" />
            {{ t('queues.claimedBy', { name: actorName(holder) }) }}
          </span>
        </li>
      </ul>
    </section>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
.queues {
  max-inline-size: 56rem;
}

.summary {
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

.block + .block {
  margin-block-start: var(--mb-space-8);
}

h2 {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin-block: 0 var(--mb-space-1);
  font-size: var(--mb-font-size-md);
  font-weight: 600;
}

.count {
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 400;
}

.help {
  margin-block: 0 var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.limit {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block: 0 var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

/* A full review status is the one thing here that stops agents, so it is set apart in weight. */
.limit.full {
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  font-weight: 600;
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-row-height);
  padding-inline: var(--mb-space-1);
  border-radius: var(--mb-radius-sm);
  font-size: var(--mb-font-size-sm);
}

@media (hover: hover) {
  .row:hover {
    background-color: var(--mb-color-hover);
  }
}

.row:focus-within {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

.reference {
  flex: none;
  min-inline-size: 4.25rem;
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
}

.title {
  flex: 1 1 auto;
  min-inline-size: 0;
  overflow: hidden;
  color: var(--mb-color-text);
  font-weight: 500;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The whole row is the link's target. */
.title::after {
  position: absolute;
  inset: 0;
  content: '';
}

.title:focus-visible {
  outline: none;
}

.where,
.who {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.where.missing {
  color: var(--mb-color-text-subtle);
  font-style: italic;
}

.icon {
  flex: none;
  color: var(--mb-color-text-muted);
}

@media (max-width: 30rem) {
  .where {
    display: none;
  }
}

@media (forced-colors: active) {
  .limit.full {
    border: 2px solid CanvasText;
  }
}
</style>
