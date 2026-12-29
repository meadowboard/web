<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useAccount } from '../connection/account.ts';
import { useMe } from '../connection/me.ts';
import type { ProjectHealth } from '../connection/project-health.ts';
import {
  deleteProjectUpdate,
  postProjectUpdate,
  readProjectUpdates,
  type ProjectUpdate,
} from '../connection/project-updates.ts';
import { ago } from '../changes/when.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import {
  useRecords,
  type Actor,
  type Item,
  type Project,
  type Status,
} from '../workspace/index.ts';
import EmptyState from './EmptyState.vue';
import HealthBadge from './HealthBadge.vue';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import ProjectLinks from './ProjectLinks.vue';
import { draftUpdate } from './update-draft.ts';

/**
 * A project's updates: short posts on how it is going, each with a health. The newest one is
 * the project's current health. Updates are not synced, so they are read from the server.
 */
const props = defineProps<{ projectKey: string }>();
const { t, locale } = useI18n();
const id = useId();
const account = useAccount();
const me = useMe();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const archived = computed(() => Boolean(project.value?.archived_at));
usePageTitle(() =>
  project.value ? t('updates.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const actors = useRecords<Actor>('actor');
const actorName = (actorId: string) =>
  actors.value.find((actor) => actor.id === actorId)?.display_name ?? t('updates.someone');

const HEALTHS: ProjectHealth[] = ['on_track', 'at_risk', 'off_track'];
/** The specs allow 1–20000 characters. */
const MAX_BODY = 20_000;

type Load = 'loading' | 'ready' | 'unreachable';
const load = ref<Load>('loading');
const updates = ref<ProjectUpdate[]>([]);
const nextCursor = ref<string | null>(null);
const loadingMore = ref(false);

async function loadFirst(projectId: string) {
  load.value = 'loading';
  const page = await readProjectUpdates(projectId);
  if (projectId !== project.value?.id) return;
  if (!page) {
    load.value = 'unreachable';
    return;
  }
  updates.value = page.updates;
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
  const before = updates.value.length;
  const page = await readProjectUpdates(project.value.id, nextCursor.value);
  loadingMore.value = false;
  if (!page) {
    announce(t('updates.moreFailed'));
    return;
  }
  const known = new Set(updates.value.map((update) => update.id));
  updates.value = [...updates.value, ...page.updates.filter((update) => !known.has(update.id))];
  nextCursor.value = page.nextCursor;
  // Focus the first newly shown update, so keyboard users carry on reading where they were.
  await nextTick();
  list.value?.querySelectorAll<HTMLElement>('article')[before]?.focus();
}

// Posting.
const health = ref<ProjectHealth>('on_track');
const body = ref('');
const bodyError = ref<string>();
const postProblem = ref<string>();
const posting = ref(false);
const bodyField = ref<HTMLTextAreaElement>();
const canPost = computed(() => Boolean(account) && !archived.value);

async function post() {
  if (!project.value || posting.value) return;
  const text = body.value.trim();
  bodyError.value =
    text.length === 0
      ? t('updates.error.bodyRequired')
      : text.length > MAX_BODY
        ? t('updates.error.bodyTooLong', { max: MAX_BODY })
        : undefined;
  if (bodyError.value) {
    bodyField.value?.focus();
    return;
  }
  posting.value = true;
  postProblem.value = undefined;
  const result = await postProjectUpdate(project.value.id, health.value, text);
  posting.value = false;
  if (result.kind === 'rejected') {
    postProblem.value = t(
      result.reasonKey === 'problem.unreachable' ? 'updates.unreachable' : 'updates.postFailed',
    );
    return;
  }
  body.value = '';
  health.value = 'on_track';
  announce(t('updates.posted'));
  await loadFirst(project.value.id);
}

// A draft from the project's items since the last update, or the last two weeks.
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const TWO_WEEKS = 14 * 24 * 3_600_000;
async function draft() {
  if (!project.value) return;
  const last = updates.value[0]?.created_at;
  const text = draftUpdate({
    t,
    project: project.value,
    items: items.value,
    statuses: statuses.value,
    since: last ? Date.parse(last) : Date.now() - TWO_WEEKS,
  });
  if (!text) {
    announce(t('updates.draft.nothing'));
    return;
  }
  body.value = body.value.trim() ? `${body.value.trimEnd()}\n\n${text}` : text;
  bodyError.value = undefined;
  announce(t('updates.draft.filled'));
  await nextTick();
  bodyField.value?.focus();
}

// Deleting: the author, or a workspace owner or admin.
const isAdmin = computed(() => me.value?.role === 'owner' || me.value?.role === 'admin');
const canDelete = (update: ProjectUpdate) =>
  !archived.value &&
  Boolean(account) &&
  (update.author_actor_id === account?.account.actorId || isAdmin.value);
const deleting = ref<ProjectUpdate>();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (open) => {
    if (!open) deleting.value = undefined;
  },
});
const deleteProblem = ref<string>();

