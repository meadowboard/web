<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import LabelChips from '../views/LabelChips.vue';
import PriorityMark from '../views/PriorityMark.vue';
import StatusGlyph from '../views/StatusGlyph.vue';
import {
  loadPublicComments,
  loadPublicItem,
  PublicReadError,
  type PublicComment,
  type PublicItem,
} from './api.ts';
import { fullTime, relativeTime, shortDay, statusLabel } from './format.ts';
import { localToday } from '../views/releases.ts';
import { categoryOf } from './roadmap.ts';
import { usePublicProject } from './state.ts';

/** One item of a public project, read only: its fields, description, sub-items and comments. */
const props = defineProps<{ projectKey: string; number: string }>();
const i18n = useI18n();
const { t } = i18n;
const { snapshot } = usePublicProject();
const data = computed(() => snapshot.value!);
const key = computed(() => data.value.project.key);
const today = localToday();
const now = new Date();

/** The item comes from the project's copy; one that the copy doesn't hold is loaded by itself. */
const loaded = shallowRef<PublicItem | undefined>();
const missing = shallowRef(false);
const fromSnapshot = computed(() =>
  data.value.items.find((item) => String(item.number) === props.number),
);
const item = computed(() => fromSnapshot.value ?? loaded.value);

const comments = shallowRef<PublicComment[] | undefined>();
const commentsFailed = shallowRef(false);

watch(
  () => props.number,
  async (number) => {
    loaded.value = undefined;
    missing.value = false;
    comments.value = undefined;
    commentsFailed.value = false;
    const wanted = Number(number);
    if (!fromSnapshot.value) {
      try {
        const found = await loadPublicItem(props.projectKey, wanted);
        if (found.project_id === data.value.project.id) loaded.value = found;
        else missing.value = true;
      } catch (error) {
        missing.value = !(error instanceof PublicReadError) || error.failure.kind !== 'unreachable';
        if (!missing.value) commentsFailed.value = true;
      }
    }
    if (!item.value) {
      missing.value = true;
      return;
    }
    try {
      comments.value = await loadPublicComments(item.value.id);
    } catch {
      commentsFailed.value = true;
    }
  },
  { immediate: true },
);

const statuses = computed(() => new Map(data.value.statuses.map((status) => [status.id, status])));
const status = computed(() => (item.value ? statuses.value.get(item.value.status_id) : undefined));
const labels = computed(() =>
  item.value
    ? item.value.label_ids.flatMap((id) => data.value.labels.filter((label) => label.id === id))
    : [],
);
const release = computed(() =>
  data.value.releases.find((entry) => entry.id === item.value?.release_id),
);
const parent = computed(() =>
  data.value.items.find((entry) => entry.id === item.value?.parent_item_id),
);
const children = computed(() =>
  data.value.items
    .filter((entry) => item.value && entry.parent_item_id === item.value.id)
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)),
);
const itemPath = (number: number) => ({
  name: 'public-item',
  params: { projectKey: key.value, number: String(number) },
});

watch(
  item,
  (value) => {
    if (!value) return;
    document.title = t('app.documentTitle', {
      page: t('public.title.item', { ref: `${key.value}-${value.number}`, title: value.title }),
    });
  },
  { immediate: true },
);
</script>

