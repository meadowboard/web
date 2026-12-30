<script setup lang="ts">
import { useAccount } from '../connection/account.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from '../views/SettingsLayout.vue';
import FieldsEditor from './FieldsEditor.vue';
import PageHeading from '../views/PageHeading.vue';

const { t } = useI18n();
usePageTitle(() => t('fields.heading'));
const account = useAccount();
const me = useMe();
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <PageHeading :heading="t('fields.heading')" />
    <FieldsEditor :project-id="null" :can-edit="canApplyChanges(me)" />
  </SettingsLayout>
</template>

<style scoped></style>
