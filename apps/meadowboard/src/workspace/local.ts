import {
  IndexedDbStorage,
  cycleEffects,
  itemEffects,
  MemoryStorage,
  labelEffects,
  projectEffects,
  statusEffects,
  SyncEngine,
} from '@meadowboard/sync-core';

const effects = {
  ...cycleEffects,
  ...itemEffects,
  ...labelEffects,
  ...projectEffects,
  ...statusEffects,
};

/**
 * The name of the local database. Until sign-in exists there is one; it will become one
 * database per account and workspace, so signing out or switching never mixes data.
 */
export const LOCAL_DATABASE = 'meadowboard';

/**
 * Opens the engine on the device's IndexedDB. Where IndexedDB is unavailable (some private
 * browsing modes), it falls back to memory, so the app still works but forgets on reload.
 */
export async function openLocalEngine(): Promise<SyncEngine> {
  try {
    const engine = new SyncEngine({
      storage: new IndexedDbStorage({ name: LOCAL_DATABASE }),
      effects,
    });
    await engine.load();
    return engine;
  } catch {
    const engine = new SyncEngine({ storage: new MemoryStorage(), effects });
    await engine.load();
    return engine;
  }
}
