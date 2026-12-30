<script setup lang="ts">
import { announce, MbButton, MbIcon, MbMenuButton, toast, type MenuItem } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import type { Field } from '../connection/config.ts';
import { submitMutation } from '../connection/mutation.ts';
import { useI18n } from '../i18n/index.ts';
import { useOnline } from '../online.ts';
import type { LocalRecord } from '@meadowboard/sync-core';
import { useRecords, type Item } from '../workspace/index.ts';
import FieldDialog from './FieldDialog.vue';
import { useRowDrag, type DropTarget } from '../views/row-drag.ts';
import { fieldsOf, hasOptions, reorderedIds, SCOPE_MAX } from './fields.ts';

/**
 * The fields of one scope: workspace-wide when `projectId` is null, else the project's. With
 * `canEdit`, fields can be created, edited, reordered, archived and restored.
 */
const props = defineProps<{ projectId: string | null; canEdit: boolean }>();

const { t } = useI18n();
const online = useOnline();
const account = useAccount();
const all = useRecords<Field & LocalRecord>('field');
const items = useRecords<Item>('item');

const scope = computed(() => fieldsOf(all.value, props.projectId));
const active = computed(() => scope.value.filter((f) => !f.archived_at));
const archived = computed(() => scope.value.filter((f) => f.archived_at));
const full = computed(() => scope.value.length >= SCOPE_MAX);
const canChange = computed(() => props.canEdit && online.value);
const unavailableId = useId();
/** Message keys that differ between the workspace's fields and a project's. */
const text = computed(() =>
  props.projectId === null
    ? {
        readOnly: account ? 'fields.readOnly' : 'fields.noServer',
        empty: 'fields.empty.body',
        list: 'fields.listLabel',
      }
    : {
        readOnly: account ? 'fields.project.readOnly' : 'fields.noServer',
        empty: 'fields.project.empty',
        list: 'fields.project.listLabel',
      },
);

