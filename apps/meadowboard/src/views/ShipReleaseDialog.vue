<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Release } from '../workspace/index.ts';

/**
 * Marks `release` as released. When it still holds unfinished items, asks where they go: stay
 * in this release, move to another unreleased one, or leave any release.
 */
const props = defineProps<{
  release?: Release;
  /** How many of its items are not done or cancelled. */
  unfinished: number;
  /** The project's other unreleased releases, soonest first. */
  others: Release[];
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ shipped: [release: Release] }>();

const { t } = useI18n();
const engine = useEngine();
const id = useId();

const KEEP = 'keep';
const REMOVE = 'remove';
/** KEEP, REMOVE, or the id of the release to move them to. */
const choice = ref(KEEP);

watch(open, (isOpen) => {
  if (isOpen) choice.value = props.others[0]?.id ?? KEEP;
});

const description = computed(() =>
  props.unfinished > 0
    ? t('shipRelease.unfinished', { count: props.unfinished })
    : t('shipRelease.allFinished'),
);

async function ship() {
  const release = props.release;
  if (!release) return;
  const args: Record<string, unknown> = { release_id: release.id };
  if (props.unfinished > 0 && choice.value !== KEEP) {
    args.move_unfinished_to = choice.value === REMOVE ? null : choice.value;
  }
  open.value = false;
  await engine.mutate('shipRelease', args);
  announce(t('shipRelease.shipped', { name: release.name }));
  emit('shipped', release);
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('shipRelease.title', { name: release?.name ?? '' })"
    :description="description"
    :close-label="t('shipRelease.close')"
  >
    <fieldset v-if="unfinished > 0" class="choices">
      <legend>{{ t('shipRelease.where', { count: unfinished }) }}</legend>
      <label v-for="other in others" :key="other.id">
        <input v-model="choice" type="radio" :name="`${id}-where`" :value="other.id" />
        {{ t('shipRelease.moveTo', { name: other.name }) }}
      </label>
      <label>
        <input v-model="choice" type="radio" :name="`${id}-where`" :value="KEEP" />
        {{ t('shipRelease.keep') }}
      </label>
      <label>
        <input v-model="choice" type="radio" :name="`${id}-where`" :value="REMOVE" />
        {{ t('shipRelease.remove') }}
      </label>
    </fieldset>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('shipRelease.cancel') }}</MbButton>
      <MbButton @click="ship">{{ t('shipRelease.confirm') }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.choices {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  border: 0;
}

.choices legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.choices label {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-sm);
  overflow-wrap: anywhere;
}

.choices input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}
</style>
