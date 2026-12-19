/**
 * Keys of what this device remembers about the person's own use (in `localStorage`): what they
 * opened and searched for. Signing out forgets them, so the next person on a shared device does
 * not see item titles or searches of the last one.
 */
export const RECENT_KEY = 'meadowboard.recent';
export const RECENT_SEARCHES_KEY = 'meadowboard.recentSearches';

const PERSONAL_KEYS = [RECENT_KEY, RECENT_SEARCHES_KEY];

/** Forgets everything under the keys above. */
export function forgetPersonalStorage(
  storage: Storage | undefined = globalThis.localStorage,
): void {
  for (const key of PERSONAL_KEYS) {
    try {
      storage?.removeItem(key);
    } catch {
      // Blocked storage holds nothing to forget.
    }
  }
}
