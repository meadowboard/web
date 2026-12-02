<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { uuidv7 } from '@meadowboard/sync-core';
import { computed, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords } from '../workspace/index.ts';
import type { Actor, Comment } from '../workspace/index.ts';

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

function author(comment: Comment): { name: string; kind?: string } {
  const actor = comment.author_actor_id ? actorById.value.get(comment.author_actor_id) : undefined;
  if (!actor) return { name: t('comments.you') };
  return { name: actor.display_name, kind: actor.kind === 'human' ? undefined : actor.kind };
}

const body = ref('');
const error = ref<string>();
const textarea = ref<HTMLTextAreaElement>();

async function submit() {
  const value = body.value;
  error.value =
    value.trim().length === 0
      ? t('comments.error.required')
      : value.length > MAX_BODY
        ? t('comments.error.tooLong', { max: MAX_BODY })
        : undefined;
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
</script>

<template>
  <section class="comments" :aria-labelledby="`${id}-heading`">
    <h2 :id="`${id}-heading`">{{ t('comments.heading') }}</h2>
    <p v-if="comments.length === 0" class="empty">{{ t('comments.empty') }}</p>
    <ol v-else class="list">
      <li v-for="comment in comments" :key="comment.id">
        <article class="comment" :aria-labelledby="`${id}-${comment.id}`">
          <header :id="`${id}-${comment.id}`" class="meta">
            <span class="author">{{ author(comment).name }}</span>{{ ' ' }}
            <span v-if="author(comment).kind" class="kind">{{
              t(`comments.kind.${author(comment).kind}`)
            }}</span
            >{{ ' ' }}
            <time v-if="comment.created_at" :datetime="comment.created_at">{{
              i18n.d(new Date(comment.created_at), { dateStyle: 'medium', timeStyle: 'short' })
            }}</time>
            <span v-else class="pending">{{ t('comments.pending') }}</span>
          </header>
          <p class="body">{{ comment.body_md }}</p>
        </article>
      </li>
    </ol>
    <form v-if="!readOnly" class="new" novalidate @submit.prevent="submit">
      <label :for="`${id}-body`">{{ t('comments.field') }}</label>
      <textarea
        :id="`${id}-body`"
        ref="textarea"
        v-model="body"
        rows="4"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? `${id}-error` : undefined"
      ></textarea>
      <p v-if="error" :id="`${id}-error`" class="error">{{ error }}</p>
      <div>
        <MbButton type="submit" variant="secondary">{{ t('comments.submit') }}</MbButton>
      </div>
    </form>
  </section>
</template>

<style scoped>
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
  margin: var(--mb-space-2) 0 0;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.new {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.new label {
  font-weight: 600;
}

.new textarea {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
  resize: vertical;
}

.new textarea[aria-invalid='true'] {
  border-width: 3px;
  border-color: var(--mb-color-danger);
}

.new textarea:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.error {
  margin: 0;
  color: var(--mb-color-danger);
}

.new > div {
  margin-block-start: var(--mb-space-2);
}
</style>
