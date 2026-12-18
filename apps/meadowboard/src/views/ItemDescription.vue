<script setup lang="ts">
import { announce, MbButton, MbTabs } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { useEngine, useServerEvents, type Item } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { useShortcutScope } from './shortcut-scope.ts';

/**
 * The item's description, read as rendered Markdown. "Edit description" (or "Add a description"
 * when there is none, or Ctrl/⌘+Shift+E) opens the editor in its place: Write and Preview tabs,
 * Save (also Ctrl/⌘+Enter) and Cancel (also Escape). When someone else changes the description
 * while it is being edited, a line above the editor says who, with "Show their version".
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const { t } = useI18n();
const engine = useEngine();
const id = useId();
const { byId: actorById } = useActorGroups();

const saved = computed(() => (typeof props.item.body_md === 'string' ? props.item.body_md : ''));
const editing = ref(false);
const draft = ref('');
const tab = ref('write');
const tabs = computed(() => [
  { id: 'write', label: t('item.description.write') },
  { id: 'preview', label: t('item.description.preview') },
]);
const field = ref<HTMLTextAreaElement>();
const opener = ref<HTMLElement>();
const focusOpener = () => opener.value?.querySelector('button')?.focus();

/** Who changed the description while it was being edited, by the latest change. */
const editedMeanwhile = ref<{ name: string }>();
const showTheirs = ref(false);
let lastActorId: string | undefined;
// The view updates before the events are reported, and the watch below runs after both.
useServerEvents(
  (event) => event.subject.kind === 'item' && event.subject.id === props.item.id && !event.own,
  (events) => {
    lastActorId = events.at(-1)?.actor.id;
  },
);
watch(saved, (now, before) => {
  if (!editing.value || now === before) return;
  const name =
    (lastActorId && actorById.value.get(lastActorId)?.display_name) || t('activity.someone');
  editedMeanwhile.value = { name };
  announce(t('item.description.editedMeanwhile', { name }));
});

async function edit() {
  if (props.readOnly) return;
  if (!editing.value) {
    draft.value = saved.value;
    tab.value = 'write';
    editedMeanwhile.value = undefined;
    showTheirs.value = false;
    editing.value = true;
  }
  await nextTick();
  field.value?.focus();
}
defineExpose({ edit });

// Another item (J, K, the pager) closes an edit that was not saved.
watch(
  () => props.item.id,
  () => {
    editing.value = false;
  },
);

async function close() {
  editing.value = false;
  await nextTick();
  focusOpener();
}

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

async function save() {
  const body = draft.value;
  const unchanged = body === saved.value;
  await close();
  if (unchanged) return;
  await engine.mutate(
    'updateItemFields',
    { item_id: props.item.id, fields: { body_md: body } },
    base(),
  );
  announce(t('item.descriptionSaved'));
}

/** Escape cancels only when nothing was typed, so a stray key never throws text away. */
function onEscape(event: KeyboardEvent) {
  if (draft.value !== saved.value) return;
  event.preventDefault();
  event.stopPropagation();
  void close();
}

const inScope = useShortcutScope();

/** Ctrl/⌘+Shift+E edits the description from anywhere on the page but a field or a dialog. */
function onKeydown(event: KeyboardEvent) {
  if (!inScope(event)) return;
  if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
  if (!event.shiftKey || event.key.toLowerCase() !== 'e' || props.readOnly) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  event.preventDefault();
  void edit();
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
</script>

<template>
  <section class="item-description" :aria-labelledby="`${id}-heading`">
    <h2 :id="`${id}-heading`" class="mb-visually-hidden">{{ t('item.field.description') }}</h2>
    <form v-if="editing" class="editor" novalidate @submit.prevent="save">
      <div v-if="editedMeanwhile" class="meanwhile">
        <p>{{ t('item.description.editedMeanwhile', { name: editedMeanwhile.name }) }}</p>
        <MbButton
          variant="quiet"
          size="sm"
          :aria-expanded="showTheirs ? 'true' : 'false'"
          :aria-controls="`${id}-theirs`"
          @click="showTheirs = !showTheirs"
          >{{ t('item.description.showTheirs') }}</MbButton
        >
      </div>
      <div v-if="editedMeanwhile" v-show="showTheirs" :id="`${id}-theirs`" class="theirs">
        <MarkdownView v-if="saved.trim()" class="prose" :source="saved" />
        <p v-else class="help">{{ t('item.description.theirsEmpty') }}</p>
      </div>
      <MbTabs v-model="tab" :tabs="tabs" :label="t('item.field.description')">
        <template #write>
          <label :for="`${id}-body`" class="mb-visually-hidden">{{
            t('item.field.description')
          }}</label>
          <textarea
            :id="`${id}-body`"
            ref="field"
            v-model="draft"
            data-editing="body_md"
            rows="8"
            autocapitalize="sentences"
            maxlength="100000"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            :aria-describedby="`${id}-help`"
            @keydown.enter.ctrl.prevent="save"
            @keydown.enter.meta.prevent="save"
            @keydown.esc="onEscape"
          ></textarea>
          <p :id="`${id}-help`" class="help">{{ t('item.description.help') }}</p>
        </template>
        <template #preview>
          <MarkdownView v-if="draft.trim()" class="prose" :source="draft" />
          <p v-else class="help">{{ t('item.description.empty') }}</p>
        </template>
      </MbTabs>
      <div class="actions">
        <MbButton type="submit">{{ t('item.saveDescription') }}</MbButton>
        <MbButton variant="quiet" @click="close">{{ t('item.description.cancel') }}</MbButton>
      </div>
    </form>
    <template v-else>
      <MarkdownView v-if="saved.trim()" class="prose" :source="saved" />
      <p v-else-if="readOnly" class="none">{{ t('item.description.none') }}</p>
      <div v-if="!readOnly" ref="opener" class="open">
        <MbButton
          variant="quiet"
          size="sm"
          aria-keyshortcuts="Control+Shift+E Meta+Shift+E"
          @click="edit"
          >{{ t(saved.trim() ? 'item.description.edit' : 'item.description.add') }}</MbButton
        >
      </div>
    </template>
  </section>
</template>

<style scoped>
.meanwhile {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-hover);
  font-size: var(--mb-font-size-sm);
}

.meanwhile p {
  margin: 0;
}

.theirs {
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-sm);
}

.item-description {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
}

.prose {
  font-size: var(--mb-font-size-md);
}

.none {
  margin: 0;
  color: var(--mb-color-text-subtle);
}

.open {
  display: flex;
}

/* The quiet button's text lines up with the text above and below it. */
.open :deep(.mb-button) {
  margin-inline-start: -0.625rem;
}

.editor {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  max-block-size: 60dvh;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  line-height: 1.6;
  resize: vertical;
}

textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.help {
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}
</style>