/** Items per option id, so options in use can't be removed. */
const usage = computed(() => {
  const counts = new Map<string, number>();
  const select = new Map(
    all.value.filter((f) => hasOptions(f.type)).map((f) => [f.key, f] as const),
  );
  for (const item of items.value) {
    const values = (item.custom_fields as Record<string, Record<string, unknown>> | undefined)
      ?.workspace;
    if (!values) continue;
    for (const [key, value] of Object.entries(values)) {
      if (!select.has(key)) continue;
      for (const id of Array.isArray(value) ? value : [value])
        if (typeof id === 'string') counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
});

const dialogOpen = ref(false);
const editing = ref<Field>();
const list = ref<HTMLUListElement>();

function create() {
  editing.value = undefined;
  dialogOpen.value = true;
}

function menu(index: number): MenuItem[] {
  return [
    { id: 'edit', label: t('fields.menu.edit') },
    {
      id: 'up',
      label: t('fields.menu.up'),
      disabled: index === 0,
      keys: [['Alt', '↑']],
      ariaKeys: 'Alt+ArrowUp',
    },
    {
      id: 'down',
      label: t('fields.menu.down'),
      disabled: index === active.value.length - 1,
      keys: [['Alt', '↓']],
      ariaKeys: 'Alt+ArrowDown',
    },
    { id: 'archive', label: t('fields.menu.archive') },
  ];
}

async function onMenu(field: Field, index: number, action: string) {
  if (action === 'edit') {
    editing.value = field;
    dialogOpen.value = true;
  } else if (action === 'up' || action === 'down') {
    await move(index, action === 'up' ? -1 : 1);
  } else if (action === 'archive') {
    await archive(field);
  }
}

function failed(answer: Awaited<ReturnType<typeof submitMutation>>) {
  if (answer.kind === 'applied' || answer.kind === 'proposed') return false;
  toast((answer.kind === 'rejected' && answer.title) || t('fields.saveFailed'), { kind: 'error' });
  return true;
}

/** Moves the field at `from` to index `to` among the active fields, in one step. */
async function moveTo(from: number, to: number) {
  if (!canChange.value) return;
  const ids = reorderedIds(active.value, from, to);
  if (!ids) return;
  const field = active.value[from]!;
  const answer = await submitMutation('reorderFields', {
    project_id: props.projectId,
    field_ids: ids,
  });
  if (failed(answer)) return;
  announce(t('fields.moved', { name: field.name, position: to + 1, count: ids.length }));
  await nextTick();
  list.value?.querySelector<HTMLElement>(`[data-field="${field.id}"]`)?.focus();
}

const move = (index: number, direction: -1 | 1) => moveTo(index, index + direction);

/** A pointer drop: the field goes before `beforeId`, or to the end. */
function onDrop(id: string, drop: DropTarget) {
  const from = active.value.findIndex((f) => f.id === id);
  if (from < 0) return;
  const others = active.value.filter((f) => f.id !== id);
  const to = drop.beforeId ? others.findIndex((f) => f.id === drop.beforeId) : others.length;
  if (to >= 0) void moveTo(from, to);
}

const dragRoot = ref<HTMLElement>();
const drag = useRowDrag({
  root: dragRoot,
  enabled: () => canChange.value,
  blockedMessage: () => undefined,
  onDrop,
});
const draggedField = computed(() =>
  drag.dragging.value ? active.value.find((f) => f.id === drag.dragging.value!.id) : undefined,
);
/** Where the drop line goes: above a row, or below the last one. */
const dropBefore = (field: Field) => drag.target.value?.beforeId === field.id;
function dropAtEnd(field: Field) {
  if (!drag.target.value || drag.target.value.beforeId !== null) return false;
  const others = active.value.filter((f) => f.id !== drag.dragging.value?.id);
  return others.at(-1)?.id === field.id;
}

function onRowKey(event: KeyboardEvent, index: number) {
  if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
  event.preventDefault();
  void move(index, event.key === 'ArrowUp' ? -1 : 1);
}

async function archive(field: Field) {
  const answer = await submitMutation('archiveField', { field_id: field.id });
  if (failed(answer)) return;
  toast(t('fields.archived', { name: field.name }), {
    action: { label: t('fields.undo'), run: () => restore(field) },
  });
}

async function restore(field: Field) {
  const answer = await submitMutation('unarchiveField', { field_id: field.id });
  if (failed(answer)) return;
  announce(t('fields.restored', { name: field.name }));
}

function onSaved(field: { id: string; name: string }) {
  announce(t(editing.value ? 'fields.saved' : 'fields.created', { name: field.name }));
}

const TYPE_ICONS: Record<
  string,
  'calendar' | 'check' | 'link' | 'people' | 'label' | 'layout-list'
> = {
  date: 'calendar',
  checkbox: 'check',
  url: 'link',
  actor: 'people',
  select: 'label',
  multi_select: 'label',
};
</script>

<template>
  <div class="fields-editor">
    <div class="toolbar">
      <MbButton
        v-if="canEdit"
        variant="highlight"
        :unavailable="full || !online"
        :aria-describedby="full || !online ? unavailableId : undefined"
        @click="create"
      >
        <MbIcon name="plus" />
        {{ t('fields.new') }}
      </MbButton>
      <p v-if="canEdit && (full || !online)" :id="unavailableId" class="hint">
        {{ full ? t('fields.full', { max: SCOPE_MAX }) : t('fields.offline') }}
      </p>
      <p v-if="!canEdit" class="hint">{{ t(text.readOnly) }}</p>
    </div>

    <!-- Without a server nothing is known about the fields, so there is no empty state. -->
    <div v-if="active.length === 0 && account" class="empty">
      <p class="empty-title">{{ t('fields.empty.title') }}</p>
      <p v-if="canEdit">{{ t(text.empty) }}</p>
    </div>
    <div
      v-else-if="active.length > 0"
      ref="dragRoot"
      @pointerdown="drag.onPointerdown"
      @dragstart.prevent
    >
      <ul ref="list" class="rows" data-group-key="fields" :aria-label="t(text.list)">
        <li
          v-for="(field, index) in active"
          :key="field.id"
          class="row"
          :class="{
            movable: canChange,
            lifted: drag.dragging.value?.id === field.id,
            'drop-before': dropBefore(field),
            'drop-after': dropAtEnd(field),
          }"
          :data-field="field.id"
          :data-item-id="field.id"
          :tabindex="canChange ? 0 : undefined"
          :aria-keyshortcuts="canChange ? 'Alt+ArrowUp Alt+ArrowDown' : undefined"
          @keydown="onRowKey($event, index)"
        >
          <MbIcon :name="TYPE_ICONS[field.type] ?? 'layout-list'" class="type-icon" />
          <span class="name">{{ field.name }}</span>
          <span class="key" translate="no">{{ field.key }}</span>
          <span class="meta">
            <span>{{ t(`fields.type.${field.type}`) }}</span>
            {{ ' ' }}
            <span v-if="hasOptions(field.type)">{{
              t('fields.optionCount', { count: field.options.length })
            }}</span>
          </span>
          <MbMenuButton
            v-if="canChange"
            class="menu"
            variant="quiet"
            align="end"
            :items="menu(index)"
            @select="onMenu(field, index, $event)"
          >
            <MbIcon name="more" />
            <span class="mb-visually-hidden">{{
              t('fields.menu.label', { name: field.name })
            }}</span>
          </MbMenuButton>
        </li>
      </ul>
      <div
        v-if="drag.dragging.value && draggedField"
        class="drag-ghost"
        aria-hidden="true"
        :style="{
          transform: `translate(${drag.dragging.value.x}px, ${drag.dragging.value.y}px)`,
        }"
      >
        <span class="ghost-card">{{ draggedField.name }}</span>
      </div>
    </div>

    <details v-if="archived.length > 0" class="archived">
      <summary>{{ t('fields.archivedList', { count: archived.length }) }}</summary>
      <ul class="rows">
        <li v-for="field in archived" :key="field.id" class="row">
          <span class="name">{{ field.name }}</span>
          <span class="key" translate="no">{{ field.key }}</span>
          <span class="meta">{{ t(`fields.type.${field.type}`) }}</span>
          <MbButton
            v-if="canChange"
            variant="secondary"
            size="sm"
            :aria-label="t('fields.restoreLabel', { name: field.name })"
            @click="restore(field)"
          >
            {{ t('fields.restore') }}
          </MbButton>
        </li>
      </ul>
    </details>

    <FieldDialog
      v-model:open="dialogOpen"
      :project-id="projectId"
      :field="editing"
      :fields="all"
      :usage="usage"
      @saved="onSaved"
    />
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-end: var(--mb-space-4);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.rows {
  margin: 0;
  padding: 0;
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  list-style: none;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  min-block-size: 2.75rem;
  padding: var(--mb-space-2) var(--mb-space-3);
}

