<script setup lang="ts">
import type { LocalRecord } from '@meadowboard/sync-core';
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import type { Field } from '../connection/config.ts';
import { useAccount } from '../connection/account.ts';
import { useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import FieldsEditor from './FieldsEditor.vue';
import { fieldsOf, hasOptions } from './fields.ts';

/**
 * The Fields section of a project's settings: the workspace's fields, read-only, then the
 * project's own, which anyone who may manage the project can change.
 */
const props = defineProps<{ project: Project; readOnly: boolean }>();

const { t } = useI18n();
// Without a server there is no one to ask, and nothing to change.
const me = useAccount() ? useMe() : ref(undefined);
const all = useRecords<Field & LocalRecord>('field');
const workspaceFields = computed(() => fieldsOf(all.value, null).filter((f) => !f.archived_at));
// The server decides who may manage a project; guests never may.
const canEdit = computed(
  () => !props.readOnly && me.value !== undefined && me.value.role !== 'guest',
);
</script>

<template>
  <section class="project-fields" aria-labelledby="settings-fields">
    <h2 id="settings-fields">{{ t('fields.heading') }}</h2>
    <p class="intro">{{ t('fields.project.intro', { project: project.name }) }}</p>

    <template v-if="workspaceFields.length > 0">
      <div class="sub-head">
        <h3 id="settings-fields-workspace">{{ t('fields.project.fromWorkspace') }}</h3>
        <RouterLink :to="{ name: 'fields' }" class="manage">{{
          t('fields.project.manageWorkspace')
        }}</RouterLink>
      </div>
      <ul class="inherited" aria-labelledby="settings-fields-workspace">
        <li v-for="field in workspaceFields" :key="field.id">
          <span class="name">{{ field.name }}</span>
          <span class="key" translate="no">{{ field.key }}</span>
          <span class="meta">
            {{ t(`fields.type.${field.type}`) }}
            <template v-if="hasOptions(field.type)">
              · {{ t('fields.optionCount', { count: field.options.length }) }}
            </template>
          </span>
        </li>
      </ul>
      <h3>{{ t('fields.project.own', { project: project.name }) }}</h3>
    </template>

    <FieldsEditor :project-id="project.id" :can-edit="canEdit" />
  </section>
</template>

<style scoped>
.project-fields h3 {
  margin-block: var(--mb-space-4) var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.intro {
  max-inline-size: 44rem;
  color: var(--mb-color-text-muted);
}

.sub-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-1) var(--mb-space-3);
}

.sub-head h3 {
  margin-block-end: var(--mb-space-2);
}

.manage {
  font-size: var(--mb-font-size-sm);
}

.inherited {
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
}

.inherited li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: 2.25rem;
  padding: var(--mb-space-1) var(--mb-space-3);
}

.inherited li + li {
  border-block-start: 1px solid var(--mb-color-hairline);
}

.name {
  font-weight: 500;
}

.key {
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  color: var(--mb-color-text-muted);
}

.meta {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
