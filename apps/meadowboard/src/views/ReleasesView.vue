<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbIconButton, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import { useEngine, useRecords, type Project, type Release } from '../workspace/index.ts';
import NotFoundView from './NotFoundView.vue';
import ProjectHeader from './ProjectHeader.vue';
import { useFavorites } from './favorites.ts';
import { useProgress } from './progress.ts';
import ReleaseDialog from './ReleaseDialog.vue';
import { formatDay, formatShipped, isOverdue, localToday, useProjectReleases } from './releases.ts';
import ShipReleaseDialog from './ShipReleaseDialog.vue';
import EmptyState from './EmptyState.vue';
import ShowMore from './ShowMore.vue';
import { useShowMore } from './show-more.ts';
import MarkdownView from '../markdown/MarkdownView.vue';

const props = defineProps<{ projectKey: string }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const id = useId();

const projects = useRecords<Project>('project');
const project = computed(() => projects.value.find((p) => p.key === props.projectKey));
const archived = computed(() => Boolean(project.value?.archived_at));
const releases = useProjectReleases(() => project.value?.id);
const progress = useProgress((item) => item.release_id);
const today = localToday();
const favorites = useFavorites();
const { shown, next, more, reveal } = useShowMore(10);

const groups = computed(() => [
  { key: 'unreleased', heading: t('releases.unreleased'), list: releases.value.unreleased },
  { key: 'released', heading: t('releases.released'), list: releases.value.released },
]);

// A link to one release (as from a favourite) brings it into view and puts focus on its name,
// once the release is on the page.
const route = useRoute();
let focused = false;
watch(
  () => releases.value.unreleased.length + releases.value.released.length,
  async () => {
    const wanted = route.query.release;
    if (focused || typeof wanted !== 'string') return;
    for (const { key, list } of groups.value)
      reveal(
        list.findIndex((release) => release.id === wanted),
        key,
      );
    await nextTick();
    const heading = page.value?.querySelector<HTMLElement>(
      `[data-release="${CSS.escape(wanted)}"] h3`,
    );
    if (!heading || focused) return;
    focused = true;
    heading.scrollIntoView({ block: 'center' });
    heading.focus();
  },
  { immediate: true, flush: 'post' },
);

usePageTitle(() =>
  project.value ? t('releases.pageTitle', { project: project.value.name }) : t('notFound.heading'),
);

const countsOf = (release: Release) => progress.value.get(release.id) ?? { open: 0, done: 0 };

function progressText(release: Release): string {
  const { open, done } = countsOf(release);
  return open + done > 0 ? t('releases.progress', { open, done }) : t('releases.progressEmpty');
}

function dateText(release: Release): string {
  if (release.released_at) {
    return t('releases.shippedOn', { date: formatShipped(i18n, release.released_at) });
  }
  if (release.target_on)
    return t('releases.targetOn', { date: formatDay(i18n, release.target_on) });
  return t('releases.noTarget');
}

const page = ref<HTMLElement>();
const editing = ref(false);
const editingRelease = ref<Release>();
const shipping = ref(false);
const shippingRelease = ref<Release>();
const deleting = ref<Release>();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (open) => {
    if (!open) deleting.value = undefined;
  },
});

const shipTargets = computed(() =>
  releases.value.unreleased.filter((r) => r.id !== shippingRelease.value?.id),
);

function startCreate() {
  editingRelease.value = undefined;
  editing.value = true;
}

function startShip(release: Release) {
  shippingRelease.value = release;
  shipping.value = true;
}

function menuItems(release: Release) {
  return [
    { id: 'edit', label: t('releases.edit') },
    ...(release.released_at ? [{ id: 'reopen', label: t('releases.reopen') }] : []),
    { id: 'delete', label: t('releases.delete') },
  ];
}

/** Moves focus to the release's row after it changes group, or to New release. */
async function focusRelease(release: Release) {
  await nextTick();
  const row = page.value?.querySelector<HTMLElement>(`[data-release="${release.id}"] h3`);
  (row ?? page.value?.querySelector<HTMLElement>('[data-release-new]'))?.focus();
}

async function onMenu(release: Release, action: string) {
  if (action === 'edit') {
    editingRelease.value = release;
    editing.value = true;
  } else if (action === 'reopen') {
    await engine.mutate('reopenRelease', { release_id: release.id });
    announce(t('releases.reopened', { name: release.name }));
    await focusRelease(release);
  } else if (action === 'delete') {
    deleting.value = release;
  }
}

async function deleteRelease() {
  const release = deleting.value;
  if (!release) return;
  deleting.value = undefined;
  await engine.mutate('deleteRelease', { release_id: release.id });
  announce(t('releases.deleted', { name: release.name }));
  await nextTick();
  page.value?.querySelector<HTMLElement>('[data-release-new]')?.focus();
}
</script>

