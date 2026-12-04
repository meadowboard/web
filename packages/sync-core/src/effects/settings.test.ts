import { describe, expect, it } from 'vite-plus/test';
import type { EffectContext } from '../engine.ts';
import { FAVORITES, PREFERENCES, getRecord, putRecord, type Tables } from '../tables.ts';
import { settingsEffects } from './settings.ts';

const context = { actorId: 'me', mutation: {} } as EffectContext;

describe('settingsEffects', () => {
  it('setFavorites replaces the local list', () => {
    const view: Tables = new Map();
    putRecord(view, FAVORITES.kind, { id: FAVORITES.id, list: [{ kind: 'project', id: 'p1' }] });
    const list = [
      { kind: 'view', id: 'v1' },
      { kind: 'project', id: 'p1' },
    ];
    settingsEffects.setFavorites!(view, { favorites: list }, context);
    expect(getRecord(view, FAVORITES.kind, FAVORITES.id)).toEqual({ id: FAVORITES.id, list });
    settingsEffects.setFavorites!(view, { favorites: [] }, context);
    expect(getRecord(view, FAVORITES.kind, FAVORITES.id)).toEqual({ id: FAVORITES.id, list: [] });
  });

  it('setFavorites creates the list when none is stored yet', () => {
    const view: Tables = new Map();
    settingsEffects.setFavorites!(view, { favorites: [{ kind: 'team', id: 't1' }] }, context);
    expect(getRecord(view, FAVORITES.kind, FAVORITES.id)?.list).toEqual([
      { kind: 'team', id: 't1' },
    ]);
  });

  it('setPreferences sets the given keys and keeps the others', () => {
    const view: Tables = new Map();
    putRecord(view, PREFERENCES.kind, {
      id: PREFERENCES.id,
      values: {
        theme: 'system',
        contrast: 'system',
        density: 'system',
        motion: 'system',
        sidebar: 'end',
        language: 'system',
      },
    });
    settingsEffects.setPreferences!(
      view,
      { preferences: { theme: 'dark', motion: 'off', sidebar: 'start' } },
      context,
    );
    expect(getRecord(view, PREFERENCES.kind, PREFERENCES.id)?.values).toEqual({
      theme: 'dark',
      contrast: 'system',
      density: 'system',
      motion: 'off',
      sidebar: 'start',
      language: 'system',
    });
  });

  it('setPreferences creates the record when none is stored yet', () => {
    const view: Tables = new Map();
    settingsEffects.setPreferences!(view, { preferences: { density: 'compact' } }, context);
    expect(getRecord(view, PREFERENCES.kind, PREFERENCES.id)).toEqual({
      id: PREFERENCES.id,
      values: { density: 'compact' },
    });
  });
});
