import {
  IndexedDbStorage,
  cycleEffects,
  itemEffects,
  MemoryStorage,
  labelEffects,
  projectEffects,
  settingsEffects,
  releaseEffects,
  teamEffects,
  viewEffects,
  inboxEffects,
  statusEffects,
  SyncEngine,
} from '@meadowboard/sync-core';
import { setMemoryOnly } from './storage-mode.ts';

const baseEffects = {
  ...cycleEffects,
  ...itemEffects,
  ...labelEffects,
  ...projectEffects,
  ...settingsEffects,
  ...releaseEffects,
  ...teamEffects,
  ...viewEffects,
  ...statusEffects,
};
// Approving a proposal applies the proposed mutation's own effect, so it needs the others.
const effects = { ...baseEffects, ...inboxEffects(baseEffects) };

/**
 * The name of the local database. Until sign-in exists there is one; it will become one
 * database per account and workspace, so signing out or switching never mixes data.
 */
export const LOCAL_DATABASE = 'meadowboard';

/**
 * Opens the engine on the device's IndexedDB. Where IndexedDB is unavailable (some private
 * browsing modes), it falls back to memory, so the app still works but forgets on reload.
 */
export async function openLocalEngine(options: LocalEngineOptions = {}): Promise<SyncEngine> {
  const { database = LOCAL_DATABASE, actorId } = options;
  try {
    const engine = new SyncEngine({
      storage: new IndexedDbStorage({ name: database }),
      effects,
      actorId,
    });
    await engine.load();
    setMemoryOnly(false);
    return engine;
  } catch {
    const engine = new SyncEngine({ storage: new MemoryStorage(), effects, actorId });
    await engine.load();
    setMemoryOnly(true);
    return engine;
  }
}

export interface LocalEngineOptions {
  /** The IndexedDB database name. Defaults to {@link LOCAL_DATABASE}. */
  database?: string;
  /** The signed-in actor. */
  actorId?: string;
}

/** The local database of the demo build, kept apart from real data. */
export const DEMO_DATABASE = 'meadowboard-demo';

/**
 * Opens the demo build's engine and, the first time, fills it with the sample workspace as if
 * a server had sent it. Changes made while trying the demo stay on the device.
 */
export async function openDemoEngine(today = new Date()): Promise<SyncEngine> {
  const { DEMO_ACTOR_ID, demoSnapshot } = await import('../demo/data.ts');
  const engine = await openLocalEngine({ database: DEMO_DATABASE, actorId: DEMO_ACTOR_ID });
  if (engine.lastSeq === null) await engine.applySnapshot(demoSnapshot(today));
  return engine;
}
