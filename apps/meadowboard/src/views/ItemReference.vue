<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { useRecords, type Item, type Project } from '../workspace/index.ts';
import NotFoundView from './NotFoundView.vue';

/**
 * A short link to an item by its reference, such as `/items/WEB-12`: it replaces itself with the
 * item's page, keeping any query and hash. The project key is matched without regard to case.
 * An unknown reference, or an item the person can't see, shows the usual not-found page, so it
 * never reveals which.
 */
const props = defineProps<{ reference: string }>();
const router = useRouter();
const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');

const target = computed(() => {
  const match = /^([a-z][a-z0-9]*)-(\d+)$/i.exec(props.reference.trim());
  if (!match) return undefined;
  const key = match[1]!.toUpperCase();
  const number = Number(match[2]);
  const project = projects.value.find((p) => p.key.toUpperCase() === key);
  const item =
    project && items.value.find((i) => i.project_id === project.id && i.number === number);
  return project && item ? { projectKey: project.key, itemId: item.id } : undefined;
});

watchEffect(() => {
  if (!target.value) return;
  const { query, hash } = router.currentRoute.value;
  void router.replace({ name: 'item', params: target.value, query, hash });
});
</script>

<template>
  <NotFoundView v-if="!target" />
</template>
