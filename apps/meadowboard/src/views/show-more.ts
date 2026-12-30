import { ref } from 'vue';

/**
 * Caps long lists: each shows its first `size` entries, and `more` shows that many again.
 * One call can serve several lists on a page, each under its own key.
 */
export function useShowMore(size: number) {
  const limits = ref(new Map<string, number>());
  const limit = (key: string) => limits.value.get(key) ?? size;
  const setLimit = (key: string, value: number) => {
    limits.value = new Map(limits.value).set(key, value);
  };
  return {
    shown: <T>(list: T[], key = ''): T[] => list.slice(0, limit(key)),
    /** How many entries the next step shows. */
    next: (list: unknown[], key = '') => Math.min(size, Math.max(0, list.length - limit(key))),
    more: (key = '') => setLimit(key, limit(key) + size),
    /** Shows enough of the list to include the entry at `index`. */
    reveal: (index: number, key = '') => {
      if (index >= limit(key)) setLimit(key, Math.ceil((index + 1) / size) * size);
    },
  };
}
