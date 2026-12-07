<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { useId } from 'vue';
import type { AppUiNode } from '../connection/apps.ts';
import { useI18n } from '../i18n/index.ts';

/**
 * Renders one node of an app's declarative UI with Meadowboard's own elements. The text is the
 * app's, already in the person's language, so it is never translated again.
 */
defineProps<{ node: AppUiNode; busy: boolean }>();
const emit = defineEmits<{ action: [id: string] }>();
const { t } = useI18n();
const id = useId();
</script>

<template>
  <div
    v-if="node.type === 'card'"
    class="card"
    role="group"
    :aria-labelledby="node.title ? `${id}-title` : undefined"
  >
    <p v-if="node.title" :id="`${id}-title`" class="card-title">{{ node.title }}</p>
    <AppUiTree
      v-for="(child, i) in node.children ?? []"
      :key="i"
      :node="child"
      :busy="busy"
      @action="emit('action', $event)"
    />
  </div>
  <p v-else-if="node.type === 'field'" class="field">
    <span class="field-label">{{ node.label }}</span>
    <span class="field-value">{{ node.value }}</span>
  </p>
  <p v-else-if="node.type === 'text'" class="text">{{ node.text }}</p>
  <ul v-else-if="node.type === 'list'" class="list">
    <li v-for="(child, i) in node.children ?? []" :key="i">
      <AppUiTree :node="child" :busy="busy" @action="emit('action', $event)" />
    </li>
  </ul>
  <p v-else-if="node.type === 'button'" class="button">
    <MbButton variant="secondary" size="sm" :disabled="busy" @click="emit('action', node.action!)">
      {{ node.label }}
    </MbButton>
  </p>
  <p v-else-if="node.type === 'link'" class="link">
    <a :href="node.href" target="_blank" rel="noopener noreferrer"
      >{{ node.label
      }}<span class="mb-visually-hidden" translate="yes"> {{ t('apps.ui.newTab') }}</span></a
    >
  </p>
  <p v-else-if="node.type === 'badge'" class="badge-line">
    <span :class="['badge', `badge--${node.tone ?? 'neutral'}`]">{{ node.label }}</span>
  </p>
  <hr v-else-if="node.type === 'divider'" class="divider" />
</template>

<style scoped>
.card {
  display: grid;
  gap: var(--mb-space-2);
  padding: var(--mb-space-3);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md, 8px);
}

.card-title {
  margin: 0;
  font-weight: 600;
}

.field,
.text,
.button,
.link,
.badge-line {
  margin: 0;
}

.field {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.field-label {
  color: var(--mb-color-text-muted);
}

.text {
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.list {
  display: grid;
  gap: var(--mb-space-1);
  margin: 0;
  padding-inline-start: var(--mb-space-4);
}

.badge {
  display: inline-block;
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: 999px;
  font-size: var(--mb-font-size-xs);
}

/* The label says what the tone means; colour only adds to it. */
.badge--danger {
  border-color: currentcolor;
  color: var(--mb-color-danger);
}

.divider {
  inline-size: 100%;
  margin: 0;
  border: 0;
  border-block-start: 1px solid var(--mb-color-hairline);
}
</style>
