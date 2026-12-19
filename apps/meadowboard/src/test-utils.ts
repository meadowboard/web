import { clearRecent } from './recent.ts';
import { clearRecentSearches } from './recent-searches.ts';
import { COMMENT_DRAFTS_KEY } from './personal-storage.ts';
import { resetRejectedItemsForTests } from './sync/rejected-items.ts';
import {
  cycleEffects,
  itemEffects,
  labelEffects,
  projectEffects,
  settingsEffects,
  releaseEffects,
  teamEffects,
  viewEffects,
  inboxEffects,
  statusEffects,
  MemoryStorage,
  SNAPSHOT_TABLES,
  SyncEngine,
  type Snapshot,
  type StoredRecord,
} from '@meadowboard/sync-core';
import { mount } from '@vue/test-utils';
import { createMemoryHistory } from 'vue-router';
import App from './App.vue';
import { ACCOUNT_KEY, type AccountContext } from './connection/account.ts';
import { createI18n, loadMessages, type AppLocale } from './i18n/index.ts';
import { createAppRouter } from './router.ts';
import { createWorkspace } from './workspace/index.ts';

/** Mounts the whole app at `path` with an in-memory engine holding `records`. */
export async function mountApp(
  options: {
    path?: string;
    locale?: AppLocale;
    records?: StoredRecord[];
    actorId?: string;
    /** The signed-in account; none for a local-only start. */
    account?: AccountContext;
  } = {},
) {
  clearRecent();
  clearRecentSearches();
  resetRejectedItemsForTests();
  localStorage.removeItem(COMMENT_DRAFTS_KEY);
  const engine = new SyncEngine({
    storage: new MemoryStorage(),
    effects: {
      ...cycleEffects,
      ...itemEffects,
      ...labelEffects,
      ...projectEffects,
      ...settingsEffects,
      ...releaseEffects,
      ...teamEffects,
      ...viewEffects,
      ...statusEffects,
      ...inboxEffects({ ...itemEffects, ...statusEffects }),
    },
    actorId: options.actorId,
  });
  await engine.load();
  if (options.records) {
    await engine.applySnapshot(snapshotOf(options.records, 1));
    // Notifications and proposals come from their own lists, not the snapshot.
    for (const kind of ['notification', 'proposal'] as const) {
      const listed = options.records.filter((r) => r.kind === kind).map((r) => r.record);
      if (listed.length > 0) await engine.seed(kind, listed);
    }
  }
  const locale = options.locale ?? 'en';
  const i18n = createI18n({ locale, messages: await loadMessages(locale) });
  const router = createAppRouter(createMemoryHistory());
  await router.push(options.path ?? '/projects');
  await router.isReady();
  const wrapper = mount(App, {
    attachTo: document.body,
    global: {
      plugins: [i18n, createWorkspace(engine), router],
      provide: options.account ? { [ACCOUNT_KEY as symbol]: options.account } : {},
    },
  });
  await flush();
  return { wrapper, router, engine };
}

/** Waits for lazy route components and the resulting renders. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve));
}

/** Builds a `Snapshot` from records of any kind. */
export function snapshotOf(records: StoredRecord[], seq: number): Snapshot {
  const snapshot = { seq } as Record<string, unknown>;
  for (const [table, kind] of Object.entries(SNAPSHOT_TABLES)) {
    snapshot[table] = records.filter((r) => r.kind === kind).map((r) => r.record);
  }
  return snapshot as unknown as Snapshot;
}

/** The rows of a project's item list, in order, as the text of each part. */
export function listRows(wrapper: { findAll: ReturnType<typeof mount>['findAll'] }) {
  return wrapper.findAll('.item-list li.row').map((row) => ({
    reference: row.get('.reference').text(),
    title: row.get('a.title').text(),
    status: row.get('.status').text(),
    priority: row.get('.priority').text(),
    assignee: row.get('.assignee').text(),
  }));
}
