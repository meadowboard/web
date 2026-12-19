<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { highlight } from './highlight.ts';

/** Text with each match of `needle` (already lower-cased) in a `<mark>`. */
const props = defineProps<{ text: string; needle: string }>();
const i18n = useI18n();
const parts = computed(() => highlight(props.text, props.needle, i18n.locale.value));
</script>

<template>
  <template v-for="(part, index) in parts" :key="index"
    ><mark v-if="part.match">{{ part.text }}</mark
    ><template v-else>{{ part.text }}</template></template
  >
</template>

<style scoped>
mark {
  background: none;
  color: inherit;
  font-weight: 650;
  text-decoration: underline 1px;
  text-underline-offset: 0.15em;
}
</style>
