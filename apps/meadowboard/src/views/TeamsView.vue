<script setup lang="ts">
import { MbButton, MbIcon } from '@meadowboard/ui';
import { computed, nextTick, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import EmptyState from './EmptyState.vue';
import TeamDialog from './TeamDialog.vue';
import { useTeams } from './teams.ts';

const { t } = useI18n();
const router = useRouter();
usePageTitle(() => t('teams.heading'));

const teams = useTeams();
const allTeams = computed(() => teams.value.map((entry) => entry.team));
const creating = ref(false);

/** Opens the new team's page, so its members and projects can be set up next. */
async function onCreated(key: string) {
  await nextTick();
  await router.push({ name: 'team-page', params: { teamKey: key } });
}
</script>

<template>
  <div class="head">
    <h1 tabindex="-1">{{ t('teams.heading') }}</h1>
    <MbButton variant="highlight" @click="creating = true">
      <MbIcon name="plus" />
      {{ t('teams.new') }}
    </MbButton>
  </div>
  <p class="intro">{{ t('teams.intro') }}</p>
  <EmptyState v-if="teams.length === 0" :heading="t('teams.emptyHeading')">{{
    t('teams.emptyBody')
  }}</EmptyState>
  <ul v-else class="list">
    <li v-for="{ team, projects } in teams" :key="team.id" class="team" :data-team="team.key">
      <span
        class="swatch"
        :style="{ backgroundColor: `var(--mb-label-${team.color_token ?? 'gray'})` }"
        aria-hidden="true"
      ></span>
      <span class="key">{{ team.key }}</span>
      <RouterLink :to="{ name: 'team-page', params: { teamKey: team.key } }" class="name">{{
        team.name
      }}</RouterLink>
      <span class="counts">{{
        t('teams.counts', {
          members: team.member_actor_ids?.length ?? 0,
          projects: projects.length,
        })
      }}</span>
    </li>
  </ul>
  <TeamDialog v-model:open="creating" :teams="allTeams" @created="onCreated" />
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

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.team {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: var(--mb-control-lg);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.swatch {
  inline-size: 0.625rem;
  block-size: 0.625rem;
  border-radius: 50%;
}

.key {
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-sm);
}

.key {
  min-inline-size: 4rem;
}

.name {
  flex: 1 1 10rem;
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

.counts {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
