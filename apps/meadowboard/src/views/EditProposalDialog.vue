<script setup lang="ts">
import { MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Item, type Proposal, type Status } from '../workspace/index.ts';
import { statusName } from './status-name.ts';

/**
 * Lets the reviewer change a proposal before approving it: the title of a new or renamed item,
 * or the status a status change sets. Emits the edited args; the caller approves with them.
 */
const props = defineProps<{ proposal: Proposal; change: string }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ approve: [args: Record<string, unknown>] }>();

const i18n = useI18n();
const { t } = i18n;
const MAX_TITLE = 500;
const statuses = useRecords<Status>('status');
const items = useRecords<Item>('item');

const args = computed(() => props.proposal.mutation.args as Record<string, unknown>);
const fields = computed(() => (args.value.fields ?? {}) as Record<string, unknown>);
/** The proposed title, when the proposal sets one. */
const proposedTitle = computed(() => {
  const { name } = props.proposal.mutation;
  if (name === 'createItem' && typeof args.value.title === 'string') return args.value.title;
  if (name === 'updateItemFields' && typeof fields.value.title === 'string')
    return fields.value.title;
  return undefined;
});
/** The statuses to choose from, for a status change: those of the item's project. */
const statusChoices = computed(() => {
  if (props.proposal.mutation.name !== 'setStatus') return [];
  const item = items.value.find((i) => i.id === props.proposal.item_id);
  return statuses.value
    .filter((s) => s.project_id === item?.project_id)
    .sort((a, b) => a.position - b.position);
});

const title = ref('');
const statusId = ref('');
const error = ref<string>();
const form = ref<HTMLFormElement>();
const formId = useId();
const groupId = useId();

watch(
  open,
  async (isOpen) => {
    if (!isOpen) return;
    title.value = proposedTitle.value ?? '';
    statusId.value = String(args.value.status_id ?? '');
    error.value = undefined;
    // The dialog focuses the title, or the chosen status ([autofocus]); a title is selected.
    await nextTick();
    form.value?.querySelector<HTMLInputElement>('input[type="text"]')?.select();
  },
  { immediate: true },
);

function submit() {
  let edited: Record<string, unknown> = { ...args.value };
  if (proposedTitle.value !== undefined) {
    const next = title.value.trim();
    error.value =
      next.length === 0
        ? t('item.error.titleRequired')
        : next.length > MAX_TITLE
          ? t('item.error.titleTooLong', { max: MAX_TITLE })
          : undefined;
    if (error.value) {
      form.value?.querySelector('input')?.focus();
      return;
    }
    edited =
      props.proposal.mutation.name === 'createItem'
        ? { ...edited, title: next }
        : { ...edited, fields: { ...fields.value, title: next } };
  }
  if (statusChoices.value.length > 0 && statusId.value) {
    edited = { ...edited, status_id: statusId.value };
  }
  // Approve first: closing the dialog lets the caller forget which proposal it was.
  emit('approve', edited);
  open.value = false;
}
</script>

<template>
  <MbDialog
    v-model:open="open"
    :title="t('inbox.review.edit.title')"
    :close-label="t('labelDialog.close')"
  >
    <p class="change">{{ change }}</p>
    <form :id="formId" ref="form" novalidate @submit.prevent="submit">
      <MbTextField
        v-if="proposedTitle !== undefined"
        v-model="title"
        :label="t('inbox.review.edit.titleField')"
        :error="error"
        required
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <fieldset v-if="statusChoices.length > 0">
        <legend>{{ t('inbox.review.edit.status') }}</legend>
        <label v-for="status in statusChoices" :key="status.id" class="choice">
          <input
            v-model="statusId"
            type="radio"
            :name="groupId"
            :value="status.id"
            :autofocus="status.id === args.status_id || undefined"
          />
          <span>{{ statusName(i18n, status) }}</span>
        </label>
      </fieldset>
    </form>
    <template #actions>
      <MbButton variant="secondary" @click="open = false">{{ t('labelDialog.cancel') }}</MbButton>
      <MbButton type="submit" :form="formId">{{ t('inbox.review.edit.approve') }}</MbButton>
    </template>
  </MbDialog>
</template>

<style scoped>
.change {
  margin-block: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-sm);
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}
</style>
