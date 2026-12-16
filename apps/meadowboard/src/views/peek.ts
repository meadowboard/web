import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

/** Whether a media query matches, kept current as the window changes. */
export function useMediaQuery(query: string): Ref<boolean> {
  const list = globalThis.matchMedia?.(query);
  const matches = ref(list?.matches ?? false);
  const update = (event: MediaQueryListEvent) => (matches.value = event.matches);
  list?.addEventListener?.('change', update);
  onBeforeUnmount(() => list?.removeEventListener?.('change', update));
  return matches;
}

/** The panel's width in rem: 30 by default, 26 to 40 when resized. Remembered on this device. */
export const PEEK_DEFAULT = 30;
export const PEEK_MIN = 26;
export const PEEK_MAX = 40;
const WIDTH_KEY = 'meadowboard.peekWidth';
const RESERVED = '--mb-peek-inline';

const clamp = (rem: number) => Math.min(PEEK_MAX, Math.max(PEEK_MIN, Math.round(rem)));

function storedWidth(): number {
  try {
    const value = Number(localStorage.getItem(WIDTH_KEY));
    return value ? clamp(value) : PEEK_DEFAULT;
  } catch {
    return PEEK_DEFAULT;
  }
}

export const peekWidth = ref(storedWidth());

/** Sets the panel's width (clamped to its limits) and remembers it on this device. */
export function setPeekWidth(rem: number): void {
  peekWidth.value = clamp(rem);
  try {
    if (peekWidth.value === PEEK_DEFAULT) localStorage.removeItem(WIDTH_KEY);
    else localStorage.setItem(WIDTH_KEY, String(peekWidth.value));
  } catch {
    // Without storage the width holds until the page is reloaded.
  }
}

/** The panel's width as CSS: never more than half the window. */
export const peekWidthCss = () => `min(${peekWidth.value}rem, 50vw)`;

/**
 * The item shown in the panel beside a list, kept in the `peek` query parameter so a reload or
 * a shared link shows it again. There is room for the panel from 64rem; below that `peekId` is
 * undefined and the list opens items as full pages. From 80rem the panel sits beside the list,
 * which leaves it room (`--mb-peek-inline`); between the two it floats above the list.
 */
export function usePeek(
  listed: () => readonly { id: string }[],
  /** The link of an item in the list or board, which focus goes back to. */
  linkOf: (id: string) => HTMLElement | null = (id) =>
    document.querySelector<HTMLElement>(
      `.item-list li.row[data-item-id="${CSS.escape(id)}"] a.title`,
    ),
) {
  const route = useRoute();
  const router = useRouter();
  const room = useMediaQuery('(width >= 64rem)');
  const beside = useMediaQuery('(width >= 80rem)');

  const peekId = computed(() => {
    const id = route.query.peek;
    if (!room.value || typeof id !== 'string') return undefined;
    return listed().some((item) => item.id === id) ? id : undefined;
  });

  function show(id: string) {
    if (route.query.peek === id) return;
    void router.replace({ query: { ...route.query, peek: id } });
  }

  const rowLink = linkOf;

  /** Closes the panel; with `refocus`, focus goes back to the item's row in the list. */
  async function close(refocus = false) {
    const id = peekId.value;
    const { peek: _peek, ...query } = route.query;
    await router.replace({ query });
    if (!refocus || !id) return;
    await nextTick();
    rowLink(id)?.focus();
  }

  /** While the panel is open, it follows the list's cursor. */
  function follow(id: string) {
    if (peekId.value && peekId.value !== id) show(id);
  }

  const root = document.documentElement;
  watch(
    [peekId, beside, peekWidth],
    ([id, side]) => {
      if (id && side) root.style.setProperty(RESERVED, peekWidthCss());
      else root.style.removeProperty(RESERVED);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => root.style.removeProperty(RESERVED));

  return { room, peekId, show, close, follow, rowLink };
}
