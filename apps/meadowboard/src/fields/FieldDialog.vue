<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIconButton, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, nextTick, ref, useId, watch } from 'vue';
import {
  FIELD_COLORS,
  type Field,
  type FieldColor,
  type FieldOption,
  type FieldType,
} from '../connection/config.ts';
import { submitMutation } from '../connection/mutation.ts';
import { useI18n } from '../i18n/index.ts';
import {
  checkOptions,
  deriveKey,
  FIELD_TYPES,
  hasOptions,
  KEY_PATTERN,
  keyTaken,
  NAME_MAX,
  OPTIONS_MAX,
} from './fields.ts';

/**
 * Creates a field in the scope `projectId` (workspace-wide when null), or edits `field`. `fields`
 * are every field the workspace has, for the key check; `usage` counts items per option id.
 */
const props = defineProps<{
  projectId: string | null;
  field?: Field;
  fields: readonly Field[];
  usage?: ReadonlyMap<string, number>;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ saved: [field: { id: string; name: string }] }>();

const { t, has } = useI18n();
const id = useId();
const name = ref('');
const key = ref('');
const keyEdited = ref(false);
const type = ref<FieldType>('text');
const options = ref<FieldOption[]>([]);
const submitted = ref(false);
const busy = ref(false);
const serverError = ref<string>();
const keyServerError = ref<string>();
const form = ref<HTMLFormElement>();
const optionList = ref<HTMLUListElement>();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.field?.name ?? '';
  key.value = props.field?.key ?? '';
  keyEdited.value = false;
  type.value = props.field?.type ?? 'text';
  options.value = (props.field?.options ?? []).map((o) => ({ ...o }));
  submitted.value = false;
  serverError.value = undefined;
  keyServerError.value = undefined;
});

watch(name, (value) => {
  if (!props.field && !keyEdited.value) key.value = deriveKey(value);
});
watch(type, (value) => {
  if (hasOptions(value) && options.value.length === 0) addOption(false);
});

const nameError = computed(() => {
  const value = name.value.trim();
  if (!submitted.value) return undefined;
  if (!value) return t('fields.error.nameRequired');
  if (value.length > NAME_MAX) return t('fields.error.nameTooLong', { max: NAME_MAX });
  return undefined;
});
const keyError = computed(() => {
  if (props.field) return undefined;
  if (keyServerError.value) return keyServerError.value;
  if (!key.value) return submitted.value ? t('fields.error.keyRequired') : undefined;
  if (!KEY_PATTERN.test(key.value)) return t('fields.error.keyFormat');
  if (keyTaken(key.value, props.projectId, props.fields))
    return t('fields.error.keyTaken', { key: key.value });
  return undefined;
});
const optionProblems = computed(() =>
  hasOptions(type.value)
    ? new Map(checkOptions(options.value).map((p) => [p.id, p.key]))
    : new Map(),
);
const optionsError = computed(() =>
  submitted.value && hasOptions(type.value) && options.value.length === 0
    ? t('fields.error.optionsRequired')
    : undefined,
);

function addOption(focus = true) {
  if (options.value.length >= OPTIONS_MAX) return;
  const color = FIELD_COLORS[options.value.length % FIELD_COLORS.length]!;
  options.value = [...options.value, { id: uuidv7(), name: '', color }];
  if (focus)
    void nextTick(() => {
      const inputs = optionList.value?.querySelectorAll<HTMLInputElement>('input[type="text"]');
      inputs?.[inputs.length - 1]?.focus();
    });
}
function moveOption(index: number, direction: -1 | 1) {
  const other = index + direction;
  if (other < 0 || other >= options.value.length) return;
  const next = [...options.value];
  [next[index], next[other]] = [next[other]!, next[index]!];
  options.value = next;
  announce(
    t('fields.option.moved', {
      name: next[other]!.name || t('fields.option.unnamed'),
      position: other + 1,
      count: next.length,
    }),
  );
  void nextTick(() => {
    const row = optionList.value?.children[other];
    const button = row?.querySelector<HTMLButtonElement>(
      direction < 0 ? '[data-move="up"]' : '[data-move="down"]',
    );
    (button && !button.disabled
      ? button
      : row?.querySelector<HTMLInputElement>('input[type="text"]')
    )?.focus();
  });
}
function removeOption(index: number) {
  const option = options.value[index]!;
  if ((props.usage?.get(option.id) ?? 0) > 0) return;
  options.value = options.value.filter((_, i) => i !== index);
  announce(t('fields.option.removed', { name: option.name || t('fields.option.unnamed') }));
  void nextTick(() => {
    const rows = optionList.value?.querySelectorAll<HTMLInputElement>('input[type="text"]');
    (rows?.[Math.min(index, (rows?.length ?? 1) - 1)] ?? undefined)?.focus();
  });
}
function setColor(index: number, color: FieldColor) {
  options.value = options.value.map((o, i) => (i === index ? { ...o, color } : o));
}

