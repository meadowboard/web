<script setup lang="ts">
import { MbIconButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { ago } from '../changes/when.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import {
  useFirstSync,
  useRecords,
  type Actor,
  type Cycle,
  type Item,
  type Project,
  type Team,
} from '../workspace/index.ts';
import { useAccount } from '../connection/account.ts';
import { readProjectHealth, type ProjectHealth } from '../connection/project-health.ts';
import FirstRun from '../setup/FirstRun.vue';
import ActorAvatar from './ActorAvatar.vue';
import { useFavorites } from './favorites.ts';
import NewProjectButton from './NewProjectButton.vue';
import { useProgress } from './progress.ts';
import EmptyState from './EmptyState.vue';
import IntroPanel from './IntroPanel.vue';
import LoadingRows from './LoadingRows.vue';

const { t, n, locale } = useI18n();
const id = useId();
usePageTitle(() => t('projects.heading'));

const account = useAccount();
const firstSync = useFirstSync();
const all = useRecords<Project>('project');
const teams = useRecords<Team>('team');
const collator = computed(() => new Intl.Collator(formattingLocale(locale.value)));
const sorted = computed(() => all.value.toSorted((a, b) => collator.value.compare(a.name, b.name)));
const projects = computed(() => sorted.value.filter((project) => !project.archived_at));
const archived = computed(() => sorted.value.filter((project) => project.archived_at));

/**
 * The projects in one group per team (teams by name, then those in no team). Without any
 * team there is one group and no group headings.
 */
const groups = computed(() => {
  const byTeam = new Map(teams.value.map((team) => [team.id, team]));
  const result = new Map<
    string,
    { id: string; name: string; icon?: string | null; projects: Project[] }
  >();
  for (const project of projects.value) {
    const team = project.team_id ? byTeam.get(project.team_id) : undefined;
    const key = team?.id ?? '';
    if (!result.has(key))
      result.set(key, {
        id: key,
        name: team?.name ?? t('projects.noTeam'),
        icon: team?.icon,
        projects: [],
      });
    result.get(key)!.projects.push(project);
  }
  return [...result.values()].toSorted((a, b) =>
    a.id === '' ? 1 : b.id === '' ? -1 : collator.value.compare(a.name, b.name),
  );
});
const grouped = computed(() => groups.value.some((group) => group.id !== ''));

/** Open (not done or cancelled) and done items per project, and per cycle. */
const progress = useProgress((item) => item.project_id);
const cycleProgress = useProgress((item) => item.cycle_id);

