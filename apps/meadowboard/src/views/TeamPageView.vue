<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import {
  compareRank,
  useEngine,
  useRecords,
  type Actor,
  type Item,
  type Status,
} from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';
import { useActorGroups } from './actors.ts';
import { useFavorites } from './favorites.ts';
import NotFoundView from './NotFoundView.vue';
import PriorityMark from './PriorityMark.vue';
import StatusGlyph from './StatusGlyph.vue';
import TeamDialog from './TeamDialog.vue';
import { useTeams } from './teams.ts';

const props = defineProps<{ teamKey: string }>();
const { t } = useI18n();
const engine = useEngine();
const router = useRouter();
const id = useId();

const teams = useTeams();
const entry = computed(() => teams.value.find((e) => e.team.key === props.teamKey));
const team = computed(() => entry.value?.team);
const projects = computed(() => entry.value?.projects ?? []);
usePageTitle(() => team.value?.name ?? t('notFound.heading'));

// The team's active work: what is in progress, then what is up next, across its projects.
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const categoryOf = computed(() => new Map(statuses.value.map((s) => [s.id, s.category])));
const projectById = computed(() => new Map(projects.value.map((p) => [p.id, p])));
/** Most urgent first ("no priority" last), then each project's manual order. */
const byUrgency = (a: Item, b: Item) => (a.priority || 5) - (b.priority || 5) || compareRank(a, b);
const ACTIVE = ['in_progress', 'todo'] as const;
const activeGroups = computed(() =>
  ACTIVE.map((category) => ({
    category,
    items: items.value
      .filter(
        (item) =>
          projectById.value.has(item.project_id) &&
          !projectById.value.get(item.project_id)?.archived_at &&
          categoryOf.value.get(item.status_id) === category,
      )
      .toSorted(byUrgency),
  })).filter((group) => group.items.length > 0),
);
const reference = (item: Item) => {
  const key = projectById.value.get(item.project_id)?.key;
  return item.number != null && key ? `${key}-${item.number}` : '';
};
const itemLink = (item: Item) => ({
  name: 'item',
  params: { projectKey: projectById.value.get(item.project_id)?.key ?? '', itemId: item.id },
});

const { isFavorite, setFavorite } = useFavorites();
const starred = computed(() => (team.value ? isFavorite('team', team.value.id) : false));
function setStarred(on: boolean) {
  if (team.value) void setFavorite('team', team.value.id, on, team.value.name);
}

const { groups, byId } = useActorGroups();
const members = computed(() =>
  groups.value.flatMap((group) =>
    group.actors.filter((actor) => team.value?.member_actor_ids?.includes(actor.id)),
  ),
);
/** Actors who could join, grouped by kind as the people page shows them. */
const candidates = computed(() =>
  groups.value
    .map((group) => ({
      kind: group.kind,
      actors: group.actors.filter((actor) => !team.value?.member_actor_ids?.includes(actor.id)),
    }))
    .filter((group) => group.actors.length > 0),
);
/** Members the client does not know yet, such as ones still syncing. */
const unknownMembers = computed(
  () => (team.value?.member_actor_ids ?? []).filter((actorId) => !byId.value.has(actorId)).length,
);

const page = ref<HTMLElement>();
const adding = ref('');

async function addMember() {
  const current = team.value;
  const actor = byId.value.get(adding.value);
  if (!current || !actor) return;
  await engine.mutate('addTeamMember', { team_id: current.id, actor_id: actor.id });
  adding.value = '';
  announce(t('teamPage.memberAdded', { name: actor.display_name, team: current.name }));
}

async function removeMember(actor: Actor) {
  const current = team.value;
  if (!current) return;
  const index = members.value.findIndex((m) => m.id === actor.id);
  await engine.mutate('removeTeamMember', { team_id: current.id, actor_id: actor.id });
  announce(t('teamPage.memberRemoved', { name: actor.display_name, team: current.name }));
  // Focus the next member's Remove button, or the member picker when none is left.
  await nextTick();
  const buttons = page.value?.querySelectorAll<HTMLElement>('[data-member-remove]');
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? page.value?.querySelector<HTMLElement>('[data-member-add]'))?.focus();
}

