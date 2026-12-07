import {
  MemoryStorage,
  PREFERENCES,
  settingsEffects,
  SyncEngine,
  type Snapshot,
} from '@meadowboard/sync-core';
import { reactive } from 'vue';
import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_PREFERENCES, syncPreferences, type Preferences } from './preferences.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

async function engineWith(values?: Record<string, string>) {
  const engine = new SyncEngine({ storage: new MemoryStorage(), effects: settingsEffects });
  await engine.load();
  if (values) {
    const snapshot = { seq: 1, preferences: values } as unknown as Snapshot;
    await engine.applySnapshot(snapshot);
  }
  return engine;
}

const synced = { 'meadowboard.preferences.synced': '1' };

describe('syncPreferences', () => {
  it('takes the synced values over the ones on this device', async () => {
    const engine = await engineWith({ theme: 'dark', sidebar: 'end' });
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES, density: 'compact' });
    syncPreferences(preferences, engine, memoryStorage(synced));
    expect(preferences).toMatchObject({ theme: 'dark', sidebar: 'end', density: 'system' });
    expect(engine.pendingMutations).toHaveLength(0);
  });

  it('sends only the keys changed here, as one setPreferences', async () => {
    const engine = await engineWith({ theme: 'dark', sidebar: 'start' });
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES });
    syncPreferences(preferences, engine, memoryStorage(synced));
    preferences.motion = 'reduced';
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setPreferences', { preferences: { motion: 'reduced' } }],
    ]);
    await new Promise((resolve) => setTimeout(resolve));
    expect(preferences.motion).toBe('reduced');
    expect(engine.get(PREFERENCES.kind, PREFERENCES.id)?.values).toMatchObject({
      theme: 'dark',
      motion: 'reduced',
    });
  });

  it('follows a change that arrives from another device without echoing it back', async () => {
    const engine = await engineWith({ sidebar: 'start' });
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES });
    syncPreferences(preferences, engine, memoryStorage(synced));
    await engine.applySnapshot({
      seq: 2,
      preferences: { contrast: 'more', sidebar: 'start' },
    } as unknown as Snapshot);
    expect(preferences.contrast).toBe('more');
    expect(engine.pendingMutations).toHaveLength(0);
  });

  it('keeps the values on this device until the first sync brings preferences', async () => {
    const engine = await engineWith();
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES, theme: 'light' });
    syncPreferences(preferences, engine, memoryStorage(synced));
    expect(preferences.theme).toBe('light');
  });

  it('falls back to the default for a value this client does not know', async () => {
    const engine = await engineWith({ theme: 'sepia', language: 'tlh', sidebar: 'end' });
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES, theme: 'dark' });
    syncPreferences(preferences, engine, memoryStorage(synced));
    expect(preferences).toMatchObject({ theme: 'system', language: 'system', sidebar: 'end' });
  });

  it('on a first sync, sends choices made before syncing when the server holds only defaults', async () => {
    const engine = await engineWith({ sidebar: 'start' });
    const device = memoryStorage();
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES, density: 'compact' });
    syncPreferences(preferences, engine, device);
    expect(preferences.density).toBe('compact');
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { preferences: { density: 'compact' } },
    ]);
    expect(device.getItem('meadowboard.preferences.synced')).toBe('1');
  });

  it('on a first sync, takes the server values when the person already chose some', async () => {
    const engine = await engineWith({ theme: 'dark', sidebar: 'start' });
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES, density: 'compact' });
    syncPreferences(preferences, engine, memoryStorage());
    expect(preferences).toMatchObject({ theme: 'dark', density: 'system' });
    expect(engine.pendingMutations).toHaveLength(0);
  });

  it('keeps a change made just before a reload that the synced data had not stored yet', async () => {
    // The theme change was stored with the synced data; the contrast change made right after
    // it was not, because the page reloaded first. This device still has both.
    const engine = await engineWith({ theme: 'dark' });
    const device = memoryStorage({
      ...synced,
      'meadowboard.preferences.unsent': JSON.stringify({ contrast: 'more' }),
    });
    const preferences = reactive<Preferences>({
      ...DEFAULT_PREFERENCES,
      theme: 'dark',
      contrast: 'more',
    });
    syncPreferences(preferences, engine, device);
    expect(preferences).toMatchObject({ theme: 'dark', contrast: 'more' });
    expect(engine.pendingMutations.map((m) => m.args)).toEqual([
      { preferences: { contrast: 'more' } },
    ]);
  });

  it('forgets an unsent change once the synced data has it', async () => {
    const engine = await engineWith({ sidebar: 'start' });
    const device = memoryStorage(synced);
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES });
    syncPreferences(preferences, engine, device);
    preferences.density = 'compact';
    expect(JSON.parse(device.getItem('meadowboard.preferences.unsent') ?? '{}')).toEqual({
      density: 'compact',
    });
    await new Promise((resolve) => setTimeout(resolve));
    expect(JSON.parse(device.getItem('meadowboard.preferences.unsent') ?? '{}')).toEqual({});
  });

  it('keeps a change whose queued mutation had not been stored when the page reloaded', async () => {
    // Writes of queued mutations can be held back, as a busy IndexedDB would.
    class SlowStorage extends MemoryStorage {
      hold: Promise<void> | undefined;
      override async write(...args: Parameters<MemoryStorage['write']>) {
        if (this.hold && args[0].putPending) await this.hold;
        return super.write(...args);
      }
    }
    const storage = new SlowStorage();
    const engine = new SyncEngine({ storage, effects: settingsEffects });
    await engine.load();
    await engine.applySnapshot({
      seq: 1,
      preferences: { sidebar: 'start' },
    } as unknown as Snapshot);
    const device = memoryStorage(synced);
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES });
    syncPreferences(preferences, engine, device);

    preferences.theme = 'dark';
    storage.hold = new Promise(() => {});
    preferences.contrast = 'more';
    // The theme's mutation is stored and the view, which already shows the queued contrast
    // change, is published. The contrast change itself is not stored yet.
    await new Promise((resolve) => setTimeout(resolve));
    expect(JSON.parse(device.getItem('meadowboard.preferences.unsent') ?? '{}')).toEqual({
      contrast: 'more',
    });

    // The page reloads: only what was stored comes back.
    storage.hold = undefined;
    const reloaded = new SyncEngine({ storage, effects: settingsEffects });
    await reloaded.load();
    const after = reactive<Preferences>({
      ...DEFAULT_PREFERENCES,
      theme: 'dark',
      contrast: 'more',
    });
    syncPreferences(after, reloaded, device);
    expect(after).toMatchObject({ theme: 'dark', contrast: 'more' });
  });

  it('stops following changes once stopped', async () => {
    const engine = await engineWith({ sidebar: 'start' });
    const preferences = reactive<Preferences>({ ...DEFAULT_PREFERENCES });
    const stop = syncPreferences(preferences, engine, memoryStorage(synced));
    stop();
    preferences.theme = 'dark';
    expect(engine.pendingMutations).toHaveLength(0);
  });
});
