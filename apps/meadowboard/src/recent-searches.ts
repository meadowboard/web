import { readonly, ref, type Ref } from 'vue';
import { RECENT_SEARCHES_KEY } from './personal-storage.ts';

const STORAGE_KEY = RECENT_SEARCHES_KEY;
/** How many searches are kept. Older ones drop off. */
export const SEARCHES_KEPT = 5;

/**
 * Searches that led somewhere, newest first, on this device only: like the browser's history,
 * they are the person's own trail, not a change to the workspace.
 */
const searches = ref<string[]>(load());

function load(): string[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((search): search is string => typeof search === 'string' && search !== '');
  } catch {
    return [];
  }
}

function save(): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(searches.value));
  } catch {
    // Storage can be full or blocked (private browsing); the list then lasts for the session.
  }
}

/** Puts a search first, replacing the same search made earlier (whatever its letter case). */
export function recordSearch(query: string): void {
  const search = query.trim();
  if (!search) return;
  const same = search.toLocaleLowerCase();
  searches.value = [
    search,
    ...searches.value.filter((earlier) => earlier.toLocaleLowerCase() !== same),
  ].slice(0, SEARCHES_KEPT);
  save();
}

/** Forgets every search on this device. */
export function clearRecentSearches(): void {
  searches.value = [];
  save();
}

export function useRecentSearches(): Readonly<Ref<readonly string[]>> {
  return readonly(searches);
}
