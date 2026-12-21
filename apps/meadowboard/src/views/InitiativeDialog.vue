<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import {
  createInitiative,
  INITIATIVE_STATUSES,
  MAX_INITIATIVE_DESCRIPTION,
  MAX_INITIATIVE_NAME,
  type Initiative,
  type InitiativeStatus,
} from '../connection/initiatives.ts';
import { useI18n } from '../i18n/index.ts';
import { useActorGroups } from './actors.ts';

/** Creates an initiative: a workspace-wide goal that groups projects. */
const props = defineProps<{ initiatives: Initiative[] }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ created: [id: string] }>();

const { t } = useI18n();
const id = useId();
const { groups } = useActorGroups();
/** People and agents can lead an initiative; apps can't. */
const leadGroups = computed(() => groups.value.filter((group) => group.kind !== 'app'));

const name = ref('');
const description = ref('');
const status = ref<InitiativeStatus>('planned');
const lead = ref('');
const target = ref('');
const nameError = ref<string>();
const problem = ref<string>();
const saving = ref(false);
const form = ref<HTMLFormElement>();

watch(open, (isOpen) => {
  if (!isOpen) return;
  name.value = description.value = lead.value = target.value = '';
  status.value = 'planned';
  nameError.value = problem.value = undefined;
});

const REASONS: Record<string, string> = {
  'initiative.name_taken': 'initiativeDialog.error.nameTaken',
  'initiative.limit_reached': 'initiativeDialog.error.limit',
  'initiative.lead_not_member': 'initiativeDialog.error.lead',
  'problem.unreachable': 'initiativeDialog.error.unreachable',
};

async function submit() {
  if (saving.value) return;
  const newName = name.value.trim();
  const taken = props.initiatives.some(
    (other) => other.name.toLocaleLowerCase() === newName.toLocaleLowerCase(),
  );
  nameError.value =
    newName.length === 0
      ? t('initiativeDialog.error.nameRequired')
      : newName.length > MAX_INITIATIVE_NAME
        ? t('initiativeDialog.error.nameTooLong', { max: MAX_INITIATIVE_NAME })
        : taken
          ? t('initiativeDialog.error.nameTaken')
          : undefined;
  if (nameError.value) {
    form.value?.querySelector<HTMLInputElement>('[data-initiative-name]')?.focus();
    return;
  }
  saving.value = true;
  problem.value = undefined;
  const result = await createInitiative({
    name: newName,
    descriptionMd: description.value.trim(),
    status: status.value,
    leadActorId: lead.value || null,
    targetOn: target.value || null,
  });
  saving.value = false;
  if (result.kind === 'rejected') {
    const key = REASONS[result.reasonKey] ?? 'initiativeDialog.error.failed';
    if (result.reasonKey === 'initiative.name_taken') {
      nameError.value = t(key);
      form.value?.querySelector<HTMLInputElement>('[data-initiative-name]')?.focus();
    } else problem.value = t(key);
    return;
  }
  announce(t('initiativeDialog.created', { name: newName }));
  open.value = false;
  emit('created', result.id);
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('initiativeDialog.title')"
    :close-label="t('initiativeDialog.close')"
  >
    <form :id="`${id}-form`" ref="form" class="fields" novalidate @submit.prevent="submit">
      <MbTextField
        v-model="name"
        :label="t('initiativeDialog.field.name')"
        :description="t('initiativeDialog.field.nameHelp')"
        :error="nameError"
        :maxlength="MAX_INITIATIVE_NAME"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="next"
        data-initiative-name
      />
      <div class="field">
        <label :for="`${id}-description`">{{ t('initiativeDialog.field.description') }}</label>
        <textarea
          :id="`${id}-description`"
          v-model="description"
          rows="4"
          :maxlength="MAX_INITIATIVE_DESCRIPTION"
          :aria-describedby="`${id}-description-help`"
          data-initiative-description
        ></textarea>
        <p :id="`${id}-description-help`" class="hint">
          {{ t('initiativeDialog.field.descriptionHelp') }}
        </p>
      </div>
      <div class="row">
        <div class="field">
          <label :for="`${id}-status`">{{ t('initiativeDialog.field.status') }}</label>
          <select :id="`${id}-status`" v-model="status" data-initiative-status>
            <option v-for="option in INITIATIVE_STATUSES" :key="option" :value="option">
              {{ t(`initiatives.status.${option}`) }}
            </option>
          </select>
        </div>
        <div class="field">
          <label :for="`${id}-lead`">{{ t('initiativeDialog.field.lead') }}</label>
          <select :id="`${id}-lead`" v-model="lead" data-initiative-lead>
            <option value="">{{ t('initiativeDialog.field.noLead') }}</option>
            <optgroup
              v-for="group in leadGroups"
              :key="group.kind"
              :label="t(`initiativeDialog.field.leadGroup.${group.kind}`)"
            >
              <option v-for="actor in group.actors" :key="actor.id" :value="actor.id">
                {{ actor.display_name }}
              </option>
            </optgroup>
          </select>
        </div>
      </div>
      <MbTextField
        v-model="target"
        type="date"
        :label="t('initiativeDialog.field.target')"
        :description="t('initiativeDialog.field.targetHelp')"
        data-initiative-target
      />
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{
        t('initiativeDialog.cancel')
      }}</MbButton>
      <MbButton type="submit" :form="`${id}-form`" :disabled="saving">{{
        t('initiativeDialog.create')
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

.row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
  gap: var(--mb-space-4);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: 5rem;
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font-size: max(1rem, 16px);
  resize: vertical;
}

textarea:focus-visible,
select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
}
</style>
