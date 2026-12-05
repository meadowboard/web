<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { findSimilarItems, type SimilarItem } from '../connection/similar.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { useEngine, useRecords, type ItemLink, type Project } from '../workspace/index.ts';

/**
 * Items whose meaning is close to this one, found with the workspace's embedding model on
 * request (never on every visit, since the search may send the item's text to the provider).
 */
const props = defineProps<{ itemId: string; readOnly: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const headingId = useId();

const projects = useRecords<Project>('project');
const links = useRecords<ItemLink>('item_link');
const projectsById = computed(() => new Map(projects.value.map((p) => [p.id, p])));

const results = ref<SimilarItem[]>();
const problem = ref<string>();
const busy = ref(false);
const list = ref<HTMLElement>();

// Another item, another search.
watch(
  () => props.itemId,
  () => {
    results.value = undefined;
    problem.value = undefined;
  },
);

const percent = computed(
  () => new Intl.NumberFormat(formattingLocale(i18n.locale.value), { style: 'percent' }),
);

function reference(result: SimilarItem): string | undefined {
  const project = projectsById.value.get(result.item.project_id);
  return project && result.item.number != null ? `${project.key}-${result.item.number}` : undefined;
}

/** Whether the two items are already linked as duplicates, either way round. */
function linked(otherId: string): boolean {
  return links.value.some(
    (link) =>
      link.kind === 'duplicates' &&
      ((link.from_item_id === props.itemId && link.to_item_id === otherId) ||
        (link.from_item_id === otherId && link.to_item_id === props.itemId)),
  );
}

async function find() {
  if (busy.value) return;
  busy.value = true;
  problem.value = undefined;
  const answer = await findSimilarItems({ itemId: props.itemId });
  busy.value = false;
  if (answer.kind === 'problem') {
    results.value = undefined;
    problem.value = answer.reasonKey;
    return;
  }
  results.value = answer.results;
  announce(t('similar.found', { count: answer.results.length }));
}

async function markDuplicate(result: SimilarItem) {
  await engine.mutate('linkItems', {
    from_item_id: props.itemId,
    to_item_id: result.item.id,
    kind: 'duplicates',
  });
  announce(t('similar.marked', { title: result.item.title }));
  await nextTick();
  list.value?.querySelector<HTMLElement>(`[data-similar="${result.item.id}"] a`)?.focus();
}
</script>

<template>
  <section class="similar" :aria-labelledby="headingId">
    <h2 :id="headingId">{{ t('similar.heading') }}</h2>
    <p v-if="!results && !problem" class="hint">{{ t('similar.help') }}</p>
    <p v-if="problem === 'search.embeddings_unavailable'" class="hint" role="alert">
      {{ t('similar.unavailable') }}
      <RouterLink :to="{ name: 'models' }">{{ t('similar.setUp') }}</RouterLink>
    </p>
    <p v-else-if="problem" class="hint" role="alert">{{ t('similar.failed') }}</p>
    <template v-if="results">
      <p v-if="results.length === 0" class="hint">{{ t('similar.none') }}</p>
      <ul v-else ref="list" class="list">
        <li v-for="result in results" :key="result.item.id" :data-similar="result.item.id">
          <span class="target">
            <span v-if="reference(result)" class="reference" translate="no">{{
              reference(result)
            }}</span
            >{{ ' ' }}
            <RouterLink
              v-if="projectsById.get(result.item.project_id)"
              :to="{
                name: 'item',
                params: {
                  projectKey: projectsById.get(result.item.project_id)!.key,
                  itemId: result.item.id,
                },
              }"
              >{{ result.item.title }}</RouterLink
            >
            <span v-else>{{ result.item.title }}</span>
          </span>
          <span class="score">{{
            t('similar.score', { score: percent.format(result.score) })
          }}</span>
          <span v-if="linked(result.item.id)" class="hint">{{ t('similar.isDuplicate') }}</span>
          <MbButton
            v-else-if="!readOnly"
            variant="secondary"
            size="sm"
            :aria-label="t('similar.markLabel', { title: result.item.title })"
            @click="markDuplicate(result)"
            >{{ t('similar.mark') }}</MbButton
          >
        </li>
      </ul>
    </template>
    <div>
      <MbButton variant="secondary" :busy="busy" @click="find">{{
        t(results ? 'similar.again' : 'similar.find')
      }}</MbButton>
    </div>
  </section>
</template>

<style scoped>
.similar {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

.similar h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.target {
  flex: 1 1 16rem;
  min-inline-size: 0;
}

.reference {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.score {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-variant-numeric: tabular-nums;
}
</style>
