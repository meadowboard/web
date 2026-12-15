<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import EmptyState from './EmptyState.vue';

const { t } = useI18n();
usePageTitle(() => t('notFound.heading'));
</script>

<!-- One page for both "doesn't exist" and "no access", so it never reveals which. -->
<template>
  <EmptyState :heading="t('notFound.heading')" :level="1">
    {{ t('notFound.body') }}
    <template #actions>
      <RouterLink :to="{ name: 'projects' }">{{ t('notFound.backToProjects') }}</RouterLink>
    </template>
  </EmptyState>
</template>
