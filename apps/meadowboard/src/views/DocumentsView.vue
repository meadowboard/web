<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useMe } from '../connection/me.ts';
import {
  createDocument,
  MAX_DOCUMENT_TITLE,
  readDocuments,
  type ProjectDocument,
} from '../connection/documents.ts';
import { ago } from '../changes/when.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Actor, type Project } from '../workspace/index.ts';
import EmptyState from './EmptyState.vue';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';

/**
 * A project's documents: long-form pages such as specs, plans and meeting notes. Documents are
 * not synced, so they are read from the server.
 */
const props = defineProps<{ projectKey: string }>();
const { t, locale } = useI18n();
const id = useId();
const account = useAccount();
const me = useMe();
const router = useRouter();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const archived = computed(() => Boolean(project.value?.archived_at));
usePageTitle(() =>
  project.value ? t('documents.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const actors = useRecords<Actor>('actor');
const actorName = (actorId: string) =>
  actors.value.find((actor) => actor.id === actorId)?.display_name ?? t('documents.someone');

type Load = 'loading' | 'ready' | 'unreachable';
const load = ref<Load>('loading');
const documents = ref<ProjectDocument[]>([]);
const nextCursor = ref<string | null>(null);
const loadingMore = ref(false);

async function loadFirst(projectId: string) {
  load.value = 'loading';
  const page = await readDocuments(projectId);
  if (projectId !== project.value?.id) return;
  if (!page) {
    load.value = 'unreachable';
    return;
  }
  documents.value = page.documents;
  nextCursor.value = page.nextCursor;
  load.value = 'ready';
}

watch(
  () => project.value?.id,
  (projectId) => {
    if (!projectId) return;
    if (!account) {
      load.value = 'unreachable';
      return;
    }
    void loadFirst(projectId);
  },
  { immediate: true },
);

const list = ref<HTMLElement>();
async function loadMore() {
  if (!project.value || !nextCursor.value || loadingMore.value) return;
  loadingMore.value = true;
  const before = documents.value.length;
  const page = await readDocuments(project.value.id, nextCursor.value);
  loadingMore.value = false;
  if (!page) {
    announce(t('documents.moreFailed'));
    return;
  }
  const known = new Set(documents.value.map((doc) => doc.id));
  documents.value = [...documents.value, ...page.documents.filter((doc) => !known.has(doc.id))];
  nextCursor.value = page.nextCursor;
  // Focus the first newly shown document, so keyboard users carry on where they were.
  await nextTick();
  list.value?.querySelectorAll<HTMLElement>('a')[before]?.focus();
}

// Guests can read documents but not write them.
const canWrite = computed(() => Boolean(account) && !archived.value && me.value?.role !== 'guest');

// Creating: a title first, then the document opens to be written.
const creating = ref(false);
const title = ref('');
const titleError = ref<string>();
const createProblem = ref<string>();
const saving = ref(false);
watch(creating, (isOpen) => {
  if (!isOpen) return;
  title.value = '';
  titleError.value = createProblem.value = undefined;
});

async function create() {
  if (!project.value || saving.value) return;
  const text = title.value.trim();
  titleError.value =
    text.length === 0
      ? t('documents.error.titleRequired')
      : text.length > MAX_DOCUMENT_TITLE
        ? t('documents.error.titleTooLong', { max: MAX_DOCUMENT_TITLE })
        : undefined;
  if (titleError.value) return;
  saving.value = true;
  createProblem.value = undefined;
  const result = await createDocument(project.value.id, text, '');
  saving.value = false;
  if (result.kind === 'rejected') {
    createProblem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'documents.unreachable'
        : 'documents.createFailed',
    );
    return;
  }
  creating.value = false;
  announce(t('documents.created', { title: text }));
  await router.push({
    name: 'document',
    params: { projectKey: props.projectKey, documentId: result.documentId },
    query: { edit: '1' },
  });
}

const when = (iso: string) => ago(iso, formattingLocale(locale.value));
const exactly = (iso: string) =>
  new Intl.DateTimeFormat(formattingLocale(locale.value), {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(iso));
</script>

<template>
  <div v-if="project">
    <ProjectHeader :project="project" :page="t('documents.heading')" />
    <div class="intro">
      <p class="help">{{ t('documents.help') }}</p>
      <MbButton v-if="canWrite" data-new-document @click="creating = true">{{
        t('documents.new')
      }}</MbButton>
    </div>
    <p v-if="archived" class="note">{{ t('documents.archivedNote') }}</p>

    <section class="documents" :aria-labelledby="`${id}-list`" :aria-busy="load === 'loading'">
      <h2 :id="`${id}-list`" class="mb-visually-hidden">{{ t('documents.listHeading') }}</h2>
      <p v-if="load === 'unreachable'" class="problem">
        {{ t(account ? 'documents.unreachable' : 'documents.signedOut') }}
      </p>
      <EmptyState
        v-if="load === 'ready' && documents.length === 0"
        :heading="t('documents.emptyHeading')"
        >{{ t(canWrite ? 'documents.emptyBody' : 'documents.emptyBodyReadOnly') }}</EmptyState
      >
      <ul v-else-if="load === 'ready'" ref="list" class="list">
        <li v-for="doc in documents" :key="doc.id" :data-document="doc.id">
          <RouterLink
            class="title"
            :to="{ name: 'document', params: { projectKey: project.key, documentId: doc.id } }"
            >{{ doc.title }}</RouterLink
          >
          <span class="meta">
            {{ t('documents.edited', { name: actorName(doc.updated_by_actor_id) }) }}
            <time :datetime="doc.updated_at" :title="exactly(doc.updated_at)">{{
              when(doc.updated_at)
            }}</time>
          </span>
        </li>
      </ul>
      <MbButton
        v-if="load === 'ready' && nextCursor"
        variant="secondary"
        :disabled="loadingMore"
        data-documents-more
        @click="loadMore"
        >{{ t('documents.more') }}</MbButton
      >
    </section>

    <MbDialog
      v-model:open="creating"
      :title="t('documents.newTitle')"
      :close-label="t('documents.newClose')"
    >
      <form :id="`${id}-create`" class="create" novalidate @submit.prevent="create">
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
        <p v-if="createProblem" class="problem" role="alert">{{ createProblem }}</p>
      </form>
      <template #actions>
        <MbButton variant="secondary" @click="creating = false">{{
          t('documents.newCancel')
        }}</MbButton>
        <MbButton type="submit" :form="`${id}-create`" :disabled="saving">{{
          t('documents.create')
        }}</MbButton>
      </template>
    </MbDialog>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
.intro {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  max-inline-size: 48rem;
  margin-block-end: var(--mb-space-4);
}

.help {
  max-inline-size: 60ch;
  margin: 0;
  color: var(--mb-color-text-muted);
}

.note {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.problem {
  margin-block: 0 var(--mb-space-3);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.documents {
  max-inline-size: 48rem;
}

.list {
  margin: 0 0 var(--mb-space-4);
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mb-space-1) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.title {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-sm);
  color: var(--mb-color-text);
  font-weight: 550;
  text-decoration: none;
}

@media (hover: hover) {
  .title:hover {
    text-decoration: underline;
  }
}

.title:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.meta {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.create {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}
</style>
