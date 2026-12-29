<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbMenuButton, type MenuItem } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { isApple } from '../undo.ts';
import { useEngine, useRecords } from '../workspace/index.ts';
import type { Actor, Comment } from '../workspace/index.ts';
import { isKnownKind } from './actors.ts';
import { commentDraft, keepCommentDraft } from './comment-drafts.ts';
import { useShortcutScope } from './shortcut-scope.ts';

const props = defineProps<{ itemId: string; readOnly?: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const id = useId();

/** The addComment spec allows 1–65536 characters. */
const MAX_BODY = 65536;

const allComments = useRecords<Comment>('comment');
const actors = useRecords<Actor>('actor');
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));

// Oldest first. Comments not yet confirmed have no created_at and come last, in the order
// they were written (their ids are UUIDv7, so they sort by time).
const comments = computed(() =>
  allComments.value
    .filter((c) => c.item_id === props.itemId)
    .toSorted((a, b) => {
      if (a.created_at && b.created_at)
        return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
      if (a.created_at) return -1;
      if (b.created_at) return 1;
      return a.id < b.id ? -1 : 1;
    }),
);

/**
 * Threads in order: each top-level comment, then its replies oldest first. A resolved thread
 * shows only its first comment until it is opened. A reply whose thread isn't on this device
 * stands on its own.
 */
const byId = computed(() => new Map(comments.value.map((c) => [c.id, c])));
const isReply = (comment: Comment) =>
  Boolean(comment.parent_comment_id && byId.value.has(comment.parent_comment_id));
const repliesOf = (comment: Comment) =>
  comments.value.filter((c) => c.parent_comment_id === comment.id);
const expanded = ref(new Set<string>());
const collapsed = (comment: Comment) =>
  Boolean(comment.resolved_at) && !expanded.value.has(comment.id);
const entries = computed(() =>
  comments.value
    .filter((c) => !isReply(c))
    .flatMap((thread) => {
      const replies = collapsed(thread) ? [] : repliesOf(thread);
      return [thread, ...replies].map((comment, index, all) => ({
        comment,
        thread,
        last: index === all.length - 1,
      }));
    }),
);

function toggleThread(comment: Comment) {
  const next = new Set(expanded.value);
  if (next.has(comment.id)) next.delete(comment.id);
  else next.add(comment.id);
  expanded.value = next;
}

function author(comment: Comment): { name: string; kind?: string } {
  const actor = comment.author_actor_id ? actorById.value.get(comment.author_actor_id) : undefined;
  if (!actor) return { name: t('comments.you') };
  return {
    name: actor.display_name,
    kind: actor.kind !== 'human' && isKnownKind(actor.kind) ? actor.kind : undefined,
  };
}

// What was typed and not sent is kept on this device per item, so leaving the page keeps it.
const body = ref(commentDraft(props.itemId));
watch(
  () => props.itemId,
  (itemId, previous) => {
    if (previous) keepCommentDraft(previous, body.value);
    body.value = commentDraft(itemId);
  },
);
watch(body, (text) => keepCommentDraft(props.itemId, text));
const error = ref<string>();
const textarea = ref<HTMLTextAreaElement>();

const inScope = useShortcutScope();

/** M moves focus to the new comment field, from anywhere on the page but a field or a dialog. */
function onKeydown(event: KeyboardEvent) {
  if (!inScope(event)) return;
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.repeat || event.key !== 'm' || !singleKeyShortcuts.value || !textarea.value) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  event.preventDefault();
  textarea.value.focus();
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