<template>
  <div v-if="project" ref="page">
    <ProjectHeader :project="project" :page="t('releases.heading')" :help="t('releases.help')" />
    <div v-if="!archived" class="tools">
      <MbButton variant="highlight" data-release-new @click="startCreate">
        <MbIcon name="plus" />
        {{ t('releases.new') }}
      </MbButton>
    </div>
    <EmptyState
      v-if="releases.unreleased.length + releases.released.length === 0"
      :heading="t('releases.emptyHeading')"
      >{{ t('releases.emptyBody') }}</EmptyState
    >
    <template v-else>
      <section
        v-for="group in groups"
        v-show="group.list.length > 0"
        :key="group.key"
        :aria-labelledby="`${id}-${group.key}`"
        class="group"
      >
        <h2 :id="`${id}-${group.key}`">
          {{ group.heading }}
          <span class="count">{{ t('releases.count', { count: group.list.length }) }}</span>
        </h2>
        <ul class="list">
          <li
            v-for="release in shown(group.list, group.key)"
            :key="release.id"
            :data-release="release.id"
            class="release"
          >
            <div class="summary">
              <h3 tabindex="-1">{{ release.name }}</h3>
              <p class="meta">
                <span>{{ dateText(release) }}</span>
                <span v-if="isOverdue(release, today)" class="overdue">
                  <MbIcon name="alert" />
                  {{ t('releases.overdue') }}
                </span>
              </p>
              <div class="progress-row">
                <progress
                  v-if="countsOf(release).open + countsOf(release).done > 0"
                  :id="`${id}-${release.id}-bar`"
                  :value="countsOf(release).done"
                  :max="countsOf(release).open + countsOf(release).done"
                  :aria-label="t('releases.progressLabel', { name: release.name })"
                  :aria-describedby="`${id}-${release.id}-progress`"
                />
                <span :id="`${id}-${release.id}-progress`" class="progress-text">{{
                  progressText(release)
                }}</span>
              </div>
              <details v-if="release.description_md?.trim()" class="notes" data-release-notes>
                <summary>
                  {{ t('releases.notes') }}
                  <span class="mb-visually-hidden">{{ release.name }}</span>
                </summary>
                <MarkdownView :source="release.description_md" :heading-level="4" />
              </details>
            </div>
            <div class="actions">
              <RouterLink
                class="chart-link"
                :to="{
                  name: 'insights',
                  params: { projectKey: project.key },
                  query: { release: release.id },
                }"
                :aria-label="t('releases.burnUpFor', { name: release.name })"
                >{{ t('releases.burnUp') }}</RouterLink
              >
              <template v-if="!archived">
                <MbIconButton
                  icon="star"
                  size="sm"
                  :label="t('releases.favorite', { name: release.name })"
                  :pressed="favorites.isFavorite('release', release.id)"
                  @update:pressed="
                    favorites.setFavorite('release', release.id, $event, release.name)
                  "
                />

                <MbButton
                  v-if="!release.released_at"
                  variant="secondary"
                  @click="startShip(release)"
                >
                  {{ t('releases.ship') }}
                  <span class="mb-visually-hidden">{{ release.name }}</span>
                </MbButton>
                <MbMenuButton
                  :items="menuItems(release)"
                  variant="quiet"
                  align="end"
                  @select="(action: string) => onMenu(release, action)"
                >
                  <MbIcon name="more" />
                  <span class="mb-visually-hidden">{{
                    t('releases.more', { name: release.name })
                  }}</span>
                </MbMenuButton>
              </template>
            </div>
          </li>
        </ul>
        <ShowMore :count="next(group.list, group.key)" @more="more(group.key)" />
      </section>
    </template>
    <ReleaseDialog v-model:open="editing" :project="project" :release="editingRelease" />
    <ShipReleaseDialog
      v-model:open="shipping"
      :release="shippingRelease"
      :unfinished="shippingRelease ? countsOf(shippingRelease).open : 0"
      :others="shipTargets"
      @shipped="focusRelease"
    />
    <MbDialog
      v-model:open="confirmingDelete"
      :title="t('releases.deleteTitle', { name: deleting?.name ?? '' })"
      :description="t('releases.deleteDescription')"
      :close-label="t('releases.deleteClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleting = undefined">{{
          t('releases.deleteCancel')
        }}</MbButton>
        <MbButton variant="danger" @click="deleteRelease">{{
          t('releases.deleteConfirm')
        }}</MbButton>
      </template>
    </MbDialog>
  </div>
  <NotFoundView v-else />
</template>

<style scoped>
.notes {
  margin-block-start: var(--mb-space-2);
}

.notes summary {
  inline-size: fit-content;
  min-block-size: 24px;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  cursor: pointer;
}

.notes summary:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.tools {
  margin-block-end: var(--mb-space-4);
}

.group + .group {
  margin-block-start: var(--mb-space-5);
}

.group h2 {
  display: flex;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.count {
  color: var(--mb-color-text-muted);
  font-weight: normal;
  font-variant-numeric: tabular-nums;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.release {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.summary {
  display: grid;
  flex: 1 1 18rem;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

.summary h3 {
  margin: 0;
  font-size: var(--mb-font-size-md);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-3);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

/* Overdue shows as an icon and a word, not colour alone. */
.overdue {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  color: var(--mb-color-danger);
  font-weight: 600;

  --mb-icon-size: 0.875rem;
}

.progress-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
}

progress {
  flex: 0 1 12rem;
  inline-size: 12rem;
  block-size: 0.375rem;
  border: 0;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
  overflow: hidden;
  appearance: none;
}

progress::-webkit-progress-bar {
  background-color: var(--mb-color-surface);
}

progress::-webkit-progress-value {
  background-color: var(--mb-color-accent);
}

progress::-moz-progress-bar {
  background-color: var(--mb-color-accent);
}

@media (forced-colors: active) {
  progress {
    border: 1px solid CanvasText;
  }
}

.progress-text {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}

.actions {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
}

.chart-link {
  font-size: var(--mb-font-size-sm);
}
</style>