/** Today's local calendar date, as YYYY-MM-DD, the form cycles' dates take. */
function today(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The cycle each project is in today: the one whose dates include today (the one ending first,
 * should two overlap). A project without one shows its progress as a whole instead.
 */
const cycles = useRecords<Cycle>('cycle');
const currentCycle = computed(() => {
  const now = today();
  const current = new Map<string, Cycle>();
  for (const cycle of cycles.value) {
    if (cycle.starts_on > now || cycle.ends_on < now) continue;
    const before = current.get(cycle.project_id);
    if (!before || cycle.ends_on < before.ends_on) current.set(cycle.project_id, cycle);
  }
  return current;
});

function progressText(project: Project): string {
  const cycle = currentCycle.value.get(project.id);
  if (cycle) {
    const counts = cycleProgress.value.get(cycle.id) ?? { open: 0, done: 0 };
    return t('projects.cycleProgress', {
      cycle: cycle.name,
      done: counts.done,
      total: counts.open + counts.done,
    });
  }
  const counts = progress.value.get(project.id);
  return counts && counts.open + counts.done > 0
    ? t('projects.progress', { ...counts })
    : t('projects.progressEmpty');
}
/** The share of the current cycle's items, or else the project's, that are done, for the bar. */
function doneShare(project: Project): number {
  const cycle = currentCycle.value.get(project.id);
  const counts = cycle ? cycleProgress.value.get(cycle.id) : progress.value.get(project.id);
  const total = counts ? counts.open + counts.done : 0;
  return total > 0 ? counts!.done / total : 0;
}

/** Each project's lead, when it has one this device knows. */
const actors = useRecords<Actor>('actor');
const actorById = computed(() => new Map(actors.value.map((actor) => [actor.id, actor])));
function leadOf(project: Project): Actor | undefined {
  const leadId = (project as Project & { lead_actor_id?: string | null }).lead_actor_id;
  return leadId ? actorById.value.get(leadId) : undefined;
}

/**
 * Each project's health from its newest update. Updates are read from the server, so this
 * needs a signed-in account; projects stay without a health offline or before any update.
 */
const health = ref(new Map<string, ProjectHealth>());
onMounted(async () => {
  if (!account) return;
  const answer = await readProjectHealth();
  if (answer) health.value = answer;
});

/** What describes a project's link: its health, its progress, its lead and when it last changed. */
function describedBy(project: Project): string {
  return [
    health.value.has(project.id) ? `${id}-${project.id}-health` : '',
    `${id}-${project.id}`,
    leadOf(project) ? `${id}-${project.id}-lead` : '',
    lastActivity.value.has(project.id) ? `${id}-${project.id}-activity` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** When anything in each project last changed: the latest change to any of its items. */
const items = useRecords<Item>('item');
const lastActivity = computed(() => {
  const latest = new Map<string, string>();
  for (const item of items.value) {
    const when = item.updated_at ?? item.created_at;
    if (!when) continue;
    const before = latest.get(item.project_id);
    if (!before || Date.parse(when) > Date.parse(before)) latest.set(item.project_id, when);
  }
  return latest;
});

// Favourites are personal and synced; the star is the first control in each row.
const { isFavorite, setFavorite } = useFavorites();

// J/K (with single-key shortcuts on) and the arrow keys on a project's link move between the
// projects across groups; Home and End go to the first and last. Enter opens, as links do.
const list = ref<HTMLElement>();
const heading = ref<HTMLElement>();
const projectLinks = () => [...(list.value?.querySelectorAll<HTMLElement>('.project-link') ?? [])];
function onKeydown(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target as HTMLElement;
  const row = target.closest('.project-row');
  if (!row) return;
  const links = projectLinks();
  const current = links.indexOf(row.querySelector<HTMLElement>('.project-link')!);
  const onLink = target.matches('.project-link');
  const letters = singleKeyShortcuts.value;
  let next: number | undefined;
  if ((letters && event.key === 'j') || (onLink && event.key === 'ArrowDown')) next = current + 1;
  else if ((letters && event.key === 'k') || (onLink && event.key === 'ArrowUp'))
    next = current - 1;
  else if (onLink && event.key === 'Home') next = 0;
  else if (onLink && event.key === 'End') next = links.length - 1;
  if (next === undefined) return;
  event.preventDefault();
  links[Math.max(0, Math.min(links.length - 1, next))]?.focus();
}

/**
 * J or K with nothing focused, or with focus on the page heading (where it lands when the page
 * opens), puts focus on the first project.
 */
function onDocumentKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if ((event.key !== 'j' && event.key !== 'k') || !singleKeyShortcuts.value) return;
  const active = document.activeElement;
  const idle =
    !active ||
    active === document.body ||
    active === document.documentElement ||
    active.matches('main h1[tabindex="-1"]');
  if (!idle) return;
  const first = projectLinks()[0];
  if (!first) return;
  event.preventDefault();
  first.focus();
}
onMounted(() => document.addEventListener('keydown', onDocumentKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onDocumentKeydown));
</script>

<template>
  <div class="title-row">
    <h1 ref="heading" tabindex="-1">{{ t('projects.heading') }}</h1>
    <NewProjectButton />
  </div>
  <IntroPanel @dismissed="heading?.focus()" />
  <LoadingRows v-if="account && firstSync" :label="t('workspace.firstSync')" />
  <FirstRun v-else-if="account && sorted.length === 0" />
  <EmptyState v-else-if="projects.length === 0" :heading="t('projects.emptyHeading')">{{
    t('projects.emptyBody')
  }}</EmptyState>
  <div v-else ref="list" class="projects" @keydown="onKeydown">
    <section
      v-for="group in groups"
      :key="group.id"
      class="group"
      :aria-labelledby="grouped ? `${id}-group-${group.id}` : undefined"
    >
      <h2 v-if="grouped" :id="`${id}-group-${group.id}`" class="group-head">
        <span v-if="group.icon" class="entity-icon" aria-hidden="true">{{ group.icon }}</span>
        {{ group.name }} <span class="count">{{ n(group.projects.length) }}</span>
      </h2>
      <ul class="project-list">
        <li v-for="project in group.projects" :key="project.id" class="project-row">
          <MbIconButton
            icon="star"
            size="sm"
            class="star"
            :label="t('projects.favorite', { name: project.name })"
            :pressed="isFavorite('project', project.id)"
            @update:pressed="(on: boolean) => setFavorite('project', project.id, on, project.name)"
          />
          <!-- The counts describe the link rather than name it, so the name stays short. -->
          <RouterLink
            class="project-link"
            :to="{ name: 'project', params: { projectKey: project.key } }"
            :aria-describedby="describedBy(project)"
          >
            <span v-if="project.icon" class="entity-icon" aria-hidden="true">{{
              project.icon
            }}</span>
            <span class="project-key" translate="no">{{ project.key }}</span>{{ ' ' }}
            <span class="project-name">{{ project.name }}</span>
          </RouterLink>
          <span class="project-progress-cell">
            <span
              v-if="health.has(project.id)"
              :id="`${id}-${project.id}-health`"
              :class="['health', `health--${health.get(project.id)}`]"
            >
              <span class="health-mark" aria-hidden="true"></span>
              {{ t(`projects.health.${health.get(project.id)}`) }}
            </span>
            <span class="bar" aria-hidden="true">
              <span class="fill" :style="{ inlineSize: `${doneShare(project) * 100}%` }"></span>
            </span>
            <span :id="`${id}-${project.id}`" class="project-progress">{{
              progressText(project)
            }}</span>
          </span>
          <span class="project-lead">
            <template v-if="leadOf(project)">
              <ActorAvatar :actor="leadOf(project)!" size="xs" />
              <span :id="`${id}-${project.id}-lead`" class="mb-visually-hidden">{{
                t('projects.lead', { name: leadOf(project)!.display_name })
              }}</span>
            </template>
          </span>
          <span
            v-if="lastActivity.has(project.id)"
            :id="`${id}-${project.id}-activity`"
            class="project-activity"
          >
            <time :datetime="lastActivity.get(project.id)">{{
              t('projects.updated', {
                when: ago(lastActivity.get(project.id)!, formattingLocale(locale)),
              })
            }}</time>
          </span>
        </li>
      </ul>
    </section>
  </div>
  <details v-if="archived.length > 0" class="archived">
    <summary>{{ t('projects.archived', { count: archived.length }) }}</summary>
    <ul class="project-list">
      <li v-for="project in archived" :key="project.id">
        <RouterLink
          class="project-link"
          :to="{ name: 'project', params: { projectKey: project.key } }"
        >
          <span class="project-key" translate="no">{{ project.key }}</span>{{ ' ' }}
          <span class="project-name">{{ project.name }}</span>
        </RouterLink>
      </li>
    </ul>
  </details>
</template>

<style scoped>
.archived {
  margin-block-start: var(--mb-space-6);
}

.archived summary {
  display: flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
  margin-block-end: var(--mb-space-2);
  font-weight: 600;
  cursor: pointer;
}

.archived summary::before {
  content: '▸';
  margin-inline-end: var(--mb-space-2);
}

.archived[open] summary::before {
  content: '▾';
}

.archived summary::-webkit-details-marker {
  display: none;
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-6);
}

.title-row h1 {
  margin: 0;
  margin-inline-end: auto;
}

.group + .group {
  margin-block-start: var(--mb-space-6);
}

.group-head {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin: 0;
  padding-block-end: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.group-head .count {
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 400;
}

/* A list, not cards: one row per project that scans in columns. */
.project-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.project-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, 16rem) 1.5rem minmax(0, 10rem);
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  min-block-size: var(--mb-row-height, 2.75rem);
  border-block-end: 1px solid var(--mb-color-hairline);
}

