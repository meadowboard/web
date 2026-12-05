import { FAVORITES } from '@meadowboard/sync-core';
import { announce } from '@meadowboard/ui';
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords } from '../workspace/index.ts';

/**
 * The person's favourites (`specs/favorites.md`): one synced, ordered list of projects, teams,
 * views, cycles and releases, at most 50. Every change sends the whole list with setFavorites.
 */
export interface Favorite {
  kind: 'project' | 'team' | 'view' | 'cycle' | 'release';
  id: string;
}

export const MAX_FAVORITES = 50;

export function useFavorites() {
  const i18n = useI18n();
  const engine = useEngine();
  const records = useRecords<{ id: string; list?: Favorite[] }>(FAVORITES.kind);
  const list = computed(
    () => records.value.find((record) => record.id === FAVORITES.id)?.list ?? [],
  );

  const isFavorite = (kind: Favorite['kind'], id: string) =>
    list.value.some((f) => f.kind === kind && f.id === id);

  /** Adds or removes a favourite and says so, naming it by `name`. */
  async function setFavorite(kind: Favorite['kind'], id: string, on: boolean, name: string) {
    const others = list.value.filter((f) => !(f.kind === kind && f.id === id));
    if (on && others.length >= MAX_FAVORITES) {
      announce(i18n.t('project.favoritesFull', { max: MAX_FAVORITES }));
      return;
    }
    await engine.mutate('setFavorites', { favorites: on ? [...others, { kind, id }] : others });
    announce(i18n.t(on ? 'project.favoriteAdded' : 'project.favoriteRemoved', { project: name }));
  }

  return { list, isFavorite, setFavorite };
}