/** The composer starts as one line and grows with the comment, up to a limit set in CSS. */
function fitComposer() {
  const el = textarea.value;
  if (!el) return;
  el.style.blockSize = 'auto';
  el.style.blockSize = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
watch(body, () => nextTick(fitComposer), { flush: 'post' });

const sendKeys = `${isApple ? '⌘' : 'Ctrl'}+Enter`;

function validate(value: string): string | undefined {
  if (value.trim().length === 0) return t('comments.error.required');
  if (value.length > MAX_BODY) return t('comments.error.tooLong', { max: MAX_BODY });
  return undefined;
}

async function submit() {
  const value = body.value;
  error.value = validate(value);
  if (error.value) {
    textarea.value?.focus();
    return;
  }
  await engine.mutate('addComment', {
    comment_id: uuidv7(),
    item_id: props.itemId,
    body_md: value,
  });
  body.value = '';
  announce(t('comments.added'));
}

const section = ref<HTMLElement>();

// Replying: one reply field at a time, under the thread it answers.
const replyingTo = ref<string>();
const reply = ref('');
const replyError = ref<string>();
const replyField = ref<HTMLTextAreaElement[]>();

async function startReply(comment: Comment) {
  replyingTo.value = comment.id;
  reply.value = '';
  replyError.value = undefined;
  await nextTick();
  replyField.value?.[0]?.focus();
}

async function stopReply() {
  const threadId = replyingTo.value;
  replyingTo.value = undefined;
  await nextTick();
  if (threadId) focusAction(threadId, 'reply');
}

async function sendReply(thread: Comment) {
  const value = reply.value;
  replyError.value = validate(value);
  if (replyError.value) {
    replyField.value?.[0]?.focus();
    return;
  }
  await engine.mutate('addComment', {
    comment_id: uuidv7(),
    item_id: props.itemId,
    parent_comment_id: thread.id,
    body_md: value,
  });
  reply.value = '';
  announce(t('comments.reply.added'));
  await stopReply();
}

/** Anyone who may comment may resolve a thread or open it again, not only its author. */
async function setResolved(thread: Comment, resolve: boolean) {
  await engine.mutate(resolve ? 'resolveComment' : 'unresolveComment', { comment_id: thread.id });
  const next = new Set(expanded.value);
  next.delete(thread.id);
  expanded.value = next;
  announce(t(resolve ? 'comments.thread.resolved' : 'comments.thread.reopened'));
  await nextTick();
  focusAction(thread.id, resolve ? 'show' : 'resolve');
}

function resolvedBy(comment: Comment): string {
  const actor = comment.resolved_by_actor_id
    ? actorById.value.get(comment.resolved_by_actor_id)
    : undefined;
  return actor?.display_name ?? t('comments.you');
}

/** The emoji offered for a quick reaction, with the message key of each one's name. */
const QUICK_REACTIONS = [
  ['👍', 'thumbsUp'],
  ['👎', 'thumbsDown'],
  ['😄', 'laugh'],
  ['🎉', 'hooray'],
  ['😕', 'confused'],
  ['❤️', 'heart'],
  ['🚀', 'rocket'],
  ['👀', 'eyes'],
] as const;

function reacted(comment: Comment, emoji: string): boolean {
  const me = engine.actorId;
  return Boolean(
    me && comment.reactions?.some((r) => r.emoji === emoji && r.actor_ids.includes(me)),
  );
}

function reactionMenu(comment: Comment): MenuItem[] {
  return QUICK_REACTIONS.map(([emoji, name]) => ({
    id: emoji,
    label: `${emoji} ${t(`comments.reaction.name.${name}`)}`,
    type: 'checkbox',
    checked: reacted(comment, emoji),
  }));
}

/** Adds the caller's reaction with emoji, or takes it back when it is there. */
async function toggleReaction(comment: Comment, emoji: string) {
  const remove = reacted(comment, emoji);
  await engine.mutate(remove ? 'removeReaction' : 'addReaction', { comment_id: comment.id, emoji });
  announce(t(remove ? 'comments.reaction.removed' : 'comments.reaction.added', { emoji }));
}

/**
 * Only the author may edit a comment, and the server checks it. Comments written on this
 * device before sign-in have no author yet, so they count as the user's own.
 */
function isOwn(comment: Comment): boolean {
  return (comment.author_actor_id ?? null) === (engine.actorId ?? null);
}

function focusAction(commentId: string, action: 'edit' | 'delete' | 'reply' | 'resolve' | 'show') {
  section.value
    ?.querySelector<HTMLElement>(`[data-comment="${commentId}"][data-action="${action}"]`)
    ?.focus();
}

const editingId = ref<string>();
const draft = ref('');
const editError = ref<string>();
const editField = ref<HTMLTextAreaElement[]>();

async function startEdit(comment: Comment) {
  editingId.value = comment.id;
  draft.value = comment.body_md;
  editError.value = undefined;
  await nextTick();
  editField.value?.[0]?.focus();
}

async function stopEdit() {
  const commentId = editingId.value;
  editingId.value = undefined;
  await nextTick();
  if (commentId) focusAction(commentId, 'edit');
}

async function saveEdit(comment: Comment) {
  const value = draft.value;
  editError.value = validate(value);
  if (editError.value) {
    editField.value?.[0]?.focus();
    return;
  }
  if (value !== comment.body_md) {
    // Only the author edits, so the spec makes this last-writer-wins without a base.
    await engine.mutate('editComment', { comment_id: comment.id, body_md: value });
    announce(t('comments.edited.announcement'));
  }
  await stopEdit();
}

const deleting = ref<Comment>();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (open) => {
    if (!open) deleting.value = undefined;
  },
});

async function deleteComment() {
  const comment = deleting.value;
  deleting.value = undefined;
  if (!comment) return;
  await engine.mutate('deleteComment', { comment_id: comment.id });
  announce(t('comments.delete.done'));
  await nextTick();
  textarea.value?.focus();
}
</script>