@media (hover: hover) {
  .project-row:hover {
    background-color: var(--mb-color-hover);
  }
}

/* A starred project's star is filled, so the state shows in the shape too. */
.project-row :deep(.star[aria-pressed='true'] .mb-icon) {
  fill: currentcolor;
}

.project-link {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-3);
  min-inline-size: 0;
  min-block-size: var(--mb-control-md);
  align-self: stretch;
  align-items: center;
  color: var(--mb-color-text);
  text-decoration: none;
}

@media (hover: hover) {
  .project-link:hover .project-name {
    text-decoration: underline;
  }
}

.project-link:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

/* A project's or team's own emoji. Decorative: the name next to it says what it is. */
.entity-icon {
  margin-inline-end: var(--mb-space-1);
  line-height: 1;
}

.project-name {
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-key {
  flex: none;
  min-inline-size: 3rem;
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
}

.project-activity {
  overflow: hidden;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-lead {
  display: flex;
  justify-content: center;
}

.project-progress-cell {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-inline-size: 0;
}

.bar {
  flex: none;
  inline-size: 4rem;
  block-size: 0.25rem;
  overflow: hidden;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

.fill {
  display: block;
  block-size: 100%;
  background-color: var(--mb-color-accent);
}

/*
 * The health from the project's newest update. The words carry it; the mark's shape (filled,
 * hollow, crossed-out) and colour only repeat it.
 */
.health {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 550;
  white-space: nowrap;
}

.health-mark {
  box-sizing: border-box;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border: 2px solid currentcolor;
  border-radius: 50%;
}

.health--on_track .health-mark {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-accent);
}

.health--off_track {
  color: var(--mb-color-danger);
}

.health--off_track .health-mark {
  border-radius: var(--mb-radius-xs);
  background-color: currentcolor;
}

@media (forced-colors: active) {
  .health-mark {
    border-color: CanvasText;
  }

  .health--on_track .health-mark,
  .health--off_track .health-mark {
    background-color: CanvasText;
  }
}

.project-progress {
  overflow: hidden;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Two lines on a phone: the name with its key, then the progress. */
@media (width < 40rem) {
  .project-row {
    grid-template-columns: auto minmax(0, 1fr);
    padding-block: var(--mb-space-2);
  }

  .project-progress-cell,
  .project-activity {
    grid-column: 2;
  }

  /* The lead's avatar sits at the end of the name's line. */
  .project-row {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }

  .project-lead {
    grid-column: 3;
    grid-row: 1;
  }
}

@media (forced-colors: active) {
  .bar {
    border: 1px solid CanvasText;
  }

  .fill {
    background-color: CanvasText;
  }
}

.archived .project-list li {
  min-block-size: var(--mb-control-md);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.archived .project-link {
  padding-inline-start: var(--mb-space-2);
}
</style>
