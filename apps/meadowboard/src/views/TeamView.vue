<script setup lang="ts">
import { useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import ActorAvatar from './ActorAvatar.vue';
import { useActorGroups } from './actors.ts';
import { useProgress } from './progress.ts';

const { t } = useI18n();
const id = useId();
usePageTitle(() => t('team.heading'));

const { groups } = useActorGroups();
const progress = useProgress((item) => item.assignee_actor_id);

function workText(actorId: string): string {
  const counts = progress.value.get(actorId);
  return t('team.work', { open: counts?.open ?? 0, done: counts?.done ?? 0 });
}
</script>

<template>
  <h1 tabindex="-1">{{ t('team.heading') }}</h1>
  <p class="intro">{{ t('team.intro') }}</p>
  <p v-if="groups.every((group) => group.actors.length === 0)" class="empty">
    {{ t('team.empty') }}
  </p>
  <template v-for="group in groups" :key="group.kind">
    <section v-if="group.actors.length > 0" :aria-labelledby="`${id}-${group.kind}`">
      <h2 :id="`${id}-${group.kind}`">{{ t(`team.group.${group.kind}`) }}</h2>
      <ul class="actor-list">
        <li v-for="actor in group.actors" :key="actor.id">
          <!-- The counts describe the link rather than name it, so the name stays short. -->
          <RouterLink
            class="actor-link"
            :to="{ name: 'actor', params: { actorId: actor.id } }"
            :aria-describedby="`${id}-${actor.id}`"
          >
            <ActorAvatar :actor="actor" size="md" />
            <span class="actor-name">{{ actor.display_name }}</span>{{ ' ' }}
            <span :id="`${id}-${actor.id}`" class="actor-work" aria-hidden="true">{{
              workText(actor.id)
            }}</span>
          </RouterLink>
        </li>
      </ul>
    </section>
  </template>
</template>

<style scoped>
.intro,
.empty {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

section + section {
  margin-block-start: var(--mb-space-6);
}

h2 {
  margin-block: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.actor-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(20rem, 100%), 1fr));
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.actor-link {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: var(--mb-target-size);
  padding-block: var(--mb-space-3);
  padding-inline: var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
  text-decoration: none;
}

.actor-link:hover {
  border-color: var(--mb-color-border);
}

.actor-work {
  flex-basis: 100%;
  padding-inline-start: calc(2rem + var(--mb-space-3));
}

.actor-link:hover .actor-name {
  text-decoration: underline;
}

.actor-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.actor-work {
  margin-block-start: calc(-1 * var(--mb-space-2));
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
