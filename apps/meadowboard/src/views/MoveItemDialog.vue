<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Item, type Project } from '../workspace/index.ts';

/** Moves `item` to one of `targets`, other projects that are not archived. */
const props = defineProps<{ item: Item; targets: Project[] }>();
const open = defineModel<boolean>('open', { required: true });

const { t } = useI18n();
const engine = useEngine();
const router = useRouter();
const id = useId();
const target = ref('');

const sortedTargets = computed(() =>
  props.targets.toSorted((a, b) => a.name.localeCompare(b.name)),
);

watch(open, (isOpen) => {
  if (isOpen) target.value = sortedTargets.value[0]?.id ?? '';
});

async function move() {
  const project = props.targets.find((p) => p.id === target.value);
  if (!project) return;
  const confirmed = engine.getConfirmed('item', props.item.id);
  const options =
    typeof confirmed?.version === 'number' ? { base: { item_version: confirmed.version } } : {};
  open.value = false;
  await engine.mutate('moveItem', { item_id: props.item.id, project_id: project.id }, options);
  await router.push({
    name: 'item',
    params: { projectKey: project.key, itemId: props.item.id },
  });
  announce(t('item.move.moved', { title: props.item.title, project: project.name }));
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('item.move.title', { title: item.title })"
    :description="t('item.move.description')"
    :close-label="t('item.move.close')"
  >
    <form :id="`${id}-form`" class="fields" novalidate @submit.prevent="move">
      <label :for="`${id}-project`">{{ t('item.move.project') }}</label>
      <select :id="`${id}-project`" v-model="target">
        <option v-for="project in sortedTargets" :key="project.id" :value="project.id">
          {{ project.name }}
        </option>
      </select>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('item.move.cancel') }}</MbButton>
      <MbButton type="submit" :form="`${id}-form`">{{ t('item.move.confirm') }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

label {
  font-weight: 600;
}

select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

select {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
}
</style>