async function confirmDelete() {
  const update = deleting.value;
  if (!update || !project.value) return;
  deleting.value = undefined;
  const result = await deleteProjectUpdate(update.id);
  if (result.kind === 'rejected') {
    deleteProblem.value = t(
      result.reasonKey === 'problem.unreachable' ? 'updates.unreachable' : 'updates.deleteFailed',
    );
    return;
  }
  deleteProblem.value = undefined;
  updates.value = updates.value.filter((other) => other.id !== update.id);
  announce(t('updates.deleted'));
  await nextTick();
  // Focus moves to the heading of the list, since the update it was on is gone.
  document.getElementById(`${id}-list`)?.focus();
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
    <ProjectHeader :project="project" :page="t('updates.heading')" />
    <p class="help">{{ t('updates.help') }}</p>
    <ProjectLinks v-if="account" :project-id="project.id" :read-only="archived" class="links" />

    <form v-if="canPost" class="compose" novalidate @submit.prevent="post">
      <fieldset class="healths">
        <legend>{{ t('updates.healthLabel') }}</legend>
        <label v-for="option in HEALTHS" :key="option" class="health-option">
          <input v-model="health" type="radio" :name="`${id}-health`" :value="option" />
          <HealthBadge :health="option" />
        </label>
      </fieldset>
      <div class="field">
        <label :for="`${id}-body`">{{ t('updates.bodyLabel') }}</label>
        <textarea
          :id="`${id}-body`"
          ref="bodyField"
          v-model="body"
          rows="5"
          :aria-invalid="bodyError ? 'true' : undefined"
          :aria-describedby="bodyError ? `${id}-body-error ${id}-body-help` : `${id}-body-help`"
          data-update-body
        ></textarea>
        <p :id="`${id}-body-help`" class="hint">{{ t('updates.bodyHelp') }}</p>
        <p v-if="bodyError" :id="`${id}-body-error`" class="error">{{ bodyError }}</p>
      </div>
      <p v-if="postProblem" class="problem" role="alert">{{ postProblem }}</p>
      <p class="actions">
        <MbButton type="submit" :disabled="posting">{{ t('updates.post') }}</MbButton>
        <MbButton
          variant="secondary"
          :aria-describedby="`${id}-draft-help`"
          data-update-draft
          @click="draft"
          >{{ t('updates.draft') }}</MbButton
        >
      </p>
      <p :id="`${id}-draft-help`" class="hint">{{ t('updates.draft.help') }}</p>
    </form>

    <section class="updates" :aria-labelledby="`${id}-list`" :aria-busy="load === 'loading'">
      <h2 :id="`${id}-list`" tabindex="-1">{{ t('updates.listHeading') }}</h2>
      <p v-if="load === 'unreachable'" class="problem">
        {{ t(account ? 'updates.unreachable' : 'updates.signedOut') }}
      </p>
      <p v-if="deleteProblem" class="problem" role="alert">{{ deleteProblem }}</p>
      <EmptyState
        v-if="load === 'ready' && updates.length === 0"
        :heading="t('updates.emptyHeading')"
        >{{ t('updates.emptyBody') }}</EmptyState
      >
      <ol v-else-if="load === 'ready'" ref="list" class="list">
        <li v-for="(update, index) in updates" :key="update.id">
          <article
            :aria-labelledby="`${id}-${update.id}-title`"
            :data-update="update.id"
            tabindex="-1"
          >
            <header class="meta">
              <h3 :id="`${id}-${update.id}-title`" class="title">
                <HealthBadge :health="update.health" />{{ ' '
                }}<span class="mb-visually-hidden">{{
                  t('updates.by', { name: actorName(update.author_actor_id) })
                }}</span>
              </h3>
              <span class="author" aria-hidden="true">{{ actorName(update.author_actor_id) }}</span>
              <time :datetime="update.created_at" :title="exactly(update.created_at)">{{
                when(update.created_at)
              }}</time>
              <span v-if="index === 0" class="current">{{ t('updates.current') }}</span>
              <MbButton
                v-if="canDelete(update)"
                variant="quiet"
                size="sm"
                class="delete"
                :aria-label="
                  t('updates.deleteLabel', {
                    name: actorName(update.author_actor_id),
                    when: when(update.created_at),
                  })
                "
                @click="deleting = update"
                >{{ t('updates.delete') }}</MbButton
              >
            </header>
            <MarkdownView class="body" :source="update.body_md" :heading-level="4" />
          </article>
        </li>
      </ol>
      <MbButton
        v-if="load === 'ready' && nextCursor"
        variant="secondary"
        :disabled="loadingMore"
        data-updates-more
        @click="loadMore"
        >{{ t('updates.more') }}</MbButton
      >
    </section>

    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('updates.deleteTitle')"
      :description="t('updates.deleteDescription')"
      :close-label="t('updates.deleteClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleting = undefined">{{
          t('updates.deleteCancel')
        }}</MbButton>
        <MbButton @click="confirmDelete">{{ t('updates.deleteConfirm') }}</MbButton>
      </template>
    </MbDialog>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
.help {
  max-inline-size: 60ch;
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.links {
  max-inline-size: 48rem;
  margin-block-end: var(--mb-space-6);
}

.compose {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-3);
  max-inline-size: 48rem;
  margin-block-end: var(--mb-space-6);
  padding: var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
}

.healths {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.healths legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.health-option {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
  cursor: pointer;
}

.health-option input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

/* In the picker the words are as large as the rest of the form. */
.health-option :deep(.health) {
  font-size: var(--mb-font-size-md);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  align-self: stretch;
}

.field label {
  font-weight: 600;
}

textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: 7rem;
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font: inherit;
  font-size: max(1rem, 16px);
  resize: vertical;
}

textarea:focus-visible,
.health-option input:focus-visible {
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

.problem {
  margin-block: 0 var(--mb-space-3);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.updates {
  max-inline-size: 48rem;
}

.updates h2 {
  margin-block: 0 var(--mb-space-3);
  font-size: var(--mb-font-size-md);
}

.list {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
  margin: 0 0 var(--mb-space-4);
  padding: 0;
  list-style: none;
}

article {
  padding-block: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

article:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.title {
  margin: 0;
  font-size: inherit;
}

.author {
  color: var(--mb-color-text);
  font-weight: 550;
}

.current {
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  font-size: var(--mb-font-size-xs);
}

.delete {
  margin-inline-start: auto;
}

.body {
  margin-block-start: var(--mb-space-2);
}
</style>
