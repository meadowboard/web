<script setup lang="ts">
import { announce, dismissToast, MbButton, MbIcon, toast } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useAccount } from './connection/account.ts';
import { useI18n } from './i18n/index.ts';
import { useOnline } from './online.ts';
import { useSyncStatus } from './sync-status.ts';
import { describeChange } from './sync/describe-change.ts';
import {
  usePendingCount,
  usePendingMutations,
  useRecords,
  type Actor,
  type Item,
  type Project,
  type Status,
} from './workspace/index.ts';
import { useMemoryOnly } from './workspace/storage-mode.ts';

const i18n = useI18n();
const { t } = i18n;
const id = useId();
const online = useOnline();
const pending = usePendingCount();
const memoryOnly = useMemoryOnly();
const signedIn = useAccount() !== undefined;
const sync = useSyncStatus();
// Without a connection the browser knows why nothing syncs; only an online failure is news.
const failing = computed(() => online.value && sync.failing.value);

// The changes behind the count, in words, behind a disclosure button (APG disclosure pattern).
const open = ref(false);
const mutations = usePendingMutations();
const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');
/** How many changes the list names; the rest are counted. */
const LISTED = 8;
const changes = computed(() => {
  if (!open.value) return [];
  const lookups = {
    items: new Map(items.value.map((item) => [item.id, item])),
    projects: new Map(projects.value.map((project) => [project.id, project])),
    statuses: new Map(statuses.value.map((status) => [status.id, status])),
    actors: new Map(actors.value.map((actor) => [actor.id, actor])),
  };
  return mutations.value.slice(0, LISTED).map((mutation) => ({
    key: mutation.client_mutation_id,
    text: describeChange(mutation, i18n, lookups),
  }));
});
const more = computed(() => Math.max(0, mutations.value.length - LISTED));
watch(pending, (count) => {
  if (count === 0) open.value = false;
});

const text = computed(() => {
  if (!online.value) return t('app.sync.offline', { count: pending.value });
  if (failing.value) return t('app.sync.failing', { count: pending.value });
  if (pending.value > 0) return t('app.sync.pending', { count: pending.value });
  if (memoryOnly.value) return t(signedIn ? 'app.sync.onlineOnly' : 'app.sync.notKept');
  return '';
});

// Said once per load: without storage there is nowhere to remember it was said.
onMounted(() => {
  if (memoryOnly.value)
    toast(t(signedIn ? 'app.sync.onlineOnlyExplained' : 'app.sync.notKeptExplained'), {
      kind: 'info',
    });
});
// Announce only the change of connection; the count is visible but not read out on every edit.
watch(online, (now) => announce(t(now ? 'app.sync.backOnline' : 'app.sync.wentOffline')));
/** After this long failing while online, a toast that stays says so too. */
const PERSISTENT_AFTER_MS = 60_000;
let persistentTimer: ReturnType<typeof setTimeout> | undefined;
let persistentToast: number | undefined;

function clearPersistent() {
  if (persistentTimer !== undefined) clearTimeout(persistentTimer);
  persistentTimer = undefined;
  if (persistentToast !== undefined) dismissToast(persistentToast);
  persistentToast = undefined;
}

watch(failing, (now, before) => {
  clearPersistent();
  if (now) {
    announce(t('app.sync.failingAnnounce'));
    persistentTimer = setTimeout(() => {
      persistentTimer = undefined;
      persistentToast = toast(t('app.sync.stillFailing', { count: pending.value }), {
        kind: 'error',
        action: { label: t('app.sync.retry'), run: () => sync.retry() },
      });
    }, PERSISTENT_AFTER_MS);
  } else if (before && online.value) announce(t('app.sync.backOnline'));
});
onBeforeUnmount(clearPersistent);
</script>

<template>
  <div v-if="text" class="sync-state" :class="{ offline: !online || memoryOnly, failing }">
    <button
      v-if="pending > 0"
      type="button"
      class="summary"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="`${id}-changes`"
      @click="open = !open"
    >
      <span class="dot" aria-hidden="true"></span>
      <span>{{ text }}</span>
      <MbIcon class="chevron" name="chevron-down" />
    </button>
    <p v-else class="summary">
      <span class="dot" aria-hidden="true"></span>
      <span>{{ text }}</span>
    </p>
    <MbButton
      v-if="failing"
      variant="quiet"
      size="sm"
      class="retry"
      :aria-disabled="sync.connecting.value ? 'true' : undefined"
      @click="sync.retry()"
      >{{ t('app.sync.retry') }}</MbButton
    >
    <div v-if="open" :id="`${id}-changes`" class="changes">
      <h2 class="changes-heading">{{ t('app.sync.changes') }}</h2>
      <ul>
        <li v-for="change in changes" :key="change.key">{{ change.text }}</li>
      </ul>
      <p v-if="more > 0" class="more">{{ t('app.sync.changesMore', { count: more }) }}</p>
    </div>
  </div>
</template>

<style scoped>
.sync-state {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  margin-inline-start: auto;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.summary {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  color: inherit;
  font: inherit;
}

button.summary {
  min-block-size: 1.5rem;
  padding: 0 var(--mb-space-1);
  margin-inline: calc(-1 * var(--mb-space-1));
  border: 0;
  border-radius: var(--mb-radius-sm);
  background: none;
  cursor: pointer;
}

button.summary:hover {
  color: var(--mb-color-text);
}

button.summary:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.chevron {
  inline-size: 0.875rem;
  block-size: 0.875rem;
}

[aria-expanded='true'] .chevron {
  transform: rotate(180deg);
}

.changes {
  flex-basis: 100%;
  max-inline-size: 22rem;
  color: var(--mb-color-text);
}

.changes-heading {
  margin: 0 0 var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

.changes ul {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-wrap: anywhere;
}

.more {
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-muted);
}

.dot {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
  background-color: var(--mb-color-accent);
  flex: none;
}

.failing {
  color: var(--mb-color-danger);
}

.failing .dot {
  background-color: var(--mb-color-danger);
}

.retry {
  margin-inline-start: calc(-1 * var(--mb-space-1));
}

.offline .dot {
  background-color: transparent;
  box-shadow: inset 0 0 0 2px var(--mb-color-text-muted);
}
</style>