<template>
  <section ref="section" class="comments" :aria-labelledby="`${id}-heading`">
    <h2 :id="`${id}-heading`">{{ t('comments.heading') }}</h2>
    <p v-if="comments.length === 0" class="empty">{{ t('comments.empty') }}</p>
    <ol v-else class="list">
      <li
        v-for="{ comment, thread, last } in entries"
        :key="comment.id"
        :class="{ reply: comment !== thread }"
      >
        <article class="comment" :aria-labelledby="`${id}-${comment.id}`">
          <header :id="`${id}-${comment.id}`" class="meta">
            <span v-if="comment !== thread" class="mb-visually-hidden">{{
              t('comments.reply.to', { name: author(thread).name })
            }}</span>
            <span class="author">{{ author(comment).name }}</span>{{ ' ' }}
            <span v-if="author(comment).kind" class="kind">{{
              t(`comments.kind.${author(comment).kind}`)
            }}</span
            >{{ ' ' }}
            <time v-if="comment.created_at" :datetime="comment.created_at">{{
              i18n.d(new Date(comment.created_at), { dateStyle: 'medium', timeStyle: 'short' })
            }}</time>
            <span v-else class="pending">{{ t('comments.pending') }}</span>{{ ' ' }}
            <span v-if="comment.edited_at" class="edited">{{ t('comments.edited.badge') }}</span>
          </header>
          <div v-if="comment === thread && comment.resolved_at" class="resolved">
            <span>{{ t('comments.thread.resolvedBy', { name: resolvedBy(comment) }) }}</span>
            <MbButton
              variant="secondary"
              :data-comment="comment.id"
              data-action="show"
              :aria-expanded="!collapsed(comment)"
              :aria-describedby="`${id}-${comment.id}`"
              @click="toggleThread(comment)"
              >{{
                collapsed(comment)
                  ? t('comments.thread.show', { count: repliesOf(comment).length })
                  : t('comments.thread.hide')
              }}</MbButton
            >
          </div>
          <form
            v-if="editingId === comment.id"
            class="edit"
            novalidate
            @submit.prevent="saveEdit(comment)"
            @keydown.esc.prevent="stopEdit"
          >
            <label :for="`${id}-edit`">{{ t('comments.edit.field') }}</label>
            <textarea
              :id="`${id}-edit`"
              ref="editField"
              v-model="draft"
              rows="4"
              autocapitalize="sentences"
              :aria-invalid="editError ? 'true' : undefined"
              :aria-describedby="editError ? `${id}-edit-error` : undefined"
            ></textarea>
            <p v-if="editError" :id="`${id}-edit-error`" class="error">{{ editError }}</p>
            <div class="actions">
              <MbButton type="submit">{{ t('comments.edit.save') }}</MbButton>
              <MbButton variant="secondary" @click="stopEdit">{{
                t('comments.edit.cancel')
              }}</MbButton>
            </div>
          </form>
          <template v-else-if="!collapsed(comment)">
            <MarkdownView class="body" :source="comment.body_md" :heading-level="3" />
            <div
              v-if="comment.reactions?.length || (!readOnly && engine.actorId)"
              class="reactions"
              role="group"
              :aria-label="t('comments.reaction.group')"
            >
              <button
                v-for="reaction in comment.reactions ?? []"
                :key="reaction.emoji"
                type="button"
                class="reaction"
                :aria-pressed="reacted(comment, reaction.emoji)"
                :aria-label="
                  t('comments.reaction.toggle', {
                    emoji: reaction.emoji,
                    count: reaction.actor_ids.length,
                  })
                "
                :disabled="readOnly || !engine.actorId"
                @click="toggleReaction(comment, reaction.emoji)"
              >
                <span class="emoji">{{ reaction.emoji }}</span>
                {{ i18n.n(reaction.actor_ids.length) }}
              </button>
              <MbMenuButton
                v-if="!readOnly && engine.actorId"
                class="add-reaction"
                variant="quiet"
                :items="reactionMenu(comment)"
                @select="(emoji: string) => toggleReaction(comment, emoji)"
              >
                <MbIcon name="plus" />
                <span class="mb-visually-hidden">{{ t('comments.reaction.add') }}</span>
              </MbMenuButton>
            </div>
            <div v-if="!readOnly && (isOwn(comment) || comment === thread)" class="actions">
              <MbButton
                v-if="comment === thread"
                variant="secondary"
                :data-comment="comment.id"
                data-action="reply"
                :aria-describedby="`${id}-${comment.id}`"
                @click="startReply(comment)"
                >{{ t('comments.reply.button') }}</MbButton
              >
              <MbButton
                v-if="comment === thread"
                variant="secondary"
                :data-comment="comment.id"
                data-action="resolve"
                :aria-describedby="`${id}-${comment.id}`"
                @click="setResolved(comment, !comment.resolved_at)"
                >{{
                  comment.resolved_at ? t('comments.thread.reopen') : t('comments.thread.resolve')
                }}</MbButton
              >
              <template v-if="isOwn(comment)">
                <MbButton
                  variant="secondary"
                  :data-comment="comment.id"
                  data-action="edit"
                  :aria-describedby="`${id}-${comment.id}`"
                  @click="startEdit(comment)"
                  >{{ t('comments.edit.button') }}</MbButton
                >
                <MbButton
                  variant="secondary"
                  :data-comment="comment.id"
                  data-action="delete"
                  :aria-describedby="`${id}-${comment.id}`"
                  @click="deleting = comment"
                  >{{ t('comments.delete.button') }}</MbButton
                >
              </template>
            </div>
          </template>
        </article>
        <form
          v-if="last && replyingTo === thread.id"
          class="edit reply-form"
          novalidate
          @submit.prevent="sendReply(thread)"
          @keydown.esc.prevent="stopReply"
          @keydown.enter.ctrl.exact.prevent="sendReply(thread)"
          @keydown.enter.meta.exact.prevent="sendReply(thread)"
        >
          <label :for="`${id}-reply`">{{
            t('comments.reply.field', { name: author(thread).name })
          }}</label>
          <textarea
            :id="`${id}-reply`"
            ref="replyField"
            v-model="reply"
            rows="2"
            autocapitalize="sentences"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            :aria-invalid="replyError ? 'true' : undefined"
            :aria-describedby="replyError ? `${id}-reply-error` : undefined"
          ></textarea>
          <p v-if="replyError" :id="`${id}-reply-error`" class="error">{{ replyError }}</p>
          <div class="actions">
            <MbButton type="submit">{{ t('comments.reply.send') }}</MbButton>
            <MbButton variant="secondary" @click="stopReply">{{
              t('comments.edit.cancel')
            }}</MbButton>
          </div>
        </form>
      </li>
    </ol>
    <form v-if="!readOnly" class="new" novalidate @submit.prevent="submit">
      <label :for="`${id}-body`">{{ t('comments.field') }}</label>
      <textarea
        :id="`${id}-body`"
        ref="textarea"
        v-model="body"
        rows="1"
        autocapitalize="sentences"
        aria-keyshortcuts="Control+Enter Meta+Enter"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? `${id}-error ${id}-hint` : `${id}-hint`"
        @keydown.enter.ctrl.exact.prevent="submit"
        @keydown.enter.meta.exact.prevent="submit"
      ></textarea>
      <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>
      <div class="send">
        <MbButton type="submit">{{ t('comments.submit') }}</MbButton>
        <span :id="`${id}-hint`" class="hint">{{ t('comments.hint', { keys: sendKeys }) }}</span>
      </div>
    </form>
    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('comments.delete.title')"
      :description="t('comments.delete.description')"
      :close-label="t('comments.delete.close')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="confirmingDelete = false">{{
          t('comments.delete.cancel')
        }}</MbButton>
        <MbButton @click="deleteComment">{{ t('comments.delete.confirm') }}</MbButton>
      </template>
    </MbDialog>
  </section>