const editing = ref(false);
const deleting = ref(false);
const menuItems = computed(() => [
  { id: 'insights', label: t('teamPage.insights'), icon: 'insights' as const },
  { id: 'edit', label: t('teamPage.edit') },
  { id: 'delete', label: t('teamPage.delete') },
]);
function onMenu(action: string) {
  if (action === 'insights')
    void router.push({ name: 'team-insights', params: { teamKey: team.value!.key } });
  else if (action === 'edit') editing.value = true;
  else deleting.value = true;
}

async function deleteTeam() {
  const current = team.value;
  deleting.value = false;
  if (!current || projects.value.length > 0) return;
  await engine.mutate('deleteTeam', { team_id: current.id });
  announce(t('teamPage.deleted', { name: current.name }));
  await router.push({ name: 'teams' });
}
</script>

<template>
  <div v-if="team" ref="page">
    <nav :aria-label="t('nav.breadcrumb')" class="crumbs">
      <RouterLink :to="{ name: 'teams' }">{{ t('teams.heading') }}</RouterLink>
    </nav>
    <div class="head">
      <span
        class="swatch"
        :style="{ backgroundColor: `var(--mb-label-${team.color_token ?? 'gray'})` }"
        aria-hidden="true"
      ></span>
      <h1 tabindex="-1">{{ team.name }}</h1>
      <span class="key">{{ team.key }}</span>
      <MbIconButton
        icon="star"
        size="sm"
        class="star"
        :label="t('project.favorite')"
        :pressed="starred"
        @update:pressed="setStarred"
      />
      <MbMenuButton :items="menuItems" variant="quiet" align="end" class="more" @select="onMenu">
        <MbIcon name="more" />
        <span class="mb-visually-hidden">{{ t('teamPage.more', { name: team.name }) }}</span>
      </MbMenuButton>
    </div>

    <section :aria-labelledby="`${id}-projects`">
      <h2 :id="`${id}-projects`">{{ t('teamPage.projects') }}</h2>
      <p v-if="projects.length === 0" class="muted">{{ t('teamPage.noProjects') }}</p>
      <ul v-else class="list">
        <li v-for="project in projects" :key="project.id" class="row">
          <span class="key">{{ project.key }}</span>
          <RouterLink :to="{ name: 'project', params: { projectKey: project.key } }">{{
            project.name
          }}</RouterLink>
        </li>
      </ul>
      <p class="muted help">{{ t('teamPage.projectsHelp') }}</p>
    </section>

    <section v-if="projects.length > 0" :aria-labelledby="`${id}-active`">
      <h2 :id="`${id}-active`">{{ t('teamPage.active') }}</h2>
      <p v-if="activeGroups.length === 0" class="muted">{{ t('teamPage.noActive') }}</p>
      <template v-for="group in activeGroups" :key="group.category">
        <h3 class="group">
          <StatusGlyph :category="group.category" />
          {{ t(`home.category.${group.category}`) }}
          <span class="count">{{ group.items.length }}</span>
        </h3>
        <ul class="rows">
          <li v-for="item in group.items" :key="item.id" class="work-row">
            <PriorityMark :priority="item.priority ?? 0" />
            <span class="mb-visually-hidden">{{
              t('items.priority', { priority: String(item.priority ?? 0) })
            }}</span>
            <span class="reference" translate="no">{{ reference(item) }}</span>
            <RouterLink class="title" :to="itemLink(item)">{{ item.title }}</RouterLink>
            <ActorAvatar
              v-if="item.assignee_actor_id && byId.get(item.assignee_actor_id)"
              :actor="byId.get(item.assignee_actor_id)!"
              size="xs"
            />
          </li>
        </ul>
      </template>
    </section>

    <section :aria-labelledby="`${id}-members`">
      <h2 :id="`${id}-members`">{{ t('teamPage.members') }}</h2>
      <p class="muted help">{{ t('teamPage.membersHelp') }}</p>
      <ul v-if="members.length > 0" class="list">
        <li v-for="actor in members" :key="actor.id" class="row">
          <ActorAvatar :actor="actor" size="md" />
          <span class="member-name">{{ actor.display_name }}</span>
          <MbButton variant="secondary" data-member-remove @click="removeMember(actor)">
            {{ t('teamPage.remove') }}
            <span class="mb-visually-hidden">{{ actor.display_name }}</span>
          </MbButton>
        </li>
      </ul>
      <p v-else-if="unknownMembers === 0" class="muted">{{ t('teamPage.noMembers') }}</p>
      <p v-if="unknownMembers > 0" class="muted">
        {{ t('teamPage.unknownMembers', { count: unknownMembers }) }}
      </p>
      <form v-if="candidates.length > 0" class="add" @submit.prevent="addMember">
        <label :for="`${id}-add`">{{ t('teamPage.addLabel') }}</label>
        <div class="add-row">
          <select :id="`${id}-add`" v-model="adding" data-member-add>
            <option value="" disabled>{{ t('teamPage.choose') }}</option>
            <optgroup
              v-for="group in candidates"
              :key="group.kind"
              :label="t(`team.group.${group.kind}`)"
            >
              <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                {{ actor.display_name }}
              </option>
            </optgroup>
          </select>
          <MbButton type="submit" variant="secondary" :disabled="!adding">{{
            t('teamPage.add')
          }}</MbButton>
        </div>
      </form>
    </section>

    <TeamDialog v-model:open="editing" :team="team" :teams="teams.map((e) => e.team)" />
    <MbDialog
      v-if="projects.length > 0"
      v-model:open="deleting"
      :title="t('teamPage.cannotDeleteTitle', { name: team.name })"
      :description="t('teamPage.cannotDelete', { count: projects.length })"
      :close-label="t('teamPage.deleteClose')"
    >
      <template #actions>
        <MbButton autofocus @click="deleting = false">{{ t('teamPage.deleteOk') }}</MbButton>
      </template>
    </MbDialog>
    <MbDialog
      v-else
      v-model:open="deleting"
      :title="t('teamPage.deleteTitle', { name: team.name })"
      :description="t('teamPage.deleteDescription')"
      :close-label="t('teamPage.deleteClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleting = false">{{
          t('teamPage.deleteCancel')
        }}</MbButton>
        <MbButton @click="deleteTeam">{{ t('teamPage.deleteConfirm') }}</MbButton>
      </template>
    </MbDialog>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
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

