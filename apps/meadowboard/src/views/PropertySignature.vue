<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { fullTime, relativeTime } from '../public/format.ts';
import type { Actor } from '../workspace/index.ts';
import ActorAvatar from './ActorAvatar.vue';

/**
 * Who set a property, at the end of its row: the actor's shape, with the badge of the person it
 * acted for. The tooltip adds when; screen readers hear one sentence with both. Only the shape
 * is drawn, so the value next to it keeps the room it needs in the narrow properties rail.
 */
const props = defineProps<{
  actor: Pick<Actor, 'kind' | 'display_name'>;
  principal?: Pick<Actor, 'kind' | 'display_name'>;
  at: string;
}>();
const i18n = useI18n();
const { t } = i18n;

const now = ref(new Date());
const tick = setInterval(() => (now.value = new Date()), 60_000);
onBeforeUnmount(() => clearInterval(tick));

const time = computed(() => relativeTime(i18n, props.at, now.value));
const who = computed(() =>
  props.principal
    ? t('activity.onBehalf', {
        actor: props.actor.display_name,
        principal: props.principal.display_name,
      })
    : props.actor.display_name,
);
</script>

<template>
  <span class="signature" :data-kind="actor.kind">
    <span
      class="visible"
      aria-hidden="true"
      :title="t('item.signatureTooltip', { who, time, date: fullTime(i18n, at) })"
    >
      <ActorAvatar :actor="actor" :principal="principal" size="xs" />
    </span>
    <span class="mb-visually-hidden">{{ t('item.signature', { who, time }) }}</span>
  </span>
</template>

<style scoped>
.signature {
  display: inline-flex;
  min-inline-size: 0;
}

.visible {
  display: inline-flex;
  align-items: center;
}

/* The tooltip with who and when belongs to the whole signature, not the avatar's own. */
.visible > * {
  pointer-events: none;
}
</style>
