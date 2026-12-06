<script setup lang="ts">
import { MbDiffList, type DiffListLabels } from '@meadowboard/ui';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { getChangeSet, type ChangeSet } from '../connection/change-sets.ts';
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
  set.value = s.value;
  if (c.kind === 'ok') config.value = c.value;
  if (sc.kind === 'ok') schema.value = sc.value;
}
watch(() => props.changeSetId, load, { immediate: true });
useServerEvents(
  (event) => event.type.startsWith('change_set.') && event.subject.id === props.changeSetId,
  () => void load(),
);

const name = (id: string | null | undefined) =>
  (id && actorById.value.get(id)?.display_name) || t('changes.someone');

const described = computed(() =>
  set.value
    ? describeChangeSet(set.value.steps, undefined, config.value, schema.value, {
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
      <section v-if="set.rationale_md" class="why" aria-labelledby="change-set-why">
        <h2 id="change-set-why">{{ t('changes.detail.why') }}</h2>
        <MarkdownView :source="set.rationale_md" translate="no" />
      </section>
      <p v-if="described?.summary" class="summary">{{ described.summary }}</p>
      <h2 class="mb-visually-hidden">{{ t('changes.detail.changes') }}</h2>
      <MbDiffList
        v-if="described"
        :sections="described.sections"
        :labels="labels"
        :heading-level="3"
        :proposed="set.status === 'open'"
        :class="{ discarded: set.status === 'discarded' }"
      />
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

.discarded {
  opacity: 0.75;
}
</style>
