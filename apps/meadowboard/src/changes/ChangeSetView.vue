<script setup lang="ts">
import { MbDiffList, type DiffListLabels } from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import {
  getChangeSet,
  previewChangeSet,
  type ChangeSet,
  type ChangeSetPreview,
} from '../connection/change-sets.ts';
import {
  getConfig,
  getConfigSchema,
  type ConfigSchema,
  type WorkspaceConfig,
} from '../connection/config.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import NotFoundView from '../views/NotFoundView.vue';
import { useRecords, useServerEvents, type Actor } from '../workspace/index.ts';
import { describeChangeSet } from './describe.ts';
import { ago } from './when.ts';

const props = defineProps<{ changeSetId: string }>();

const i18n = useI18n();
const { t } = i18n;
const me = useMe();
const actors = useRecords<Actor>('actor');
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));

const set = ref<ChangeSet>();
const config = ref<WorkspaceConfig>();
const schema = ref<ConfigSchema>();
const notFound = ref(false);
const failed = ref(false);

usePageTitle(() => set.value?.title ?? t('changes.heading'));

const preview = ref<ChangeSetPreview>();
/** A preview request is in flight. */
const previewing = ref(false);
/** The workspace changed since the preview on screen. */
const stale = ref(false);
let previewRun = 0;

async function runPreview() {
  if (set.value?.status !== 'open') {
    preview.value = undefined;
    return;
  }
  const run = ++previewRun;
  previewing.value = true;
  const [answer, c] = await Promise.all([previewChangeSet(props.changeSetId), getConfig()]);
  if (run !== previewRun) return;
  previewing.value = false;
  stale.value = false;
  if (c.kind === 'ok') config.value = c.value;
  // A failed preview keeps the last one; the steps alone still describe the set.
  if (answer.kind === 'ok') preview.value = answer.value;
}

async function load() {
  const [s, c, sc] = await Promise.all([
    getChangeSet(props.changeSetId),
    getConfig(),
    getConfigSchema(),
  ]);
  if (s.kind === 'problem') {
    notFound.value = s.reasonKey === 'change_set.not_found' || s.status === 404;
    failed.value = !notFound.value;
    return;
  }
  const changed = set.value?.version !== s.value.version || set.value?.status !== s.value.status;
  set.value = s.value;
  if (c.kind === 'ok') config.value = c.value;
  if (sc.kind === 'ok') schema.value = sc.value;
  if (changed || !preview.value) await runPreview();
}
watch(
  () => props.changeSetId,
  () => {
    set.value = undefined;
    preview.value = undefined;
    notFound.value = false;
    failed.value = false;
    void load();
  },
  { immediate: true },
);
useServerEvents(
  (event) => event.type.startsWith('change_set.') && event.subject.id === props.changeSetId,
  () => void load(),
);

/** Configuration events change what applying the set would do. */
const CONFIG_EVENTS = [
  'project.',
  'status.',
  'label.',
  'cycle.',
  'release.',
  'team.',
  'view.',
  'field.',
  'automation.',
  'settings.',
];
let staleTimer: ReturnType<typeof setTimeout> | undefined;
function previewWhenVisible() {
  if (document.visibilityState === 'visible') void runPreview();
}
useServerEvents(CONFIG_EVENTS, () => {
  if (set.value?.status !== 'open') return;
  stale.value = true;
  clearTimeout(staleTimer);
  staleTimer = setTimeout(previewWhenVisible, 1000);
});
function onVisible() {
  if (stale.value && !previewing.value) previewWhenVisible();
}
document.addEventListener('visibilitychange', onVisible);
onBeforeUnmount(() => {
  clearTimeout(staleTimer);
  document.removeEventListener('visibilitychange', onVisible);
});

const name = (id: string | null | undefined) =>
  (id && actorById.value.get(id)?.display_name) || t('changes.someone');

const described = computed(() =>
  set.value
    ? describeChangeSet(set.value.steps, preview.value, config.value, schema.value, {
        t: (key, values) => i18n.t(key, values),
        has: (key) => i18n.has(key),
        n: (value) => i18n.n(value),
        list: (items) => i18n.list(items),
        actorName: (id) => actorById.value.get(id)?.display_name,
        canApply: canApplyChanges(me.value),
      })
    : undefined,
);

const labels = computed<DiffListLabels>(() => ({
  was: t('diff.was'),
  now: t('diff.now'),
  showDetails: (count) => t('diff.showDetails', { count }),
}));

const author = computed(() => actorById.value.get(set.value?.author_actor_id ?? ''));

