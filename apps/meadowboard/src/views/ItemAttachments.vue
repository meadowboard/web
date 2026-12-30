<script setup lang="ts">
import { announce, MbButton, MbIconButton, MbIcon, MbTextField } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, nextTick, ref, useId } from 'vue';
import AppAttachmentSources from '../app-ui/AppAttachmentSources.vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Attachment } from '../workspace/index.ts';
import { httpsUrl, MAX_NAME, nameFromUrl } from './attachment-url.ts';

const props = defineProps<{ itemId: string; readOnly?: boolean }>();
const { t } = useI18n();
const engine = useEngine();
const id = useId();

const all = useRecords<Attachment>('attachment');

// In the order they were added; unconfirmed ones (no created_at yet) last, by their UUIDv7 ids.
const attachments = computed(() =>
  all.value
    .filter((attachment) => attachment.item_id === props.itemId)
    .toSorted((a, b) => {
      if (a.created_at && b.created_at && a.created_at !== b.created_at)
        return a.created_at < b.created_at ? -1 : 1;
      if (a.created_at && !b.created_at) return -1;
      if (!a.created_at && b.created_at) return 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }),
);

/** Only https links become links; anything else is shown as plain text. */
function href(attachment: Attachment): string | undefined {
  return httpsUrl(attachment.url)?.href;
}

function host(attachment: Attachment): string | undefined {
  return httpsUrl(attachment.url)?.hostname;
}

const section = ref<HTMLElement>();
const url = ref('');
const name = ref('');
const urlError = ref<string>();
const nameError = ref<string>();

/** The add form stays folded behind one button until someone wants to add an attachment. */
const adding = ref(false);
/** With no attachments and no form open, the section is just its Add attachment button. */
const compact = computed(() => !props.readOnly && !adding.value && attachments.value.length === 0);
async function startAdding() {
  adding.value = true;
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-field="url"]')?.focus();
}
async function stopAdding() {
  adding.value = false;
  url.value = '';
  name.value = '';
  urlError.value = undefined;
  nameError.value = undefined;
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-attachment-start]')?.focus();
}

async function add() {
  const parsed = httpsUrl(url.value);
  urlError.value =
    url.value.trim() === ''
      ? t('attachments.error.urlRequired')
      : !parsed
        ? t('attachments.error.urlInvalid')
        : undefined;
  nameError.value =
    name.value.trim().length > MAX_NAME
      ? t('attachments.error.nameTooLong', { max: MAX_NAME })
      : undefined;
  if (!parsed || urlError.value || nameError.value) {
    const field = urlError.value ? 'url' : 'name';
    section.value?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
    return;
  }
  const label = name.value.trim() || nameFromUrl(parsed);
  await engine.mutate('addAttachment', {
    attachment_id: uuidv7(),
    item_id: props.itemId,
    url: parsed.href,
    name: label,
  });
  url.value = '';
  name.value = '';
  announce(t('attachments.added', { name: label }));
}

async function remove(attachment: Attachment) {
  const index = attachments.value.indexOf(attachment);
  await engine.mutate('removeAttachment', { attachment_id: attachment.id });
  announce(t('attachments.removed', { name: attachment.name }));
  // Focus the next Remove button, or the open form's URL field or Add attachment when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>('[data-attachment-remove]');
  (
    buttons?.[Math.min(index, buttons.length - 1)] ??
    section.value?.querySelector<HTMLElement>('[data-field="url"], [data-attachment-start]')
  )?.focus();
}
</script>

<template>
  <section
    ref="section"
    class="attachments"
    :class="{ compact }"
    :aria-labelledby="compact ? undefined : `${id}-heading`"
  >
    <div class="head">
      <h2 v-if="!compact" :id="`${id}-heading`">{{ t('attachments.heading') }}</h2>
      <MbButton
        v-if="!readOnly && !adding"
        variant="quiet"
        data-attachment-start
        @click="startAdding"
      >
        <MbIcon name="plus" />
        {{ t('attachments.add') }}
      </MbButton>
    </div>
    <p v-if="attachments.length === 0 && !compact" class="empty">{{ t('attachments.empty') }}</p>
    <ul v-else class="list">
      <li v-for="attachment in attachments" :key="attachment.id" class="attachment">
        <span class="target">
          <a v-if="href(attachment)" :href="href(attachment)" rel="noopener noreferrer">{{
            attachment.name
          }}</a>
          <span v-else>{{ attachment.name }}</span>
          {{ ' ' }}
          <span v-if="host(attachment)" class="host" translate="no">{{ host(attachment) }}</span>
        </span>
        <MbIconButton
          v-if="!readOnly"
          icon="close"
          size="sm"
          :label="t('attachments.removeLabel', { name: attachment.name })"
          data-attachment-remove
          @click="remove(attachment)"
        />
      </li>
    </ul>
    <form v-if="!readOnly && adding" class="add" novalidate @submit.prevent="add">
      <MbTextField
        v-model="url"
        type="url"
        :label="t('attachments.field.url')"
        :description="t('attachments.field.urlHelp')"
        :error="urlError"
        autocomplete="off"
        spellcheck="false"
        data-field="url"
        autocapitalize="off"
        enterkeyhint="done"
      />
      <MbTextField
        v-model="name"
        :label="t('attachments.field.name')"
        :description="t('attachments.field.nameHelp')"
        :error="nameError"
        autocomplete="off"
        data-field="name"
        autocapitalize="sentences"
        enterkeyhint="done"
      />
      <div class="actions">
        <MbButton type="submit" variant="secondary">{{ t('attachments.add') }}</MbButton>
        <MbButton variant="quiet" @click="stopAdding">{{ t('attachments.cancel') }}</MbButton>
      </div>
    </form>
    <AppAttachmentSources v-if="!readOnly" :item-id="itemId" />
  </section>
</template>

<style scoped>
.attachments {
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

.attachments h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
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

.attachment {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.target {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.target a {
  color: var(--mb-color-link);
}

.host {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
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
