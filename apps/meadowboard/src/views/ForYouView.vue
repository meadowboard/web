<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { announce, MbButton, MbIcon } from '@meadowboard/ui';
import { RouterLink, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { routeOfView, useRecent, type RecentTarget } from '../recent.ts';
import EmptyState from './EmptyState.vue';
import LoadingRows from './LoadingRows.vue';
import { useInbox } from './inbox.ts';
import {
  compareRank,
  useEngine,
  useFirstSync,
  useRecords,
  type Actor,
  type Item,
  type Project,
  type Proposal,
  type Status,
} from '../workspace/index.ts';
import FirstRun from '../setup/FirstRun.vue';
import ActorAvatar from './ActorAvatar.vue';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';
import { formatDay } from './releases.ts';
import { saveFile, toIcs } from '../transfer/ics.ts';

/**
 * The home page: what concerns the signed-in person across every project. Their open work,
 * in progress first, then up next, and what changed lately in the projects they work in.
 * Everything comes from synced local data, so it works offline. "Download due dates for a
 * calendar app" saves every open item assigned to the person that has a due day, in every
 * project, as an iCalendar file of all-day events.
 */
const i18n = useI18n();
const { t } = i18n;
usePageTitle(() => t('home.heading'));

const me = useEngine().actorId;
const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');
const firstSync = useFirstSync();
const account = useAccount();
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');

const projectById = computed(() => new Map(projects.value.map((p) => [p.id, p])));
const statusById = computed(() => new Map(statuses.value.map((s) => [s.id, s])));
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));
const meActor = computed(() => (me ? actorById.value.get(me) : undefined));

/** Items that are not archived, in projects that are not archived. */
const live = computed(() =>
  items.value.filter((item) => {
    const project = projectById.value.get(item.project_id);
    return project && !project.archived_at && !item.archived_at;
  }),
);
const categoryOf = (item: Item) => statusById.value.get(item.status_id)?.category;

/** Most urgent first ("no priority" last), then the project's manual order. */
const byUrgency = (a: Item, b: Item) => (a.priority || 5) - (b.priority || 5) || compareRank(a, b);

const mine = computed(() => (me ? live.value.filter((item) => item.assignee_actor_id === me) : []));
const SECTIONS = ['review', 'in_progress', 'todo', 'backlog'] as const;
const sections = computed(() =>
  SECTIONS.map((category) => ({
    category,
    items: mine.value.filter((item) => categoryOf(item) === category).toSorted(byUrgency),
  })).filter((section) => section.items.length > 0),
);
const openCount = computed(() => sections.value.reduce((sum, s) => sum + s.items.length, 0));

/** This device's calendar day `offset` days from now, as YYYY-MM-DD. */
function localDay(offset = 0): string {
  const date = new Date(now.value);
  date.setDate(date.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The person's open items that are overdue or due within a week, soonest first. */
const DUE_DAYS = 7;
const DUE_LIMIT = 8;
const dueSoon = computed(() => {
  const until = localDay(DUE_DAYS);
  const open = new Set<string | undefined>(SECTIONS);
  return mine.value
    .filter((item) => item.due_on && item.due_on <= until && open.has(categoryOf(item)))
    .toSorted((a, b) => (a.due_on! < b.due_on! ? -1 : a.due_on! > b.due_on! ? 1 : byUrgency(a, b)));
});
const overdue = (item: Item) => item.due_on! < localDay();
const dueKey = (item: Item) =>
  `items.row.${overdue(item) ? 'overdue' : 'due'}${item.recurrence ? 'Repeats' : ''}`;

/** The person's open items with a due day, in any month. */
const dated = computed(() => sections.value.flatMap((s) => s.items).filter((item) => item.due_on));
const router = useRouter();
function downloadDue() {
  if (dated.value.length === 0) return;
  const events = dated.value
    .toSorted((a, b) => (a.due_on! < b.due_on! ? -1 : a.due_on! > b.due_on! ? 1 : byUrgency(a, b)))
    .map((item) => ({
      uid: `${item.id}@meadowboard`,
      start: item.start_on && item.start_on <= item.due_on! ? item.start_on : item.due_on!,
      end: item.due_on!,
      summary: [reference(item), item.title].filter(Boolean).join(' '),
      url: new URL(router.resolve(itemLink(item)).href, window.location.origin).href,
    }));
  saveFile(t('home.download.file'), toIcs(events, new Date()), 'text/calendar;charset=utf-8');
  announce(t('home.download.done', { count: events.length }));
}

/** Projects the person has work in: their recent changes are worth a look. */
const myProjects = computed(() => new Set(mine.value.map((item) => item.project_id)));
const RECENT_DAYS = 7;
const RECENT_LIMIT = 8;
const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 60_000);
onBeforeUnmount(() => clearInterval(tick));
const recent = computed(() => {
  const since = now.value - RECENT_DAYS * 86_400_000;
  return live.value
    .filter(
      (item) =>
        (myProjects.value.size === 0 || myProjects.value.has(item.project_id)) &&
        item.updated_at &&
        Date.parse(item.updated_at) >= since,
    )
    .toSorted((a, b) => Date.parse(b.updated_at!) - Date.parse(a.updated_at!))
    .slice(0, RECENT_LIMIT);
});

const VIEW_ICONS = { list: 'layout-list', board: 'layout-board', backlog: 'inbox' } as const;

/** Changes agents proposed that wait for a decision: the most urgent thing on the page. */
const { proposals } = useInbox();
const REVIEW_LIMIT = 5;
const itemById = computed(() => new Map(items.value.map((item) => [item.id, item])));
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

/** What the person opened lately on this device, for a quick way back. */
const opened = useRecent(6);
const openedLink = (visit: RecentTarget) =>
  visit.kind === 'item'
    ? itemLink(visit.item)
    : {
        name: routeOfView(visit.kind),
        params: { projectKey: visit.project.key },
      };

const reference = (item: Item) => {
  const key = projectById.value.get(item.project_id)?.key;
  return item.number != null && key ? `${key}-${item.number}` : '';
};
const itemLink = (item: Item) => ({
  name: 'item',
  params: { projectKey: projectById.value.get(item.project_id)?.key ?? '', itemId: item.id },
});

/** "5 minutes ago", "yesterday", in the interface language. */
function ago(iso: string): string {
  const seconds = Math.round((Date.parse(iso) - now.value) / 1000);
  const format = new Intl.RelativeTimeFormat(formattingLocale(i18n.locale.value), {
    numeric: 'auto',
  });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, 'minute');
}
</script>

