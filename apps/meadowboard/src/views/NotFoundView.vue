<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';

const { t } = useI18n();
usePageTitle(() => t('notFound.heading'));
</script>

<template>
  <h1 tabindex="-1">{{ t('notFound.heading') }}</h1>
  <p>{{ t('notFound.body') }}</p>
  <p>
    <RouterLink :to="{ name: 'projects' }">{{ t('notFound.backToProjects') }}</RouterLink>
  </p>
</template>
