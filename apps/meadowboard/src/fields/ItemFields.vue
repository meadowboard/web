<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import type { LocalRecord } from '@meadowboard/sync-core';
import { computed, useId } from 'vue';
import type { Field } from '../connection/config.ts';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Item } from '../workspace/index.ts';
import ItemFieldControl from './ItemFieldControl.vue';
import { applicableFields, splitFields, type FieldValue } from './item-fields.ts';

/**
 * The workspace's custom fields on an item (specs/fields.md): the workspace-wide fields and the
 * item's project's, in order. More than six show those with a value, then empty ones up to six,
 * and the rest behind "Show more".
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();

const { t } = useI18n();
const engine = useEngine();
const id = useId();
const all = useRecords<Field & LocalRecord>('field');

const values = computed(
  () =>
    ((props.item.custom_fields as Record<string, Record<string, unknown>> | undefined)?.workspace ??
      {}) as Record<string, FieldValue>,
);
const valueOf = (field: Field) => values.value[field.key];
const fields = computed(() => applicableFields(all.value, props.item.project_id));
const split = computed(() => splitFields(fields.value, valueOf));

function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

async function set(field: Field, value: FieldValue) {
  await engine.mutate(
    'setCustomFieldValue',
    { item_id: props.item.id, app: 'workspace', key: field.key, value },
    base(),
  );
  announce(
    t(value === null ? 'item.customFields.cleared' : 'item.customFields.set', {
      field: field.name,
    }),
  );
}
</script>

<template>
  <div v-if="fields.length > 0" class="item-fields">
    <ItemFieldControl
      v-for="field in split.shown"
      :key="field.id"
      :field="field"
      :value="valueOf(field)"
      :read-only="Boolean(readOnly)"
      :control-id="`${id}-${field.id}`"
      @set="set(field, $event)"
    />
    <details v-if="split.more.length > 0" class="more">
      <summary>{{ t('item.fields.showMore', { count: split.more.length }) }}</summary>
      <div class="item-fields">
        <ItemFieldControl
          v-for="field in split.more"
          :key="field.id"
          :field="field"
          :value="valueOf(field)"
          :read-only="Boolean(readOnly)"
          :control-id="`${id}-${field.id}`"
          @set="set(field, $event)"
        />
      </div>
    </details>
  </div>
</template>

<style scoped>
.item-fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

.more summary {
  min-block-size: 1.5rem;
  margin-block-end: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  cursor: pointer;
}
</style>
