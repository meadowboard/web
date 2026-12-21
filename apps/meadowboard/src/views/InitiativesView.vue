<script setup lang="ts">
import { MbButton, MbIcon } from '@meadowboard/ui';
import { computed, nextTick, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import {
  INITIATIVE_STATUSES,
  readInitiatives,
  type Initiative,
} from '../connection/initiatives.ts';
import { readProjectHealth, type ProjectHealth } from '../connection/project-health.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Actor, type Project } from '../workspace/index.ts';
import EmptyState from './EmptyState.vue';
import HealthBadge from './HealthBadge.vue';
import InitiativeDialog from './InitiativeDialog.vue';
import { formatDay } from './releases.ts';

/**
 * Initiatives: workspace-wide goals that group projects, by status. Each shows who leads it,
 * when it should land, and how its projects are going (the worst health among their newest
 * updates). Initiatives are not synced, so they are read from the server.
 */
const i18n = useI18n();
const { t } = i18n;
usePageTitle(() => t('initiatives.heading'));
const account = useAccount();

const actors = useRecords<Actor>('actor');
const projects = useRecords<Project>('project');
const actorName = (actorId: string) => actors.value.find((a) => a.id === actorId)?.display_name;

const load = ref<'loading' | 'ready' | 'unreachable'>('loading');
const initiatives = ref<Initiative[]>([]);
const health = ref(new Map<string, ProjectHealth>());

async function refresh() {
  if (!account) {
    load.value = 'unreachable';
    return;
  }
  const [answer, healths] = await Promise.all([readInitiatives(), readProjectHealth()]);
  if (!answer) {
    load.value = 'unreachable';
    return;
  }
  initiatives.value = answer;
  health.value = healths ?? new Map();
  load.value = 'ready';
}
void refresh();

const groups = computed(() =>
  INITIATIVE_STATUSES.map((status) => ({
    status,
    initiatives: initiatives.value.filter((initiative) => initiative.status === status),
  })).filter((group) => group.initiatives.length > 0),
);

/** The projects of an initiative that are on this device, so archived ones still count. */
const projectsOf = (initiative: Initiative) =>
  projects.value.filter((project) => initiative.project_ids.includes(project.id));

const WORST_FIRST: ProjectHealth[] = ['off_track', 'at_risk', 'on_track'];
/** How the initiative is going: the worst health among its projects' newest updates. */
function worstHealth(initiative: Initiative): ProjectHealth | undefined {
  const healths = new Set(
    initiative.project_ids.map((projectId) => health.value.get(projectId)).filter(Boolean),
  );
  return WORST_FIRST.find((candidate) => healths.has(candidate));
}

const creating = ref(false);
const router = useRouter();
/** Opens the new initiative's page, so its projects can be added next. */
async function onCreated(initiativeId: string) {
  await nextTick();
  await router.push({ name: 'initiative', params: { initiativeId } });
}
</script>

<template>
  <div class="head">
    <h1 tabindex="-1">{{ t('initiatives.heading') }}</h1>
    <MbButton v-if="load === 'ready'" variant="highlight" @click="creating = true">
      <MbIcon name="plus" />
      {{ t('initiatives.new') }}
    </MbButton>
  </div>
  <p class="intro">{{ t('initiatives.intro') }}</p>
  <p v-if="load === 'unreachable'" class="problem">
    {{ t(account ? 'initiatives.unreachable' : 'initiatives.signedOut') }}
  </p>
  <EmptyState
    v-else-if="load === 'ready' && initiatives.length === 0"
    :heading="t('initiatives.emptyHeading')"
    >{{ t('initiatives.emptyBody') }}</EmptyState
  >
  <section
    v-for="group in groups"
    :key="group.status"
    class="group"
    :aria-labelledby="`initiatives-${group.status}`"
  >
    <h2 :id="`initiatives-${group.status}`">
      {{ t(`initiatives.status.${group.status}`) }}
      <span class="count">{{ group.initiatives.length }}</span>
    </h2>
    <ul class="list">
      <li
        v-for="initiative in group.initiatives"
        :key="initiative.id"
        class="initiative"
        :data-initiative="initiative.id"
      >
        <RouterLink
          :to="{ name: 'initiative', params: { initiativeId: initiative.id } }"
          class="name"
          >{{ initiative.name }}</RouterLink
        >
        <HealthBadge v-if="worstHealth(initiative)" :health="worstHealth(initiative)!" />
        <span class="meta">
          <span>{{ t('initiatives.projects', { count: projectsOf(initiative).length }) }}</span>
          <span v-if="initiative.lead_actor_id && actorName(initiative.lead_actor_id)">{{
            t('initiatives.lead', { name: actorName(initiative.lead_actor_id) })
          }}</span>
          <span v-if="initiative.target_on">{{
            t('initiatives.target', { day: formatDay(i18n, initiative.target_on) })
          }}</span>
        </span>
      </li>
    </ul>
  </section>
  <InitiativeDialog
    v-if="load === 'ready'"
    v-model:open="creating"
    :initiatives="initiatives"
    @created="onCreated"
  />
</template>

<style scoped>
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
}

.head h1 {
  margin: 0;
}

.intro {
  max-inline-size: 40rem;
  margin-block: var(--mb-space-2) var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.group {
  margin-block-end: var(--mb-space-6);
}

.group h2 {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
}

.count {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.initiative {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: var(--mb-control-lg);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.name {
  flex: 1 1 12rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  color: var(--mb-color-text);
  font-weight: 600;
  text-decoration: none;
}

@media (hover: hover) {
  .name:hover {
    text-decoration: underline;
  }
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
