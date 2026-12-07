<script setup lang="ts">
import { computed } from 'vue';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { useItemPresence } from '../presence.ts';
import { useRecords, type Actor } from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';

/**
 * Says who else has the item open, and who is editing its title or description, so two people
 * don't overwrite each other. It also tells everyone else that the user is here.
 */
const props = defineProps<{ itemId: string; editing?: string }>();
const i18n = useI18n();
const { t } = i18n;
const account = useAccount();
const actors = useRecords<Actor>('actor');

const present = useItemPresence(
  () => props.itemId,
  () => props.editing,
  () => account?.account.actorId,
);

const people = computed(() =>
  present.value.map((p) => ({
    presence: p,
    actor: actors.value.find((a) => a.id === p.actor_id) ?? {
      id: p.actor_id,
      kind: 'human',
      display_name: t('item.presence.someone'),
    },
  })),
);
const viewers = computed(() => people.value.filter((p) => p.presence.state === 'viewing'));
const editors = computed(() => people.value.filter((p) => p.presence.state === 'editing'));
</script>

<template>
  <div v-if="people.length" class="presence" data-item-presence>
    <p v-for="p in editors" :key="p.actor.id" class="line line--editing">
      <ActorAvatar :actor="p.actor" size="xs" />
      <span>{{
        t('item.presence.editing', {
          name: p.actor.display_name,
          field: p.presence.field ?? 'other',
        })
      }}</span>
    </p>
    <p v-if="viewers.length" class="line">
      <span class="avatars">
        <ActorAvatar v-for="p in viewers" :key="p.actor.id" :actor="p.actor" size="xs" />
      </span>
      <span>{{
        t('item.presence.viewing', {
          count: viewers.length,
          names: i18n.list(viewers.map((p) => p.actor.display_name)),
        })
      }}</span>
    </p>
  </div>
</template>

<style scoped>
.presence {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin-block: var(--mb-space-1) var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.line {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
}

.line--editing {
  color: var(--mb-color-text);
}

.avatars {
  display: inline-flex;
  gap: var(--mb-space-1);
}
</style>