<template>
  <div class="for-you">
    <h1 tabindex="-1">{{ t('home.heading') }}</h1>
    <p class="summary">
      {{ meActor ? t('home.summary', { count: openCount }) : t('home.signedOut') }}
    </p>

    <LoadingRows v-if="account && firstSync" :label="t('workspace.firstSync')" />
    <FirstRun v-else-if="account && projects.length === 0" />

    <section v-if="proposals.length > 0" class="block" aria-labelledby="home-review">
      <h2 id="home-review">{{ t('home.review') }}</h2>
      <ul class="rows">
        <li v-for="proposal in proposals.slice(0, REVIEW_LIMIT)" :key="proposal.id" class="row">
          <MbIcon name="review" class="review-icon" />
          <RouterLink class="title" :to="{ name: 'inbox' }">{{ changeText(proposal) }}</RouterLink>
          <span class="where">{{
            proposal.on_behalf_of_actor_id
              ? t('inbox.review.byOnBehalf', {
                  proposer: actorName(proposal.proposer_actor_id),
                  principal: actorName(proposal.on_behalf_of_actor_id),
                })
              : t('inbox.review.by', { proposer: actorName(proposal.proposer_actor_id) })
          }}</span>
          <time class="when" :datetime="proposal.created_at">{{ ago(proposal.created_at) }}</time>
        </li>
      </ul>
      <p v-if="proposals.length > REVIEW_LIMIT" class="more">
        <RouterLink :to="{ name: 'inbox' }">{{
          t('home.reviewMore', { count: proposals.length - REVIEW_LIMIT })
        }}</RouterLink>
      </p>
    </section>

    <section v-if="dueSoon.length > 0" class="block" aria-labelledby="home-due">
      <h2 id="home-due">{{ t('home.due') }}</h2>
      <ul class="rows">
        <li v-for="item in dueSoon.slice(0, DUE_LIMIT)" :key="item.id" class="row">
          <StatusGlyph
            v-if="statusById.get(item.status_id)"
            :category="statusById.get(item.status_id)!.category"
          />
          <span v-if="statusById.get(item.status_id)" class="mb-visually-hidden">{{
            statusName(i18n, statusById.get(item.status_id)!)
          }}</span>
          <span class="reference" translate="no">{{ reference(item) }}</span>
          <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
          <span class="where">{{ projectById.get(item.project_id)?.name }}</span>
          <span class="due" :class="{ overdue: overdue(item) }">
            <MbIcon v-if="overdue(item)" name="alert" />
            <MbIcon v-if="item.recurrence" name="repeat" />
            <span class="mb-visually-hidden">{{
              t(dueKey(item), { date: formatDay(i18n, item.due_on!) })
            }}</span>
            <time :datetime="item.due_on!" aria-hidden="true">{{
              formatDay(i18n, item.due_on!)
            }}</time>
          </span>
        </li>
      </ul>
      <p v-if="dueSoon.length > DUE_LIMIT" class="more">
        {{ t('home.dueMore', { count: dueSoon.length - DUE_LIMIT }) }}
      </p>
    </section>

    <section v-if="opened.length > 0" class="block" aria-labelledby="home-opened">
      <h2 id="home-opened">{{ t('home.opened') }}</h2>
      <ul class="rows">
        <li v-for="visit in opened" :key="visit.key" class="row">
          <template v-if="visit.kind === 'item'">
            <StatusGlyph
              v-if="statusById.get(visit.item.status_id)"
              :category="statusById.get(visit.item.status_id)!.category"
            />
            <span v-if="statusById.get(visit.item.status_id)" class="mb-visually-hidden">{{
              statusName(i18n, statusById.get(visit.item.status_id)!)
            }}</span>
            <span class="reference" translate="no">{{ reference(visit.item) }}</span>
            <RouterLink class="title" :to="openedLink(visit)">{{ visit.item.title }}</RouterLink>
            <span class="where">{{ visit.project.name }}</span>
          </template>
          <template v-else>
            <MbIcon :name="VIEW_ICONS[visit.kind]" />
            <span class="reference" translate="no">{{ visit.project.key }}</span>
            <RouterLink class="title" :to="openedLink(visit)">{{
              t('home.openedView', {
                project: visit.project.name,
                view: t(`home.openedKind.${visit.kind}`),
              })
            }}</RouterLink>
          </template>
          <time class="when" :datetime="new Date(visit.at).toISOString()">{{
            ago(new Date(visit.at).toISOString())
          }}</time>
        </li>
      </ul>
    </section>

    <section class="block" aria-labelledby="home-mine">
      <h2 id="home-mine">{{ t('home.mine') }}</h2>
      <EmptyState
        v-if="sections.length === 0"
        blades="all"
        :level="3"
        :heading="t('home.mineEmpty')"
        >{{ t('home.mineEmptyHint') }}</EmptyState
      >
      <template v-for="section in sections" :key="section.category">
        <h3 class="group">
          <StatusGlyph :category="section.category" />
          {{ t(`home.category.${section.category}`) }}
          <span class="count">{{ section.items.length }}</span>
        </h3>
        <ul class="rows">
          <li v-for="item in section.items" :key="item.id" class="row">
            <PriorityMark :priority="item.priority ?? 0" />
            <span class="mb-visually-hidden">{{
              t('items.priority', { priority: String(item.priority ?? 0) })
            }}</span>
            <span class="reference" translate="no">{{ reference(item) }}</span>
            <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
            <span class="where">{{ projectById.get(item.project_id)?.name }}</span>
          </li>
        </ul>
      </template>
      <p v-if="dated.length > 0" class="more">
        <MbButton variant="quiet" size="sm" class="download" @click="downloadDue">{{
          t('home.download.label')
        }}</MbButton>
      </p>
    </section>

    <section v-if="recent.length > 0" class="block" aria-labelledby="home-recent">
      <h2 id="home-recent">{{ t('home.recent') }}</h2>
      <ul class="rows">
        <li v-for="item in recent" :key="item.id" class="row">
          <StatusGlyph
            v-if="statusById.get(item.status_id)"
            :category="statusById.get(item.status_id)!.category"
          />
          <span v-if="statusById.get(item.status_id)" class="mb-visually-hidden">{{
            statusName(i18n, statusById.get(item.status_id)!)
          }}</span>
          <span class="reference" translate="no">{{ reference(item) }}</span>
          <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
          <span v-if="item.assignee_actor_id && actorById.get(item.assignee_actor_id)" class="who">
            <ActorAvatar :actor="actorById.get(item.assignee_actor_id)!" size="sm" />
            <span class="mb-visually-hidden">{{
              t('home.recentAssignee', {
                name: actorById.get(item.assignee_actor_id)!.display_name,
              })
            }}</span>
          </span>
          <time class="when" :datetime="item.updated_at">{{ ago(item.updated_at!) }}</time>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.for-you {
  max-inline-size: 56rem;
}

h1 {
  margin-block: 0 var(--mb-space-1);
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-display);
  line-height: var(--mb-line-height-display);
}

.summary {
  margin-block: 0 var(--mb-space-8);
  color: var(--mb-color-text-muted);
}

.block + .block {
  margin-block-start: var(--mb-space-10);
}

h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
  font-weight: 600;
}

.group {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  margin: var(--mb-space-3) 0 0;
  border-block-end: 1px solid var(--mb-color-hairline);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.count {
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 400;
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
}

.when {
  flex: none;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  white-space: nowrap;
}

.due {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.due.overdue {
  color: var(--mb-color-danger);
  font-weight: 600;
}

.review-icon {
  flex: none;
  color: var(--mb-color-text-muted);
}

.more {
  margin-block: var(--mb-space-2) 0;
  font-size: var(--mb-font-size-sm);
}

@container (max-width: 30rem) {
  .where {
    display: none;
  }
}

@media (max-width: 30rem) {
  .where {
    display: none;
  }
}
</style>
