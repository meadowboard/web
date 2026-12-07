<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { useEmbedded } from './embed.ts';

/**
 * A link to a public item. Inside an embed it opens the item's full page in a new tab, so the
 * visitor doesn't leave the site the embed is on.
 */
const props = defineProps<{ projectKey: string; number: number }>();
const embedded = useEmbedded();
const { t } = useI18n();
const router = useRouter();
const to = computed(() => ({
  name: 'public-item',
  params: { projectKey: props.projectKey, number: String(props.number) },
}));
const href = computed(() => router.resolve(to.value).href);
</script>

<template>
  <a v-if="embedded" :href="href" target="_blank" rel="noopener">
    <slot />
    <span class="mb-visually-hidden">{{ t('public.embed.newTab') }}</span>
  </a>
  <RouterLink v-else :to="to"><slot /></RouterLink>
</template>
