<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Field } from '../connection/config.ts';
import { useI18n } from '../i18n/index.ts';
import { useActorGroups } from '../views/actors.ts';
import { parseInput, TEXT_MAX, toggleOption, type FieldValue } from './item-fields.ts';

/** One workspace field's value on an item, as a native control of the field's type. */
const props = defineProps<{
  field: Field;
  value: FieldValue | undefined;
  readOnly: boolean;
  controlId: string;
}>();
const emit = defineEmits<{ set: [value: FieldValue] }>();

const { t } = useI18n();
const { groups } = useActorGroups();
const invalid = ref(false);
/** What the person typed while it isn't valid, so a re-render doesn't wipe it. */
const draft = ref<string>();
const errorId = computed(() => `${props.controlId}-error`);

const current = computed(() => props.value ?? null);
const asText = computed(() =>
  typeof current.value === 'string' || typeof current.value === 'number'
    ? String(current.value)
    : '',
);
const known = computed(() => new Set(groups.value.flatMap((g) => g.actors.map((a) => a.id))));

function changed(raw: string) {
  const value = parseInput(props.field, raw);
  invalid.value = value === undefined;
  draft.value = invalid.value ? raw : undefined;
  if (value === undefined || value === current.value) return;
  emit('set', value);
}

function picked(event: Event) {
  const raw = (event.target as HTMLSelectElement).value;
  const value = raw === '' ? null : raw;
  if (value !== current.value) emit('set', value);
}

function toggled(optionId: string, event: Event) {
  emit(
    'set',
    toggleOption(props.field, current.value, optionId, (event.target as HTMLInputElement).checked),
  );
}

const errorText = computed(() =>
  t(
    props.field.type === 'number'
      ? 'item.customFields.invalidNumber'
      : props.field.type === 'url'
        ? 'item.customFields.invalidUrl'
        : props.field.type === 'date'
          ? 'item.fields.invalidDate'
          : 'item.customFields.invalidText',
  ),
);
</script>

<template>
  <div v-if="field.type === 'checkbox'" class="choice">
    <input
      :id="controlId"
      type="checkbox"
      :checked="current === true"
      :disabled="readOnly"
      @change="emit('set', ($event.target as HTMLInputElement).checked)"
    />
    <label :for="controlId">{{ field.name }}</label>
  </div>
  <fieldset v-else-if="field.type === 'multi_select'" class="options">
    <legend>{{ field.name }}</legend>
    <div v-for="option in field.options" :key="option.id" class="choice">
      <input
        :id="`${controlId}-${option.id}`"
        type="checkbox"
        :checked="Array.isArray(current) && current.includes(option.id)"
        :disabled="readOnly"
        @change="toggled(option.id, $event)"
      />
      <label :for="`${controlId}-${option.id}`">
        <span
          class="swatch"
          :style="{ backgroundColor: `var(--mb-label-${option.color})` }"
          aria-hidden="true"
        ></span>
        {{ option.name }}
      </label>
    </div>
  </fieldset>
  <div v-else class="field">
    <label :for="controlId">{{ field.name }}</label>
    <select
      v-if="field.type === 'select'"
      :id="controlId"
      :value="current ?? ''"
      :disabled="readOnly"
      @change="picked"
    >
      <option value="">{{ t('item.customFields.notSet') }}</option>
      <option v-for="option in field.options" :key="option.id" :value="option.id">
        {{ option.name }}
      </option>
    </select>
    <select
      v-else-if="field.type === 'actor'"
      :id="controlId"
      :value="current ?? ''"
      :disabled="readOnly"
      @change="picked"
    >
      <option value="">{{ t('item.customFields.notSet') }}</option>
      <option v-if="typeof current === 'string' && !known.has(current)" :value="current">
        {{ t('item.fields.unknownActor') }}
      </option>
      <template v-for="group in groups" :key="group.kind">
        <optgroup v-if="group.actors.length > 0" :label="t(`item.assigneeGroup.${group.kind}`)">
          <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
            {{ actor.display_name }}
          </option>
        </optgroup>
      </template>
    </select>
    <textarea
      v-else-if="field.type === 'text'"
      :id="controlId"
      :value="draft ?? asText"
      rows="2"
      :maxlength="TEXT_MAX"
      :disabled="readOnly"
      :aria-invalid="invalid || undefined"
      :aria-describedby="invalid ? errorId : undefined"
      @change="changed(($event.target as HTMLTextAreaElement).value)"
    ></textarea>
    <input
      v-else
      :id="controlId"
      :type="field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'"
      :inputmode="field.type === 'number' ? 'decimal' : undefined"
      :value="draft ?? asText"
      :disabled="readOnly"
      :aria-invalid="invalid || undefined"
      :aria-describedby="invalid ? errorId : undefined"
      @change="changed(($event.target as HTMLInputElement).value)"
    />
    <p v-if="invalid" :id="errorId" class="field-error">{{ errorText }}</p>
    <a
      v-if="field.type === 'url' && typeof current === 'string' && !invalid"
      class="open-link"
      :href="current"
      target="_blank"
      rel="noopener noreferrer"
    >
      {{ t('item.fields.openLink', { field: field.name }) }}
    </a>
  </div>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label,
.options legend {
  padding: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.field select,
.field input,
.field textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.field textarea {
  resize: vertical;
}

.field select:focus-visible,
.field input:focus-visible,
.field textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.options {
  margin: 0;
  padding: 0;
  border: 0;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.choice input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.choice label {
  display: inline-flex;
  flex: 1;
  gap: var(--mb-space-2);
  align-items: center;
  min-block-size: var(--mb-control-md);
}

.swatch {
  inline-size: 0.75rem;
  block-size: 0.75rem;
  border-radius: 50%;
  forced-color-adjust: none;
}

.field-error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.open-link {
  align-self: flex-start;
  font-size: var(--mb-font-size-sm);
}
</style>
