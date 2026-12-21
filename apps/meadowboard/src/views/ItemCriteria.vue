<script setup lang="ts">
import { announce, MbButton, MbIcon, MbIconButton, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, nextTick, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Criterion, type Item } from '../workspace/index.ts';

/**
 * An item's acceptance criteria: what must be true for it to be done. Each is a native checkbox
 * that marks it met, with a button to remove it, and a form adds more. Whoever does the work
 * ticks what it meets; a reviewer checks the list before accepting the item.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const { t } = useI18n();
const engine = useEngine();
const id = useId();

/** At most 50 criteria of at most 500 characters (specs/mutations/addCriterion.md). */
const MAX_CRITERIA = 50;
const MAX_TEXT = 500;

const criteria = computed(() => props.item.criteria ?? []);
const met = computed(() => criteria.value.filter((c) => c.met).length);

const section = ref<HTMLElement>();
const adding = ref(false);
const text = ref('');
const textError = ref<string>();

async function startAdding() {
  adding.value = true;
  text.value = '';
  textError.value = undefined;
  await nextTick();
  section.value?.querySelector<HTMLInputElement>('[data-field="criterion"]')?.focus();
}

async function stopAdding() {
  adding.value = false;
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-criterion-start]')?.focus();
}

async function add() {
  const value = text.value.trim();
  textError.value =
    value.length === 0
      ? t('criteria.error.empty')
      : value.length > MAX_TEXT
        ? t('criteria.error.tooLong', { max: MAX_TEXT })
        : undefined;
  if (textError.value) {
    section.value?.querySelector<HTMLInputElement>('[data-field="criterion"]')?.focus();
    return;
  }
  await engine.mutate('addCriterion', {
    criterion_id: uuidv7(),
    item_id: props.item.id,
    text: value,
  });
  announce(t('criteria.added', { text: value }));
  text.value = '';
  // Stay in the field to add the next one, unless the list is full.
  if (criteria.value.length >= MAX_CRITERIA) await stopAdding();
}

async function toggle(criterion: Criterion, event: Event) {
  const value = (event.target as HTMLInputElement).checked;
  await engine.mutate('updateCriterion', {
    item_id: props.item.id,
    criterion_id: criterion.id,
    fields: { met: value },
  });
}

async function remove(criterion: Criterion) {
  const index = criteria.value.findIndex((c) => c.id === criterion.id);
  await engine.mutate('removeCriterion', { item_id: props.item.id, criterion_id: criterion.id });
  announce(t('criteria.removed', { text: criterion.text }));
  await nextTick();
  // Focus moves to the next criterion's checkbox, or the add button when none is left.
  const boxes = section.value?.querySelectorAll<HTMLElement>('input[type="checkbox"]');
  (
    boxes?.[Math.min(index, boxes.length - 1)] ??
    section.value?.querySelector<HTMLElement>('[data-criterion-start]')
  )?.focus();
}
</script>

<template>
  <section ref="section" class="criteria" :aria-labelledby="`${id}-heading`">
    <div class="head">
      <h2 :id="`${id}-heading`">
        {{ t('criteria.heading') }}
        <span v-if="criteria.length > 0" class="count">{{
          t('criteria.count', { met, total: criteria.length })
        }}</span>
      </h2>
      <MbButton
        v-if="!readOnly && !adding && criteria.length < MAX_CRITERIA"
        variant="quiet"
        data-criterion-start
        @click="startAdding"
      >
        <MbIcon name="plus" />
        {{ t('criteria.add') }}
      </MbButton>
    </div>
    <p v-if="criteria.length === 0 && !adding" class="empty">{{ t('criteria.empty') }}</p>
    <ul v-else-if="criteria.length > 0" class="list">
      <li v-for="criterion in criteria" :key="criterion.id" class="criterion">
        <label class="check">
          <input
            type="checkbox"
            :checked="criterion.met"
            :disabled="readOnly"
            @change="toggle(criterion, $event)"
          />
          <span :class="{ met: criterion.met }">{{ criterion.text }}</span>
        </label>
        <MbIconButton
          v-if="!readOnly"
          icon="close"
          size="sm"
          :label="t('criteria.removeLabel', { text: criterion.text })"
          data-criterion-remove
          @click="remove(criterion)"
        />
      </li>
    </ul>
    <form v-if="!readOnly && adding" class="add" novalidate @submit.prevent="add">
      <MbTextField
        v-model="text"
        :label="t('criteria.field.text')"
        :description="t('criteria.field.textHelp')"
        :error="textError"
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
        data-field="criterion"
      />
      <div class="actions">
        <MbButton type="submit" variant="secondary">{{ t('criteria.add') }}</MbButton>
        <MbButton variant="quiet" @click="stopAdding">{{ t('criteria.done') }}</MbButton>
      </div>
    </form>
  </section>
</template>

<style scoped>
.criteria {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
}

.criteria h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
}

.count {
  margin-inline-start: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: normal;
}

.empty {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.criterion {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--mb-space-2);
  padding-block: var(--mb-space-1);
}

.check {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.check input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.met {
  color: var(--mb-color-text-muted);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.add {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
  max-inline-size: 36rem;
}
</style>
