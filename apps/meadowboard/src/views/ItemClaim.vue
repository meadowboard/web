<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { activeClaim, useEngine, useRecords, type Actor, type Item } from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';

/**
 * Who is working on the item right now under a claim, and until when. A person can take the
 * item back from anyone, for example from an agent that is stuck; a lapsed claim shows nothing.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const account = useAccount();
const actors = useRecords<Actor>('actor');

const now = ref(Date.now());
const tick = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(tick));

const holderId = computed(() => activeClaim(props.item, now.value));
const holder = computed(() => actors.value.find((a) => a.id === holderId.value));
const until = computed(() =>
  props.item.claim_expires_at
    ? i18n.d(new Date(props.item.claim_expires_at), { timeStyle: 'short' })
    : '',
);
const mine = computed(
  () => holderId.value !== undefined && holderId.value === account?.account.actorId,
);

async function release() {
  await engine.mutate('releaseClaim', { item_id: props.item.id });
  announce(t('claim.released'));
}
</script>

<template>
  <p v-if="holderId" class="claim" data-item-claim>
    <ActorAvatar v-if="holder" :actor="holder" size="xs" />
    <span>{{
      mine
        ? t('claim.mine', { time: until })
        : t('claim.other', { name: holder?.display_name ?? t('claim.someone'), time: until })
    }}</span>
    <MbButton v-if="!readOnly" variant="quiet" size="sm" @click="release">{{
      t(mine ? 'claim.stop' : 'claim.release')
    }}</MbButton>
  </p>
</template>

<style scoped>
.claim {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-muted);
}
</style>
