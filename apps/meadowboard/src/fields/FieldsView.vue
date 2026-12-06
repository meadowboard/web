<script setup lang="ts">
import { useAccount } from '../connection/account.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from '../views/SettingsLayout.vue';
import FieldsEditor from './FieldsEditor.vue';

const { t } = useI18n();
usePageTitle(() => t('fields.heading'));
const account = useAccount();
const me = useMe();
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('fields.heading') }}</h1>
    <p class="intro">{{ t('fields.intro') }}</p>
    <FieldsEditor :project-id="null" :can-edit="canApplyChanges(me)" />
  </SettingsLayout>
</template>

<style scoped>
.intro {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}
</style>