async function submit() {
  submitted.value = true;
  serverError.value = undefined;
  keyServerError.value = undefined;
  await nextTick();
  if (nameError.value || keyError.value || optionsError.value || optionProblems.value.size > 0) {
    form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  const cleanOptions = options.value.map((o) => ({ ...o, name: o.name.trim() }));
  const newName = name.value.trim();
  busy.value = true;
  const fieldId = props.field?.id ?? uuidv7();
  const answer = props.field
    ? await submitMutation('updateField', {
        field_id: fieldId,
        fields: {
          ...(newName !== props.field.name ? { name: newName } : {}),
          ...(hasOptions(type.value) &&
          JSON.stringify(cleanOptions) !== JSON.stringify(props.field.options)
            ? { options: cleanOptions }
            : {}),
        },
      })
    : await submitMutation('createField', {
        field_id: fieldId,
        project_id: props.projectId,
        key: key.value,
        name: newName,
        type: type.value,
        ...(hasOptions(type.value) ? { options: cleanOptions } : {}),
      });
  busy.value = false;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    open.value = false;
    emit('saved', { id: fieldId, name: newName });
    return;
  }
  const reason =
    answer.kind === 'rejected' || answer.kind === 'conflict' ? answer.reasonKey : undefined;
  const text =
    (answer.kind === 'rejected' && answer.title) ||
    (reason && has(`reason.${reason}`) ? t(`reason.${reason}`) : t('fields.saveFailed'));
  if (reason === 'field.key_taken') {
    keyServerError.value = text;
    await nextTick();
    form.value?.querySelector<HTMLElement>(`#${CSS.escape(`${id}-key`)}`)?.focus();
  } else {
    serverError.value = text;
  }
}

