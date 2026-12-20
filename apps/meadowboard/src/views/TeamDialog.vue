<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type LabelColor, type Team } from '../workspace/index.ts';
import { isOneEmoji } from './emoji.ts';
import { suggestKey, TEAM_COLORS, TEAM_KEY } from './teams.ts';

/** Creates a team, or edits `team` when given. Its key is set once and never changes. */
const props = defineProps<{ team?: Team; teams: Team[] }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ created: [key: string] }>();

const { t } = useI18n();
const engine = useEngine();

/** The createTeam spec allows 1–100 characters. */
const MAX_NAME = 100;

const name = ref('');
const key = ref('');
/** Until the key is typed, it follows the name. */
const keyEdited = ref(false);
const color = ref<LabelColor>('gray');
/** One emoji shown next to the team's name, or empty for none. */
const icon = ref('');
const nameError = ref<string>();
const iconError = ref<string>();
const keyError = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();
const colorName = useId();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = props.team?.name ?? '';
  key.value = props.team?.key ?? '';
  keyEdited.value = false;
  color.value = props.team?.color_token ?? 'gray';
  icon.value = props.team?.icon ?? '';
  nameError.value = keyError.value = iconError.value = undefined;
});

watch(name, (value) => {
  if (!props.team && !keyEdited.value) key.value = suggestKey(value);
});

function onKeyInput(value: string) {
  keyEdited.value = true;
  key.value = value.toUpperCase();
}

async function submit() {
  const newName = name.value.trim();
  nameError.value =
    newName.length === 0
      ? t('teamDialog.error.nameRequired')
      : newName.length > MAX_NAME
        ? t('teamDialog.error.nameTooLong', { max: MAX_NAME })
        : undefined;
  const newKey = key.value.trim();
  keyError.value = props.team
    ? undefined
    : !TEAM_KEY.test(newKey)
      ? t('teamDialog.error.keyInvalid')
      : props.teams.some((other) => other.key === newKey)
        ? t('teamDialog.error.keyTaken', { key: newKey })
        : undefined;
  const newIcon = icon.value.trim();
  iconError.value = newIcon && !isOneEmoji(newIcon) ? t('teamDialog.error.iconInvalid') : undefined;
  if (nameError.value || keyError.value || iconError.value) {
    const inputs = form.value?.querySelectorAll<HTMLInputElement>('input:not([type="radio"])');
    (nameError.value
      ? inputs?.[0]
      : keyError.value
        ? inputs?.[1]
        : inputs?.[inputs.length - 1]
    )?.focus();
    return;
  }
  if (props.team) {
    const fields: Record<string, unknown> = {};
    if (newName !== props.team.name) fields.name = newName;
    if (color.value !== (props.team.color_token ?? 'gray')) fields.color_token = color.value;
    if (newIcon !== (props.team.icon ?? '')) fields.icon = newIcon || null;
    if (Object.keys(fields).length > 0) {
      await engine.mutate('updateTeam', { team_id: props.team.id, fields });
    }
    announce(t('teamDialog.saved', { name: newName }));
  } else {
    await engine.mutate('createTeam', {
      team_id: uuidv7(),
      key: newKey,
      name: newName,
      color_token: color.value,
      ...(newIcon ? { icon: newIcon } : {}),
    });
    announce(t('teamDialog.created', { name: newName }));
    emit('created', newKey);
  }
  open.value = false;
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="team ? t('teamDialog.editTitle', { name: team.name }) : t('teamDialog.newTitle')"
    :close-label="t('teamDialog.close')"
  >
    <form :id="formId" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('teamDialog.field.name')"
        :description="t('teamDialog.field.nameHelp')"
        :error="nameError"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <MbTextField
        v-if="!team"
        :model-value="key"
        :label="t('teamDialog.field.key')"
        :description="t('teamDialog.field.keyHelp')"
        :error="keyError"
        required
        autocomplete="off"
        @update:model-value="onKeyInput"
        autocapitalize="characters"
        enterkeyhint="done"
      />
      <fieldset class="colors">
        <legend>{{ t('teamDialog.field.color') }}</legend>
        <label v-for="option in TEAM_COLORS" :key="option" class="color">
          <input v-model="color" type="radio" :name="colorName" :value="option" />
          <span
            class="swatch"
            :style="{ backgroundColor: `var(--mb-label-${option})` }"
            aria-hidden="true"
          ></span>
          {{ t(`labels.color.${option}`) }}
        </label>
      </fieldset>
      <MbTextField
        v-model="icon"
        class="icon"
        :label="t('teamDialog.field.icon')"
        :description="t('teamDialog.field.iconHelp')"
        :error="iconError"
        autocomplete="off"
        spellcheck="false"
        autocapitalize="off"
        enterkeyhint="done"
        data-team-icon
      />
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('teamDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{
        team ? t('teamDialog.save') : t('teamDialog.create')
      }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.colors {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: 0;
  padding: 0;
  border: 0;
}

.colors legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.color {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  cursor: pointer;
}

.color input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.swatch {
  flex: none;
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