<template>
  <article v-if="item" class="item" aria-labelledby="public-item-title">
    <header class="item-header">
      <p class="crumbs">
        <RouterLink :to="{ name: 'public-roadmap', params: { projectKey: key } }" class="back">
          <MbIcon name="chevron-end" class="back-icon" />
          {{ t('public.item.back') }}
        </RouterLink>
        <span class="ref" translate="no">{{ key }}-{{ item.number }}</span>
      </p>
      <p v-if="parent" class="parent">
        {{ t('public.item.parent') }}
        <RouterLink :to="itemPath(parent.number)">{{ parent.title }}</RouterLink>
      </p>
      <h1 id="public-item-title" class="item-title" tabindex="-1">{{ item.title }}</h1>
    </header>

    <dl class="fields">
      <div class="field">
        <dt>{{ t('item.field.status') }}</dt>
        <dd class="with-mark">
          <StatusGlyph :category="categoryOf(item, statuses)" />
          {{ statusLabel(i18n, status) }}
        </dd>
      </div>
      <div class="field">
        <dt>{{ t('item.field.priority') }}</dt>
        <dd class="with-mark">
          <PriorityMark :priority="item.priority" />
          {{ t('items.priority', { priority: item.priority }) }}
        </dd>
      </div>
      <div v-if="release" class="field">
        <dt>{{ t('public.item.release') }}</dt>
        <dd class="with-mark">
          <MbIcon name="release" />
          {{ release.name }}
        </dd>
      </div>
      <div v-if="item.start_on || item.due_on" class="field">
        <dt>{{ t('public.item.dates') }}</dt>
        <dd>
          <template v-if="item.start_on && item.due_on">
            {{
              t('public.item.dateRange', {
                start: shortDay(i18n, item.start_on, today),
                due: shortDay(i18n, item.due_on, today),
              })
            }}
          </template>
          <template v-else-if="item.due_on">
            {{ t('public.item.dueOn', { date: shortDay(i18n, item.due_on, today) }) }}
          </template>
          <template v-else-if="item.start_on">
            {{ t('public.item.startsOn', { date: shortDay(i18n, item.start_on, today) }) }}
          </template>
        </dd>
      </div>
      <div v-if="labels.length" class="field field--wide">
        <dt>{{ t('public.item.labels') }}</dt>
        <dd><LabelChips :labels="labels" /></dd>
      </div>
    </dl>

    <section class="body" :aria-label="t('public.item.description')">
      <MarkdownView v-if="item.body_md.trim()" :source="item.body_md" :heading-level="1" />
      <p v-else class="quiet">{{ t('public.item.noDescription') }}</p>
    </section>

    <section v-if="children.length" class="section" aria-labelledby="public-item-children">
      <h2 id="public-item-children" class="section-heading">
        {{ t('public.item.subItems', { count: children.length }) }}
      </h2>
      <ul class="children">
        <li v-for="child in children" :key="child.id" class="child">
          <StatusGlyph :category="categoryOf(child, statuses)" />
          <RouterLink :to="itemPath(child.number)">{{ child.title }}</RouterLink>
          <span class="ref" translate="no">{{ key }}-{{ child.number }}</span>
        </li>
      </ul>
    </section>

    <section class="section" aria-labelledby="public-item-comments">
      <h2 id="public-item-comments" class="section-heading">
        {{ t('public.item.comments') }}
        <span v-if="comments" class="count">{{
          t('public.count', { count: comments.length })
        }}</span>
      </h2>
      <p v-if="commentsFailed" class="quiet">{{ t('public.item.commentsOffline') }}</p>
      <p v-else-if="!comments" class="quiet" role="status">{{ t('public.loading') }}</p>
      <p v-else-if="comments.length === 0" class="quiet">{{ t('public.item.noComments') }}</p>
      <ol v-else class="comments">
        <li v-for="comment in comments" :key="comment.id" class="comment">
          <p class="comment-meta">
            <time :datetime="comment.created_at" :title="fullTime(i18n, comment.created_at)">
              {{ relativeTime(i18n, comment.created_at, now) }}
            </time>
            <span v-if="comment.edited_at">{{ t('public.item.edited') }}</span>
          </p>
          <div class="comment-body">
            <MarkdownView :source="comment.body_md" :heading-level="2" />
          </div>
        </li>
      </ol>
    </section>
  </article>

  <section v-else-if="missing" class="missing" aria-labelledby="public-item-missing">
    <h1 id="public-item-missing" class="missing-heading" tabindex="-1">
      {{ t('public.item.missingHeading') }}
    </h1>
    <p class="quiet">{{ t('public.item.missingBody', { ref: `${key}-${number}` }) }}</p>
    <RouterLink :to="{ name: 'public-roadmap', params: { projectKey: key } }">
      {{ t('public.item.back') }}
    </RouterLink>
  </section>

  <p v-else class="quiet" role="status">{{ t('public.loading') }}</p>
</template>

<style scoped>
.item {
  display: grid;
  gap: var(--mb-space-6);
  max-inline-size: 46rem;
}

.item-header {
  display: grid;
  gap: var(--mb-space-2);
}

.crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
  margin: 0;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-block-size: var(--mb-control-md);
  margin-inline-start: calc(-1 * var(--mb-space-1));
  padding-inline: var(--mb-space-1) var(--mb-space-2);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-weight: 550;
  text-decoration: none;
}

@media (hover: hover) {
  .back:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

/* "Back" points to the start of the line: the end chevron, turned around. */
.back-icon {
  transform: scaleX(-1);
}

:dir(rtl) .back-icon {
  transform: none;
}

.ref {
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.parent {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.parent a,
.child a,
.missing a {
  color: var(--mb-color-link);
}

.item-title {
  margin: 0;
  font-size: var(--mb-font-size-xl);
  font-weight: 620;
  line-height: var(--mb-line-height-xl);
  letter-spacing: -0.015em;
  text-wrap: balance;
  overflow-wrap: anywhere;
}

.item-title:focus,
.missing-heading:focus {
  outline: none;
}

.fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr));
  gap: var(--mb-space-3) var(--mb-space-4);
  margin: 0;
  padding: var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
}

.field {
  display: grid;
  align-content: start;
  gap: var(--mb-space-1);
}

.field--wide {
  grid-column: 1 / -1;
}

.field dt {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.field dd {
  margin: 0;
}

.with-mark {
  display: flex;
  align-items: center;
  gap: var(--mb-space-1-5);
}

.body {
  font-size: var(--mb-font-size-md);
  line-height: var(--mb-line-height-md);
}

.body :deep(> :first-child) {
  margin-block-start: 0;
}

.quiet {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.section {
  display: grid;
  gap: var(--mb-space-3);
}

.section-heading {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin: 0;
  font-size: var(--mb-font-size-lg);
  font-weight: 620;
}

.count {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
  font-weight: 450;
}

.children,
.comments {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.child {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: var(--mb-space-2);
  padding-block: var(--mb-space-1-5);
  border-block-end: 1px solid var(--mb-color-hairline);
}

/* Comments hang off a rail, like the item's trace in the app. */
.comments {
  gap: var(--mb-space-4);
  padding-inline-start: var(--mb-space-4);
  border-inline-start: 1px solid var(--mb-color-hairline);
}

.comment {
  display: grid;
  gap: var(--mb-space-1);
}

.comment-meta {
  display: flex;
  gap: var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.comment-body {
  font-size: var(--mb-font-size-md);
}

.comment-body :deep(> :first-child) {
  margin-block-start: 0;
}

.comment-body :deep(> :last-child) {
  margin-block-end: 0;
}

.missing {
  display: grid;
  justify-items: start;
  gap: var(--mb-space-3);
}

.missing-heading {
  margin: 0;
  font-family: var(--mb-font-display);
  font-size: var(--mb-font-size-display);
  letter-spacing: -0.025em;
}

@media (forced-colors: active) {
  .fields {
    border-color: CanvasText;
  }
}
</style>