const problemCount = computed(() => described.value?.problems.length ?? 0);
const stateText = computed(() => {
  const s = set.value;
  if (!s || s.status !== 'open') return '';
  if (stale.value) return t('changes.state.stale');
  if (previewing.value) return t('changes.state.checking');
  if (!preview.value) return t('changes.state.unchecked');
  if (problemCount.value > 0) return t('changes.state.problems', { count: problemCount.value });
  return canApplyChanges(me.value) ? t('changes.state.checked') : t('changes.state.member');
});

const entryDomId = (id: string) => `change-${id}`;
function focusEntry(id: string) {
  document.getElementById(entryDomId(id))?.focus();
}

const byline = computed(() => {
  const s = set.value;
  if (!s) return '';
  const when = ago(s.created_at, formattingLocale(i18n.locale.value));
  return s.on_behalf_of_actor_id && s.on_behalf_of_actor_id !== s.author_actor_id
    ? t('changes.detail.bylineFor', {
        author: name(s.author_actor_id),
        principal: name(s.on_behalf_of_actor_id),
        when,
      })
    : t('changes.detail.byline', { author: name(s.author_actor_id), when });
});
</script>

<template>
  <NotFoundView v-if="notFound" />
  <div v-else class="change-set">
    <nav class="crumbs" :aria-label="t('changes.detail.breadcrumb')">
      <RouterLink :to="{ name: 'changes' }">{{ t('changes.heading') }}</RouterLink>
    </nav>
    <p v-if="failed" class="hint">{{ t('changes.loadFailed') }}</p>
    <p v-else-if="!set" class="hint" aria-busy="true">{{ t('changes.loading') }}</p>
    <template v-else>
      <div class="heading">
        <h1 tabindex="-1" translate="no">{{ set.title }}</h1>
        <span class="status">{{ t(`changes.status.${set.status}`) }}</span>
      </div>
      <p class="byline">{{ byline }}</p>
      <section
        v-if="set.rationale_md"
        class="why"
        :class="{ agent: author?.kind === 'agent' }"
        aria-labelledby="change-set-why"
      >
        <h2 id="change-set-why">{{ t('changes.detail.why') }}</h2>
        <MarkdownView :source="set.rationale_md" translate="no" />
      </section>
      <p v-if="described?.summary" class="summary">{{ described.summary }}</p>
      <div
        v-if="described && problemCount > 0"
        role="group"
        class="problems"
        aria-labelledby="change-set-problems"
      >
        <h2 id="change-set-problems">
          {{ t('changes.problems.heading', { count: problemCount }) }}
        </h2>
        <ul>
          <li v-for="problem in described.problems" :key="problem.entryId">
            <a
              :href="`#${entryDomId(problem.entryId)}`"
              translate="no"
              @click.prevent="focusEntry(problem.entryId)"
              >{{ problem.title }}</a
            >
            <span class="problem-text">{{ ` ${problem.text}` }}</span>
          </li>
        </ul>
      </div>
      <h2 class="mb-visually-hidden">{{ t('changes.detail.changes') }}</h2>
      <MbDiffList
        v-if="described"
        :sections="described.sections"
        :labels="labels"
        :heading-level="3"
        :proposed="set.status === 'open'"
        :class="{ discarded: set.status === 'discarded' }"
        :aria-busy="previewing || undefined"
      >
        <template #subject="{ entry }">
          <span :id="entryDomId(entry.id)" class="subject" tabindex="-1" translate="no">{{
            entry.title
          }}</span>
        </template>
      </MbDiffList>
      <div v-if="stateText" class="decision">
        <p class="state" role="status">{{ stateText }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.change-set {
  max-inline-size: 46rem;
}

.crumbs {
  margin-block-end: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-2) var(--mb-space-3);
}

.heading h1 {
  margin: 0;
  overflow-wrap: anywhere;
}

.status {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.byline,
.hint {
  color: var(--mb-color-text-muted);
}

.why {
  margin-block: var(--mb-space-4);
}

.why h2 {
  margin: 0 0 var(--mb-space-1);
  font-size: var(--mb-font-size-sm);
}

.summary {
  margin-block: var(--mb-space-4);
  font-weight: 550;
}

.why.agent {
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-agent-line);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-agent-soft);
}

.problems {
  margin-block: var(--mb-space-4);
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-danger);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-danger-surface);
}

.problems h2 {
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-base);
}

.problems ul {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.problems li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-2);
}

.problems a {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  font-weight: 550;
}

.subject:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--mb-color-focus);
  outline-offset: 2px;
}

.decision {
  position: sticky;
  inset-block-end: 0;
  margin-block-start: var(--mb-space-6);
  padding-block: var(--mb-space-3) calc(var(--mb-space-3) + env(safe-area-inset-bottom, 0px));
  border-block-start: 1px solid var(--mb-color-hairline);
  background: var(--mb-color-bg);
}

.state {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.discarded {
  opacity: 0.75;
}
</style>
