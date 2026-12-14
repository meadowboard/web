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
}

/* Rows, not cards: one line per person, agent or app, with the counts in a column. */
.actor-list {
  margin: 0;
  padding: 0;
  border-block-start: 1px solid var(--mb-color-hairline);
  list-style: none;
}

.actor-list li {
  border-block-end: 1px solid var(--mb-color-hairline);
}

.actor-link {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, 16rem);
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: var(--mb-row-height);
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  color: var(--mb-color-text);
  text-decoration: none;
}

@media (hover: hover) {
  .actor-link:hover {
    background-color: var(--mb-color-hover);
  }

  .actor-link:hover .actor-name {
    text-decoration: underline;
  }
}

.actor-link:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

.actor-name {
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actor-work {
  overflow: hidden;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* On a phone the counts go under the name. */
@media (width < 40rem) {
  .actor-link {
    grid-template-columns: auto minmax(0, 1fr);
    padding-block: var(--mb-space-2);
  }

  .actor-work {
    grid-column: 2;
  }
}
</style>