.row {
  position: relative;
}

/* Movable rows are drag handles: no text selection or touch callout while pressing them. */
.row.movable {
  -webkit-touch-callout: none;
  cursor: grab;
  user-select: none;
}

:global(.mb-dragging),
:global(.mb-dragging *) {
  cursor: grabbing !important;
}

/* The lifted row keeps its space as a sunken placeholder. */
.row.lifted {
  outline: 1px dashed var(--mb-color-text-subtle);
  outline-offset: -1px;
  background-color: var(--mb-color-sunken, var(--mb-color-hover));
  color: var(--mb-color-text-muted);
}

/* The drop position: a line between rows. */
.row.drop-before::before,
.row.drop-after::before {
  position: absolute;
  z-index: 3;
  inset-inline: 0;
  block-size: 0.125rem;
  background-color: var(--mb-color-accent);
  content: '';
  pointer-events: none;
}

.row.drop-before::before {
  inset-block-start: -0.0625rem;
}

.row.drop-after::before {
  inset-block-end: -0.0625rem;
}

.drag-ghost {
  position: fixed;
  z-index: 1000;
  inset-block-start: 0;
  inset-inline-start: 0;
  pointer-events: none;
}

.ghost-card {
  display: inline-flex;
  max-inline-size: 22rem;
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-3, var(--mb-shadow-2));
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  transform: translate(0.75rem, -50%) rotate(1deg);
}

@media (prefers-reduced-motion: reduce) {
  .ghost-card {
    transform: translate(0.75rem, -50%);
  }
}

:root[data-motion='reduced'] .ghost-card,
:root[data-motion='off'] .ghost-card {
  transform: translate(0.75rem, -50%);
}

.row + .row {
  border-block-start: 1px solid var(--mb-color-hairline);
}

.row:focus-visible {
  outline: 2px solid var(--mb-color-focus);
  outline-offset: -2px;
}

.type-icon {
  color: var(--mb-color-text-muted);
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

.menu,
.row > .mb-button {
  margin-inline-start: auto;
}

.empty {
  padding-block: var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

.empty p {
  margin: 0;
}

.empty-title {
  font-weight: 600;
  color: var(--mb-color-text);
}

.archived {
  margin-block-start: var(--mb-space-6);
}

.archived summary {
  min-block-size: 1.5rem;
  margin-block-end: var(--mb-space-2);
  cursor: pointer;
}
</style>