.work-row {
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
  .work-row:hover {
    background-color: var(--mb-color-hover);
  }
}

.work-row:focus-within {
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

.work-row .title {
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
.work-row .title::after {
  position: absolute;
  inset: 0;
  content: '';
}

.work-row .title:focus-visible {
  outline: none;
}

/* A starred team's star is filled, so the state shows in the shape too. */
.head :deep(.star[aria-pressed='true'] .mb-icon) {
  fill: currentcolor;
}

.crumbs {
  margin-block-end: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.crumbs a {
  color: var(--mb-color-text-muted);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-end: var(--mb-space-5);
}

.head h1 {
  margin: 0;
  overflow-wrap: anywhere;
}

.more {
  margin-inline-start: auto;
}

.swatch {
  flex: none;
  inline-size: 0.75rem;
  block-size: 0.75rem;
  border-radius: 50%;
}

.key {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-sm);
}

section + section {
  margin-block-start: var(--mb-space-6);
}

section h2 {
  margin-block: 0 var(--mb-space-2);
}

.muted {
  margin-block: 0 var(--mb-space-2);
  color: var(--mb-color-text-muted);
}

.help {
  max-inline-size: 40rem;
  font-size: var(--mb-font-size-sm);
}

.list {
  margin-block: 0 var(--mb-space-3);
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  min-block-size: var(--mb-control-lg);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.row .key {
  min-inline-size: 4rem;
}

.member-name {
  flex: 1 1 10rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.add {
  display: grid;
  gap: var(--mb-space-1);
  max-inline-size: 28rem;
  margin-block-start: var(--mb-space-3);
}

.add label {
  font-weight: 600;
}

.add-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.add select {
  flex: 1 1 12rem;
  min-block-size: var(--mb-control-md);
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
