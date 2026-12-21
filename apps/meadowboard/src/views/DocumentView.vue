<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useMe } from '../connection/me.ts';
import {
  deleteDocument,
  MAX_DOCUMENT_BODY,
  MAX_DOCUMENT_TITLE,
  readDocument,
  updateDocument,
  type ProjectDocument,
} from '../connection/documents.ts';
import { ago } from '../changes/when.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Actor, type Project } from '../workspace/index.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';

/** One document of a project: read it, edit its title and body, or delete it. */
const props = defineProps<{ projectKey: string; documentId: string }>();
const { t, locale } = useI18n();
const id = useId();
const account = useAccount();
const me = useMe();
const route = useRoute();
const router = useRouter();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const archived = computed(() => Boolean(project.value?.archived_at));

const actors = useRecords<Actor>('actor');
const actorName = (actorId: string) =>
  actors.value.find((actor) => actor.id === actorId)?.display_name ?? t('documents.someone');

type Load = 'loading' | 'ready' | 'missing' | 'unreachable';
const load = ref<Load>('loading');
const doc = ref<ProjectDocument>();

usePageTitle(() =>
  doc.value && project.value
    ? t('document.pageTitle', { title: doc.value.title, project: project.value.name })
    : load.value === 'missing' || !project.value
      ? t('notFound.heading')
      : t('documents.pageTitle', { project: project.value.name }),
);

async function fetchDocument() {
  const documentId = props.documentId;
  const result = await readDocument(documentId);
  if (documentId !== props.documentId) return;
  if (result === undefined) {
    load.value = 'unreachable';
    return;
  }
  // A document of another project is not found here.
  if (result === null || result.project_id !== project.value?.id) {
    load.value = 'missing';
    return;
  }
  doc.value = result;
  load.value = 'ready';
}

// Guests can read documents but not write them.
const canWrite = computed(() => Boolean(account) && !archived.value && me.value?.role !== 'guest');

// Editing: the whole body is sent, based on the version that was read.
const editing = ref(false);
const title = ref('');
const body = ref('');
const baseVersion = ref(0);
const titleError = ref<string>();
const bodyError = ref<string>();
const saveProblem = ref<string>();
/** Someone else's text, after they saved while this edit was open. */
const theirs = ref<{ title: string; body_md: string }>();
const saving = ref(false);
const editor = ref<HTMLElement>();
const bodyField = ref<HTMLTextAreaElement>();

async function startEditing() {
  if (!doc.value) return;
  title.value = doc.value.title;
  body.value = doc.value.body_md;
  baseVersion.value = doc.value.version;
  titleError.value = bodyError.value = saveProblem.value = undefined;
  theirs.value = undefined;
  editing.value = true;
  await nextTick();
  editor.value?.querySelector<HTMLInputElement>('[data-document-title]')?.focus();
}

async function stopEditing() {
  editing.value = false;
  theirs.value = undefined;
  await nextTick();
  document.querySelector<HTMLElement>('.top-bar h1')?.focus();
}

async function save() {
  if (!doc.value || saving.value) return;
  const newTitle = title.value.trim();
  titleError.value =
    newTitle.length === 0
      ? t('documents.error.titleRequired')
      : newTitle.length > MAX_DOCUMENT_TITLE
        ? t('documents.error.titleTooLong', { max: MAX_DOCUMENT_TITLE })
        : undefined;
  bodyError.value =
    body.value.length > MAX_DOCUMENT_BODY
      ? t('document.error.bodyTooLong', { max: MAX_DOCUMENT_BODY })
      : undefined;
  if (titleError.value) {
    editor.value?.querySelector<HTMLInputElement>('[data-document-title]')?.focus();
    return;
  }
  if (bodyError.value) {
    bodyField.value?.focus();
    return;
  }
  const fields: { title?: string; body_md?: string } = {};
  if (newTitle !== doc.value.title || theirs.value) fields.title = newTitle;
  // The body is always sent whole, so a change is never merged into someone else's.
  if (body.value !== doc.value.body_md || theirs.value) fields.body_md = body.value;
  if (Object.keys(fields).length === 0) {
    await stopEditing();
    return;
  }
  saving.value = true;
  saveProblem.value = undefined;
  const result = await updateDocument(doc.value.id, baseVersion.value, fields);
  saving.value = false;
  if (result.kind === 'conflict') {
    theirs.value = {
      title: result.current.title ?? doc.value.title,
      body_md: result.current.body_md ?? doc.value.body_md,
    };
    if (result.current.version !== undefined) baseVersion.value = result.current.version;
    saveProblem.value = t('document.conflict');
    return;
  }
  if (result.kind === 'rejected') {
    saveProblem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'documents.unreachable'
        : result.reasonKey === 'document.not_found'
          ? 'document.goneWhileEditing'
          : 'document.saveFailed',
    );
    return;
  }
  announce(t('document.saved'));
  await fetchDocument();
  await stopEditing();
}

watch(
  [() => project.value?.id, () => props.documentId],
  async ([projectId]) => {
    if (!projectId) return;
    doc.value = undefined;
    editing.value = false;
    if (!account) {
      load.value = 'unreachable';
      return;
    }
    load.value = 'loading';
    await fetchDocument();
    // A new document opens ready to be written.
    if (route.query.edit === '1' && canWrite.value && doc.value) {
      await router.replace({ query: {} });
      await startEditing();
    }
  },
  { immediate: true },
);

