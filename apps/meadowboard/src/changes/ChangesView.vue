<script setup lang="ts">
import { MbButton, MbTabs } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { listChangeSets, type ChangeSet, type ChangeSetStatus } from '../connection/change-sets.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, useServerEvents, type Actor } from '../workspace/index.ts';
import { ago } from './when.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';

const { t, locale } = useI18n();
usePageTitle(() => t('changes.heading'));
const route = useRoute();
const router = useRouter();
const me = useMe();
const account = useAccount();
const actors = useRecords<Actor>('actor');
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));

const TABS: { id: string; status: ChangeSetStatus }[] = [
  { id: 'waiting', status: 'open' },
  { id: 'applied', status: 'applied' },
  { id: 'discarded', status: 'discarded' },
];
const tab = computed({
  get: () => TABS.find((x) => x.status === route.query.status)?.id ?? 'waiting',
  set: (id: string) => {
    const status = TABS.find((x) => x.id === id)?.status ?? 'open';
    void router.replace({ query: status === 'open' ? {} : { status } });
  },
});
const status = computed(() => TABS.find((x) => x.id === tab.value)!.status);

const sets = ref<ChangeSet[]>();
const cursor = ref<string | null>(null);
const failed = ref(false);
const loadingMore = ref(false);
const waitingCount = ref<number>();

async function load() {
  if (!account) return;
  const answer = await listChangeSets({ status: status.value });
  failed.value = answer.kind === 'problem';
  if (answer.kind !== 'ok') return;
  sets.value = answer.value.change_sets;
  cursor.value = answer.value.next_cursor;
  if (status.value === 'open') waitingCount.value = answer.value.change_sets.length;
}
async function loadWaitingCount() {
  if (!account || status.value === 'open') return;
  const answer = await listChangeSets({ status: 'open', limit: 100 });
  if (answer.kind === 'ok') waitingCount.value = answer.value.change_sets.length;
}
async function more() {
  if (!cursor.value) return;
  loadingMore.value = true;
  const answer = await listChangeSets({ status: status.value, cursor: cursor.value });
  loadingMore.value = false;
  if (answer.kind !== 'ok') return;
  sets.value = [...(sets.value ?? []), ...answer.value.change_sets];
  cursor.value = answer.value.next_cursor;
}
watch(
  status,
  () => {
    sets.value = undefined;
    void load();
    void loadWaitingCount();
  },
  { immediate: true },
);
useServerEvents('change_set.', () => {
  void load();
  void loadWaitingCount();
});

const tabs = computed(() => [
  {
    id: 'waiting',
    label:
      waitingCount.value === undefined
        ? t('changes.tab.waiting')
        : t('changes.tab.waitingCount', { count: waitingCount.value }),
  },
  { id: 'applied', label: t('changes.tab.applied') },
  { id: 'discarded', label: t('changes.tab.discarded') },
]);

const name = (id: string | null | undefined) =>
  (id && actorById.value.get(id)?.display_name) || t('changes.someone');

function byline(set: ChangeSet): string {
  const when = ago(set.created_at, formattingLocale(locale.value));
  const count = set.steps.length;
  return set.on_behalf_of_actor_id && set.on_behalf_of_actor_id !== set.author_actor_id
    ? t('changes.row.bylineFor', {
        author: name(set.author_actor_id),
        principal: name(set.on_behalf_of_actor_id),
        count,
        when,
      })
    : t('changes.row.byline', { author: name(set.author_actor_id), count, when });
}

const intro = computed(() =>
  canApplyChanges(me.value) ? t('changes.intro') : t('changes.introMember'),
);

/** J and K move between change sets, from anywhere on the page but a field; Enter opens one. */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!singleKeyShortcuts.value) return;
  const key = event.key.toLowerCase();
  if (key !== 'j' && key !== 'k') return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  const links = [...document.querySelectorAll<HTMLElement>('.sets a.set')];
  if (links.length === 0) return;
  const current = links.indexOf(document.activeElement as HTMLElement);
  const next =
    current === -1
      ? key === 'j'
        ? 0
        : links.length - 1
      : Math.max(0, Math.min(links.length - 1, current + (key === 'j' ? 1 : -1)));
  event.preventDefault();
  links[next]!.focus();
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
</script>

<template>
  <h1 tabindex="-1">{{ t('changes.heading') }}</h1>
  <p class="intro">{{ intro }}</p>
  <p v-if="!account" class="hint">{{ t('changes.noServer') }}</p>
  <MbTabs v-else v-model="tab" :tabs="tabs" :label="t('changes.tabs')">
    <template v-for="item in TABS" :key="item.id" #[item.id]>
      <template v-if="item.id !== tab" />
      <p v-else-if="failed" class="hint">{{ t('changes.loadFailed') }}</p>
      <p v-else-if="!sets" class="hint" aria-busy="true">{{ t('changes.loading') }}</p>
      <div v-else-if="sets.length === 0" class="empty">
        <p class="empty-title">{{ t(`changes.empty.${item.id}.title`) }}</p>
        <p>{{ t(`changes.empty.${item.id}.body`) }}</p>
      </div>
      <template v-else>
        <ul class="sets">
          <li v-for="set in sets" :key="set.id">
            <RouterLink class="set" :to="{ name: 'change-set', params: { changeSetId: set.id } }">
              <span class="title" translate="no">{{ set.title }}</span>
              <span class="meta">{{ byline(set) }}</span>
              <span v-if="set.reverts_change_set_id" class="meta">{{
                t('changes.row.reverts')
              }}</span>
              <span v-if="set.status === 'applied'" class="meta">{{
                t('changes.row.appliedBy', { actor: name(set.applied_by_actor_id) })
              }}</span>
            </RouterLink>
          </li>
        </ul>
        <MbButton v-if="cursor" variant="secondary" :disabled="loadingMore" @click="more">
          {{ t('changes.more') }}
        </MbButton>
      </template>
    </template>
  </MbTabs>
</template>

<style scoped>
.intro {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.hint {
  color: var(--mb-color-text-muted);
}

.sets {
  margin: var(--mb-space-2) 0 var(--mb-space-4);
  padding: 0;
  list-style: none;
}

.sets li + li {
  border-block-start: 1px solid var(--mb-color-hairline);
}

.set {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-0-5);
  min-block-size: 2.75rem;
  padding: var(--mb-space-2) var(--mb-space-3);
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  text-decoration: none;
}

.set:hover {
  background: var(--mb-color-hover);
}

.title {
  font-weight: 550;
  overflow-wrap: anywhere;
}

.meta {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.empty {
  padding-block: var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

.empty-title {
  margin: 0;
  color: var(--mb-color-text);
  font-weight: 600;
}
</style>
