<script setup lang="ts">
import { announce, dismissToast, MbButton, MbIcon, toast } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { ago } from './changes/when.ts';
import { useAccount } from './connection/account.ts';
import { useI18n } from './i18n/index.ts';
import { formattingLocale } from './i18n/locales.ts';
import { useOnline } from './online.ts';
import { useSyncStatus } from './sync-status.ts';
import { describeChange } from './sync/describe-change.ts';
import { useRefusals } from './sync/rejected-items.ts';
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

// The details behind the summary (the changes in words, when it last synced and Sync now),
// behind a disclosure button (APG disclosure pattern).
const open = ref(false);
/**
 * When the device lost its connection while the stream was live: a socket can stay open for a
 * while after that, so the stream's own status says nothing yet.
 */
const offlineSince = ref<number>();
watch(online, (now) => {
  offlineSince.value = !now && sync.live.value ? Date.now() : undefined;
});
const lastSyncedAt = computed(() => offlineSince.value ?? sync.lastSynced.value);
const refusals = useRefusals();
const hasDetails = computed(
  () => pending.value > 0 || refusals.value.length > 0 || lastSyncedAt.value !== undefined,
);
/** The time "Last synced" is measured from, taken when the details open. */
const openedAt = ref(Date.now());
function toggle() {
  openedAt.value = Date.now();
  open.value = !open.value;
}
const lastSynced = computed(() => {
  const at = lastSyncedAt.value;
  if (at === undefined) return undefined;
  const iso = new Date(at).toISOString();
  return { iso, when: ago(iso, formattingLocale(i18n.locale.value), openedAt.value) };
});
const canSyncNow = computed(() => online.value && !failing.value && sync.canRetry.value);
const mutations = usePendingMutations();
const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');
/** How many changes the list names; the rest are counted. */
const LISTED = 8;
const lookups = computed(() => ({
  items: new Map(items.value.map((item) => [item.id, item])),
  projects: new Map(projects.value.map((project) => [project.id, project])),
  statuses: new Map(statuses.value.map((status) => [status.id, status])),
  actors: new Map(actors.value.map((actor) => [actor.id, actor])),
}));
const changes = computed(() => {
  if (!open.value) return [];
  return mutations.value.slice(0, LISTED).map((mutation) => ({
    key: mutation.client_mutation_id,
    text: describeChange(mutation, i18n, lookups.value),
  }));
});
/** Changes the server refused, while their toast shows (see rejected-items.ts). */
const refused = computed(() => {
  if (!open.value) return [];
  return refusals.value.slice(0, LISTED).map(({ mutation }) => ({
    key: mutation.client_mutation_id,
    text: describeChange(mutation, i18n, lookups.value),
  }));
});
const more = computed(() => Math.max(0, mutations.value.length - LISTED));
watch(hasDetails, (now) => {
  if (!now) open.value = false;
});

// Only a signed-in device syncs; a local workspace has nothing to be up to date with.
const upToDate = computed(
  () =>
    signedIn &&
    sync.live.value &&
    online.value &&
    pending.value === 0 &&
    refusals.value.length === 0 &&
    !memoryOnly.value,
);
const text = computed(() => {
  if (!online.value) return t('app.sync.offline', { count: pending.value });
  if (failing.value) return t('app.sync.failing', { count: pending.value });
  if (pending.value > 0) return t('app.sync.pending', { count: pending.value });
  if (refusals.value.length > 0) return t('app.sync.refused', { count: refusals.value.length });
  if (memoryOnly.value) return t(signedIn ? 'app.sync.onlineOnly' : 'app.sync.notKept');
  if (upToDate.value) return t('app.sync.upToDate');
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
// Back online, it says whether everything is saved; if changes are still to send, it says so
// again once they are.
let awaitingSaved = false;
function announceBack() {
  awaitingSaved = pending.value > 0;
  announce(t(awaitingSaved ? 'app.sync.backOnline' : 'app.sync.backOnlineSaved'));
}
watch(online, (now) => {
  if (now) announceBack();
  else announce(t('app.sync.wentOffline'));
});
watch(pending, (count) => {
  if (count > 0 || !awaitingSaved || !online.value || failing.value) return;
  awaitingSaved = false;
  announce(t('app.sync.allSaved'));
});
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
  } else if (before && online.value) announceBack();
});
onBeforeUnmount(clearPersistent);
</script>

<template>
  <div
    v-if="text"
    class="sync-state"
    :class="{ offline: !online || memoryOnly, failing, 'up-to-date': upToDate }"
  >
    <button
      v-if="hasDetails"
      type="button"
      class="summary"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="`${id}-details`"
      @click="toggle"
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
    <div v-if="open" :id="`${id}-details`" class="changes">
      <template v-if="changes.length > 0">
        <h2 class="changes-heading">{{ t('app.sync.changes') }}</h2>
        <ul>
          <li v-for="change in changes" :key="change.key">{{ change.text }}</li>
        </ul>
        <p v-if="more > 0" class="more">{{ t('app.sync.changesMore', { count: more }) }}</p>
      </template>
      <template v-if="refused.length > 0">
        <h2 class="changes-heading">{{ t('app.sync.refusedHeading') }}</h2>
        <ul class="refused">
          <li v-for="change in refused" :key="change.key">{{ change.text }}</li>
        </ul>
      </template>
      <p v-if="lastSynced" class="last-synced">
        <time :datetime="lastSynced.iso">{{
          t('app.sync.lastSynced', { when: lastSynced.when })
        }}</time>
      </p>
      <MbButton
        v-if="canSyncNow"
        variant="quiet"
        size="sm"
        class="sync-now"
        @click="sync.retry()"
        >{{ t('app.sync.syncNow') }}</MbButton
      >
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

@media (hover: hover) {
  button.summary:hover {
    color: var(--mb-color-text);
  }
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

.refused li {
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 0.1875rem solid var(--mb-color-danger);
}

.last-synced {
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-muted);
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

.up-to-date .dot {
  background-color: var(--mb-color-status-fill);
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
