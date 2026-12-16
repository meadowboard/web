<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Item } from '../workspace/index.ts';

/**
 * The item's title as the page heading, edited where it is read. At rest it is the heading's
 * text, inside a button that starts editing (click, Enter, Space, or `edit()` for the E
 * shortcut). While editing, a growing field takes its place inside the same heading: Enter and
 * leaving the field save, Escape puts the title back.
 */
const props = withDefaults(
  defineProps<{
    item: Item;
    readOnly?: boolean;
    /** The heading level: 1 on the item's own page, 2 in the panel beside a list. */
    level?: 1 | 2;
  }>(),
  { level: 1 },
);
const { t } = useI18n();
const engine = useEngine();
const id = useId();

/** The createItem and updateItemFields specs allow 1–500 characters after trimming. */
const MAX_TITLE = 500;

const editing = ref(false);
const draft = ref('');
const error = ref<string>();
const field = ref<HTMLTextAreaElement>();
const button = ref<HTMLButtonElement>();

/** Starts editing with the cursor at the end of the title. */
async function edit() {
  if (props.readOnly) return;
  if (!editing.value) {
    draft.value = props.item.title;
    error.value = undefined;
    editing.value = true;
  }
  await nextTick();
  const el = field.value;
  if (!el) return;
  fit();
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
}
defineExpose({ edit });

/** Grows the field to fit its text, so a long title wraps instead of scrolling. */
function fit() {
  const el = field.value;
  if (!el) return;
  // A title is one line of text: a pasted line break becomes a space.
  if (el.value.includes('\n')) draft.value = el.value.replace(/\s*\n\s*/g, ' ');
  el.style.blockSize = 'auto';
  el.style.blockSize = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
watch(draft, () => nextTick(fit), { flush: 'post' });
onMounted(() => window.addEventListener('resize', fit));
onBeforeUnmount(() => window.removeEventListener('resize', fit));

// Another item (J, K, the pager) drops an edit that was not saved.
watch(
  () => props.item.id,
  () => {
    editing.value = false;
    error.value = undefined;
  },
);

/** Sends the confirmed version, so the server can detect a conflicting change. */
function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

/** Saves the title. Returns whether editing ended. */
async function save(): Promise<boolean> {
  if (!editing.value) return true;
  const title = draft.value.trim();
  error.value =
    title.length === 0
      ? t('item.error.titleRequired')
      : title.length > MAX_TITLE
        ? t('item.error.titleTooLong', { max: MAX_TITLE })
        : undefined;
  if (error.value) return false;
  editing.value = false;
  if (title === props.item.title) return true;
  await engine.mutate('updateItemFields', { item_id: props.item.id, fields: { title } }, base());
  announce(t('item.titleSaved'));
  return true;
}

async function onEnter() {
  if (await save()) {
    await nextTick();
    button.value?.focus();
  } else field.value?.focus();
}

async function cancel() {
  editing.value = false;
  error.value = undefined;
  await nextTick();
  button.value?.focus();
}

/** Leaving the field saves; a title that cannot be saved stays open with its error. */
function onBlur() {
  void save();
}
</script>

<template>
  <div class="item-title" :class="{ invalid: error }">
    <!-- The heading names the page, and the route focuses it on arrival. -->
    <component :is="`h${level}`" class="title-heading" tabindex="-1">
      <template v-if="editing">
        <label :for="`${id}-field`" class="mb-visually-hidden">{{ t('item.field.title') }}</label>
        <textarea
          :id="`${id}-field`"
          ref="field"
          v-model="draft"
          class="field"
          data-editing="title"
          rows="1"
          required
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="done"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="error ? `${id}-error` : undefined"
          @input="fit"
          @keydown.enter.exact.prevent="onEnter"
          @keydown.esc.stop.prevent="cancel"
          @blur="onBlur"
        ></textarea>
      </template>
      <button
        v-else-if="!readOnly"
        ref="button"
        type="button"
        class="text"
        :aria-describedby="`${id}-hint`"
        @click="edit"
      >
        {{ item.title }}
      </button>
      <template v-else>{{ item.title }}</template>
    </component>
    <span :id="`${id}-hint`" hidden>{{ t('item.title.editHint') }}</span>
    <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>
  </div>
</template>

<style scoped>
.item-title {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  /* Set here, so the touch-screen rule that keeps fields at 16px or more (1em) keeps this size. */
  font-size: var(--mb-font-size-xl);
}

.title-heading {
  margin: 0;
  font-size: 1em;
  font-weight: 600;
  line-height: var(--mb-line-height-xl);
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.title-heading:focus {
  outline: none;
}

.title-heading:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
  border-radius: var(--mb-radius-xs);
}

/*
 * At rest the title reads as text. The button and the field share one box (the same padding,
 * pulled back by the same margin), so starting to edit moves no letter.
 */
.text,
.field {
  box-sizing: border-box;
  display: block;
  inline-size: calc(100% + 2 * var(--mb-space-2));
  margin: 0;
  margin-inline: calc(-1 * var(--mb-space-2));
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-md);
  color: var(--mb-color-text);
  font: inherit;
  letter-spacing: inherit;
  line-height: inherit;
  text-align: start;
  overflow-wrap: anywhere;
}

.text {
  background: none;
  cursor: text;
  user-select: text;
  -webkit-tap-highlight-color: transparent;
}

@media (hover: hover) {
  .text:hover {
    background-color: var(--mb-color-hover);
  }
}

.text:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.field {
  min-block-size: var(--mb-control-md);
  overflow: hidden;
  border-color: var(--mb-color-border);
  background-color: var(--mb-color-raised);
  resize: none;
}

.field:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.invalid .field {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

@media (forced-colors: active) {
  .field {
    border-color: FieldText;
  }

  .invalid .field {
    border-color: Mark;
  }
}
</style>
