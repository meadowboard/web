<script setup lang="ts">
import type { MutationOutcome } from '@meadowboard/sync-core';
import { announce, MbButton } from '@meadowboard/ui';
import { nextTick, onBeforeUnmount, ref, useId } from 'vue';
import { useI18n } from './i18n/index.ts';
import { useEngine } from './workspace/index.ts';

/**
 * Tells the user when a change of theirs was not applied: the server rejected it, it
 * conflicted with someone else's change, or it went to review as a proposal. The optimistic
 * change has already been rolled back by then, so without this it would just vanish.
 */

interface Notice {
  id: number;
  status: MutationOutcome['status'];
  title: string;
  detail: string;
}

/** Older notices are dropped beyond this many. */
const MAX_NOTICES = 5;

const { t, has } = useI18n();
const engine = useEngine();
const headingId = useId();
const notices = ref<Notice[]>([]);
const list = ref<HTMLElement>();
let nextId = 0;

function changeName(outcome: MutationOutcome): string {
  const key = `outcome.change.${outcome.mutation.name}`;
  return has(key) ? t(key) : t('outcome.change.other');
}

function reason(reasonKey: string | undefined): string {
  if (!reasonKey) return t('outcome.reason.other');
  const key = reasonKey.endsWith('.not_found')
    ? 'outcome.reason.not_found'
    : `outcome.reason.${reasonKey}`;
  return has(key) ? t(key) : t('outcome.reason.other');
}

function toNotice(outcome: MutationOutcome): Notice {
  const change = changeName(outcome);
  const id = ++nextId;
  switch (outcome.status) {
    case 'rejected':
      return {
        id,
        status: 'rejected',
        title: t('outcome.rejected', { change }),
        detail: reason(outcome.reason_key),
      };
    case 'conflict':
      return {
        id,
        status: 'conflict',
        title: t('outcome.conflict', { change }),
        detail: t('outcome.conflictDetail'),
      };
    case 'proposed':
      return {
        id,
        status: 'proposed',
        title: t('outcome.proposed', { change }),
        detail: t('outcome.proposedDetail'),
      };
  }
}

const unsubscribe = engine.subscribe((change) => {
  if (change.type !== 'outcome') return;
  const notice = toNotice(change.outcome);
  notices.value = [...notices.value, notice].slice(-MAX_NOTICES);
  // A lost change is urgent; a change waiting for review is not.
  announce(t('outcome.announcement', { title: notice.title, detail: notice.detail }), {
    politeness: notice.status === 'proposed' ? 'polite' : 'assertive',
  });
});
onBeforeUnmount(unsubscribe);

async function dismiss(notice: Notice) {
  const index = notices.value.indexOf(notice);
  const hadFocus = list.value?.contains(document.activeElement) ?? false;
  notices.value = notices.value.filter((n) => n !== notice);
  if (!hadFocus) return;
  // Keep keyboard users in the list: focus the next notice's button, or the main content.
  await nextTick();
  const buttons = list.value?.querySelectorAll<HTMLElement>('button');
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? document.getElementById('main'))?.focus();
}
</script>

<template>
  <section v-if="notices.length > 0" class="notices" :aria-labelledby="headingId">
    <h2 :id="headingId" class="mb-visually-hidden">{{ t('outcome.heading') }}</h2>
    <ul ref="list">
      <li v-for="notice in notices" :key="notice.id" class="notice" :class="notice.status">
        <div class="text">
          <p class="title">{{ notice.title }}</p>
          <p class="detail">{{ notice.detail }}</p>
        </div>
        <MbButton variant="secondary" @click="dismiss(notice)">
          {{ t('outcome.dismiss') }}
          <span class="mb-visually-hidden">{{ notice.title }}</span>
        </MbButton>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.notices {
  padding-inline: var(--mb-space-4);
  padding-block-start: var(--mb-space-3);
}

.notices ul {
  display: grid;
  gap: var(--mb-space-2);
  max-inline-size: 60rem;
  margin: 0;
  margin-inline: auto;
  padding: 0;
  list-style: none;
}

.notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  padding-inline: var(--mb-space-4);
  border: 1px solid var(--mb-color-border);
  border-inline-start-width: 4px;
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
}

.notice.rejected,
.notice.conflict {
  border-inline-start-color: var(--mb-color-danger, var(--mb-color-text));
}

.notice.proposed {
  border-inline-start-color: var(--mb-color-accent);
}

.text {
  flex: 1 1 16rem;
  min-inline-size: 0;
}

.text p {
  margin: 0;
}

.title {
  font-weight: 600;
}

.detail {
  color: var(--mb-color-text-muted);
}
</style>
