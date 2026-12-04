import type { OptimisticEffect } from '../engine.ts';
import { FAVORITES, PREFERENCES, getRecord, putRecord } from '../tables.ts';

/**
 * Optimistic effects of the personal settings mutations, each exactly as its mutation spec
 * describes under "Optimistic client effect".
 */
export const settingsEffects: Record<string, OptimisticEffect> = {
  // Replaces the local list.
  setFavorites(view, args) {
    const list = Array.isArray(args.favorites) ? args.favorites : [];
    putRecord(view, FAVORITES.kind, { id: FAVORITES.id, list });
  },

  // Sets the given keys in the local preferences and keeps the others. A key set to its
  // default holds that default, as the server's preferences object does.
  setPreferences(view, args) {
    const changes = args.preferences;
    if (!changes || typeof changes !== 'object') return;
    const current = getRecord(view, PREFERENCES.kind, PREFERENCES.id);
    const values = (current?.values ?? {}) as Record<string, unknown>;
    putRecord(view, PREFERENCES.kind, {
      id: PREFERENCES.id,
      values: { ...values, ...(changes as Record<string, unknown>) },
    });
  },
};