</template>

<style scoped>
.reply {
  margin-inline-start: var(--mb-space-6);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 2px solid var(--mb-color-border);
}

.resolved {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.reactions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  margin-block-start: var(--mb-space-2);
}

.reaction {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-block-size: max(var(--mb-control-sm), 1.5rem);
  min-inline-size: 2.75rem;
  padding-block: 0;
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  user-select: none;
}

.reaction[aria-pressed='true'] {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-surface);
  font-weight: 600;
}

.reaction:disabled {
  cursor: default;
}

.reaction:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

@media (forced-colors: active) {
  .reaction[aria-pressed='true'] {
    border-width: 2px;
    border-color: Highlight;
  }
}

.comments {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.comments h2 {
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
  gap: var(--mb-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.comment {
  padding: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.author {
  color: var(--mb-color-text);
  font-weight: 600;
}

.kind {
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  border-radius: 999px;
}

.body {
  margin-block-start: var(--mb-space-2);
}

.edited {
  font-style: italic;
}

.edit {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  margin-block-start: var(--mb-space-2);
}

.edit label {
  font-weight: 600;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-2);
}

.new {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.new label {
  font-weight: 600;
}

.new textarea,
.edit textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  resize: vertical;
}

.new textarea[aria-invalid='true'],
.edit textarea[aria-invalid='true'] {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.new textarea:focus-visible,
.edit textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
}

.new textarea {
  min-block-size: 2.75rem;
  max-block-size: 20rem;
  resize: none;
}

.send {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-start: var(--mb-space-2);
}

.hint {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}
</style>
