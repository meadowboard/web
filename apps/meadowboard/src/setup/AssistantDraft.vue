<script setup lang="ts">
import { MbDiffList, type DiffListLabels } from '@meadowboard/ui';
import { computed, useId } from 'vue';
import { RouterLink } from 'vue-router';
import type { DescribedChanges } from '../changes/describe.ts';
import type { ChangeSet } from '../connection/change-sets.ts';
import { useI18n } from '../i18n/index.ts';

/** What the setup assistant has drafted so far, read-only; applying happens on review. */
const props = defineProps<{
  set?: ChangeSet;
  described?: DescribedChanges;
  loading: boolean;
}>();

const { t } = useI18n();
const id = useId();

const labels = computed<DiffListLabels>(() => ({
  was: t('diff.was'),
  now: t('diff.now'),
  showDetails: (count) => t('diff.showDetails', { count }),
}));
const open = computed(() => props.set?.status === 'open');
</script>

<template>
  <section class="draft" :aria-labelledby="`${id}-heading`" :aria-busy="loading || undefined">
    <template v-if="set">
      <h2 :id="`${id}-heading`">{{ t('assistant.draft.heading', { title: set.title }) }}</h2>
      <p v-if="!open" class="status">{{ t(`changes.status.${set.status}`) }}</p>
      <p v-if="described?.summary" class="summary">{{ described.summary }}</p>
      <p v-if="described && described.problems.length > 0" class="problems">
        {{ t('changes.problems.heading', { count: described.problems.length }) }}
      </p>
      <MbDiffList
        v-if="described"
        :sections="described.sections"
        :labels="labels"
        :heading-level="3"
        :proposed="open"
      />
      <p class="review">
        <RouterLink
          class="review-link"
          :to="{ name: 'change-set', params: { changeSetId: set.id } }"
          >{{ t(open ? 'assistant.draft.review' : 'assistant.draft.open') }}</RouterLink
        >
      </p>
    </template>
    <template v-else>
      <h2 :id="`${id}-heading`">{{ t('assistant.draft.label') }}</h2>
      <p class="empty">
        {{ t(loading ? 'assistant.draft.loading' : 'assistant.draft.none') }}
      </p>
    </template>
  </section>
</template>

<style scoped>
.draft h2 {
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-lg);
  overflow-wrap: anywhere;
}

.status,
.empty {
  color: var(--mb-color-text-muted);
}

.summary {
  margin-block: var(--mb-space-2) var(--mb-space-4);
  font-weight: 550;
}

.problems {
  padding: var(--mb-space-2) var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-danger-surface);
}

.review {
  margin-block-start: var(--mb-space-4);
}

.review-link {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-inline: 0.75rem;
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-highlight);
  box-shadow: inset 0 0 0 1px var(--mb-color-highlight-edge);
  color: var(--mb-color-on-highlight);
  font-size: var(--mb-font-size-sm);
  font-weight: 550;
  text-decoration: none;
  -webkit-user-select: none;
  user-select: none;
}

.review-link:focus-visible {
  outline: 2px solid var(--mb-color-focus);
  outline-offset: 2px;
}

@media (hover: hover) {
  .review-link:hover {
    background-color: var(--mb-color-highlight-hover);
  }
}
</style>