const title = computed(() =>
  props.field
    ? t('fields.dialog.editTitle', { name: props.field.name })
    : t('fields.dialog.newTitle'),
);
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="title"
    :close-label="t('fields.close')"
    class="field-dialog"
  >
    <form :id="`${id}-form`" ref="form" class="form" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('fields.dialog.name')"
        :error="nameError"
        :maxlength="NAME_MAX"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <div v-if="!field" class="key">
        <label :for="`${id}-key`">{{ t('fields.dialog.key') }}</label>
        <p :id="`${id}-key-hint`" class="hint">{{ t('fields.dialog.keyHint') }}</p>
        <input
          :id="`${id}-key`"
          v-model="key"
          class="input mono"
          type="text"
          autocomplete="off"
          spellcheck="false"
          :maxlength="32"
          :aria-invalid="keyError ? 'true' : undefined"
          :aria-describedby="`${id}-key-hint${keyError ? ` ${id}-key-error` : ''}`"
          @input="keyEdited = true"
        />
        <p v-if="keyError" :id="`${id}-key-error`" class="error">{{ keyError }}</p>
      </div>
      <dl v-else class="fixed">
        <div>
          <dt>{{ t('fields.dialog.key') }}</dt>
          <dd>
            <span class="mono" translate="no">{{ field.key }}</span>
            <span class="hint">{{ t('fields.dialog.fixed') }}</span>
          </dd>
        </div>
        <div>
          <dt>{{ t('fields.dialog.type') }}</dt>
          <dd>
            {{ t(`fields.type.${field.type}`) }}
            <span class="hint">{{ t('fields.dialog.fixed') }}</span>
          </dd>
        </div>
      </dl>
      <fieldset v-if="!field" class="types">
        <legend>{{ t('fields.dialog.type') }}</legend>
        <label v-for="option in FIELD_TYPES" :key="option" class="type">
          <input v-model="type" type="radio" :name="`${id}-type`" :value="option" />
          <span>
            <span class="type-name">{{ t(`fields.type.${option}`) }}</span>
            <span class="hint">{{ t(`fields.typeHint.${option}`) }}</span>
          </span>
        </label>
      </fieldset>
      <fieldset v-if="hasOptions(type)" class="options">
        <legend>{{ t('fields.dialog.options') }}</legend>
        <p v-if="optionsError" class="error">{{ optionsError }}</p>
        <ul ref="optionList">
          <li v-for="(option, index) in options" :key="option.id" class="option">
            <select
              class="color"
              :value="option.color"
              :aria-label="
                t('fields.option.color', { name: option.name || t('fields.option.unnamed') })
              "
              @change="setColor(index, ($event.target as HTMLSelectElement).value as FieldColor)"
            >
              <option v-for="color in FIELD_COLORS" :key="color" :value="color">
                {{ t(`labels.color.${color}`) }}
              </option>
            </select>
            <span
              class="swatch"
              :style="{ backgroundColor: `var(--mb-label-${option.color})` }"
              aria-hidden="true"
            ></span>
            <input
              v-model="option.name"
              class="input"
              type="text"
              :maxlength="NAME_MAX"
              :aria-label="t('fields.option.name', { position: index + 1 })"
              :aria-invalid="submitted && optionProblems.has(option.id) ? 'true' : undefined"
              :aria-describedby="
                submitted && optionProblems.has(option.id)
                  ? `${id}-option-${option.id}`
                  : (usage?.get(option.id) ?? 0) > 0
                    ? `${id}-used-${option.id}`
                    : undefined
              "
              @keydown.enter.prevent="addOption()"
            />
            <MbIconButton
              icon="arrow-up"
              size="sm"
              data-move="up"
              :label="t('fields.option.up', { name: option.name || t('fields.option.unnamed') })"
              :disabled="index === 0"
              @click="moveOption(index, -1)"
            />
            <MbIconButton
              icon="arrow-down"
              size="sm"
              data-move="down"
              :label="t('fields.option.down', { name: option.name || t('fields.option.unnamed') })"
              :disabled="index === options.length - 1"
              @click="moveOption(index, 1)"
            />
            <MbIconButton
              icon="close"
              size="sm"
              :label="
                t('fields.option.remove', { name: option.name || t('fields.option.unnamed') })
              "
              :unavailable="(usage?.get(option.id) ?? 0) > 0"
              @click="removeOption(index)"
            />
            <p
              v-if="submitted && optionProblems.has(option.id)"
              :id="`${id}-option-${option.id}`"
              class="error option-note"
            >
              {{ t(optionProblems.get(option.id)!) }}
            </p>
            <p
              v-else-if="(usage?.get(option.id) ?? 0) > 0"
              :id="`${id}-used-${option.id}`"
              class="hint option-note"
            >
              {{ t('fields.option.inUse', { count: usage!.get(option.id)! }) }}
            </p>
          </li>
        </ul>
        <MbButton
          variant="secondary"
          type="button"
          :unavailable="options.length >= OPTIONS_MAX"
          @click="addOption()"
        >
          {{ t('fields.option.add') }}
        </MbButton>
      </fieldset>
      <p v-if="serverError" class="error" role="alert">{{ serverError }}</p>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('fields.cancel') }}</MbButton>
      <MbButton type="submit" :form="`${id}-form`" :busy="busy">{{
        field ? t('fields.save') : t('fields.create')
      }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
  max-inline-size: 34rem;
}

.key,
.fixed > div {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.key label,
legend,
dt {
  padding: 0;
  font-weight: 600;
  font-size: var(--mb-font-size-sm);
}

.fixed {
  display: grid;
  gap: var(--mb-space-3);
  margin: 0;
}

dd {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-2);
  margin: 0;
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mono {
  font-family: var(--mb-font-mono);
}

.input {
  box-sizing: border-box;
  min-inline-size: 0;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.input[aria-invalid='true'] {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

.types {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
  gap: var(--mb-space-2) var(--mb-space-4);
}

.types legend {
  margin-block-end: var(--mb-space-2);
}

.type {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
}

.type input {
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.type > span {
  display: flex;
  flex-direction: column;
}

.type-name {
  font-weight: 550;
}

.options ul {
  display: grid;
  gap: var(--mb-space-2);
  margin: var(--mb-space-2) 0 var(--mb-space-3);
  padding: 0;
  list-style: none;
}

.option {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-2);
}

.option-note {
  grid-column: 3 / -1;
}

.color {
  min-block-size: var(--mb-control-md);
  max-inline-size: 7rem;
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
}

.swatch {
  inline-size: 0.875rem;
  block-size: 0.875rem;
  border-radius: 50%;
}

@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
  }
}
</style>