// Deleting.
const confirmingDelete = ref(false);
const deleteProblem = ref<string>();
async function confirmDelete() {
  if (!doc.value) return;
  confirmingDelete.value = false;
  const { title: deletedTitle } = doc.value;
  const result = await deleteDocument(doc.value.id);
  if (result.kind === 'rejected') {
    deleteProblem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'documents.unreachable'
        : 'document.deleteFailed',
    );
    return;
  }
  announce(t('document.deleted', { title: deletedTitle }));
  await router.push({ name: 'documents', params: { projectKey: props.projectKey } });
}

const when = (iso: string) => ago(iso, formattingLocale(locale.value));
const exactly = (iso: string) =>
  new Intl.DateTimeFormat(formattingLocale(locale.value), {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(iso));
const documentsLink = computed(() => ({
  name: 'documents',
  params: { projectKey: props.projectKey },
}));
</script>

<template>
  <NotFoundView v-if="!project || load === 'missing'" />
  <div v-else>
    <ProjectHeader
      :project="project"
      :page="doc?.title ?? t('documents.heading')"
      :section="doc ? { label: t('documents.heading'), to: documentsLink } : undefined"
    />
    <p v-if="load === 'loading'" class="loading" aria-live="polite">
      {{ t('document.loading') }}
    </p>
    <p v-else-if="load === 'unreachable'" class="problem">
      {{ t(account ? 'documents.unreachable' : 'documents.signedOut') }}
    </p>
    <template v-else-if="doc">
      <p v-if="archived" class="note">{{ t('documents.archivedNote') }}</p>
      <div v-if="!editing" class="reading">
        <div class="toolbar">
          <p class="meta">
            {{ t('documents.edited', { name: actorName(doc.updated_by_actor_id) }) }}
            <time :datetime="doc.updated_at" :title="exactly(doc.updated_at)">{{
              when(doc.updated_at)
            }}</time>
          </p>
          <div v-if="canWrite" class="actions">
            <MbButton variant="secondary" data-document-edit @click="startEditing">{{
              t('document.edit')
            }}</MbButton>
            <MbButton variant="quiet" data-document-delete @click="confirmingDelete = true">{{
              t('document.delete')
            }}</MbButton>
          </div>
        </div>
        <p v-if="deleteProblem" class="problem" role="alert">{{ deleteProblem }}</p>
        <MarkdownView
          v-if="doc.body_md.trim()"
          class="body"
          :source="doc.body_md"
          :heading-level="1"
        />
        <p v-else class="empty">{{ t('document.emptyBody') }}</p>
      </div>
      <form v-else ref="editor" class="editor" novalidate @submit.prevent="save">
        <MbTextField
          v-model="title"
          :label="t('documents.field.title')"
          :error="titleError"
          required
          autocomplete="off"
          autocapitalize="sentences"
          enterkeyhint="done"
          data-document-title
        />
        <div class="field">
          <label :for="`${id}-body`">{{ t('document.field.body') }}</label>
          <textarea
            :id="`${id}-body`"
            ref="bodyField"
            v-model="body"
            rows="18"
            :aria-invalid="bodyError ? 'true' : undefined"
            :aria-describedby="bodyError ? `${id}-body-error ${id}-body-help` : `${id}-body-help`"
            data-document-body
          ></textarea>
          <p :id="`${id}-body-help`" class="hint">{{ t('document.field.bodyHelp') }}</p>
          <p v-if="bodyError" :id="`${id}-body-error`" class="error">{{ bodyError }}</p>
        </div>
        <p v-if="saveProblem" class="problem" role="alert">{{ saveProblem }}</p>
        <section v-if="theirs" class="theirs" :aria-labelledby="`${id}-theirs`">
          <h2 :id="`${id}-theirs`">{{ t('document.theirsHeading', { title: theirs.title }) }}</h2>
          <MarkdownView :source="theirs.body_md" :heading-level="2" />
        </section>
        <div class="buttons">
          <MbButton type="submit" :disabled="saving">{{
            t(theirs ? 'document.saveAnyway' : 'document.save')
          }}</MbButton>
          <MbButton variant="secondary" @click="stopEditing">{{ t('document.cancel') }}</MbButton>
        </div>
      </form>
    </template>

    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('document.deleteTitle', { title: doc?.title ?? '' })"
      :description="t('document.deleteDescription')"
      :close-label="t('document.deleteClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="confirmingDelete = false">{{
          t('document.deleteCancel')
        }}</MbButton>
        <MbButton @click="confirmDelete">{{ t('document.deleteConfirm') }}</MbButton>
      </template>
    </MbDialog>
  </div>
</template>

<style scoped>
.loading,
.note,
.empty {
  color: var(--mb-color-text-muted);
}

.problem {
  margin-block: 0 var(--mb-space-3);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.reading,
.editor {
  max-inline-size: 48rem;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  margin-block-end: var(--mb-space-4);
  padding-block-end: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.meta {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.actions,
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.editor {
  display: flex;
  flex-direction: column;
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
  min-block-size: 16rem;
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font: inherit;
  font-size: max(1rem, 16px);
  line-height: 1.5;
  resize: vertical;
}

textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

textarea[aria-invalid='true'] {
  border-color: var(--mb-color-danger);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.theirs {
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
}

.theirs h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
}
</style>
