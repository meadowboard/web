import { ref, watch, type Ref } from 'vue';

export interface RowSwipeOptions {
  /** Whether rows can be swiped right now (the phone layout). */
  enabled: () => boolean;
  /** The key of a row that can be swiped, or undefined when this row has no action now. */
  rowKey: (row: HTMLElement) => string | undefined;
  /** Runs the row's action; called once a swipe goes far enough, or its button is tapped. */
  commit: (key: string) => void;
}

/** Letting go past this share of the row's width runs the action. */
const COMMIT = 0.4;
const SLOP = 8; // px before a press counts as a swipe

/**
 * Swipe actions for list rows on a phone. A row (`[data-swipe-row]`) is pulled toward the inline
 * end by its body (`[data-swipe-body]`), which uncovers its action button (`[data-swipe-action]`).
 * Letting go past 40 % of the row's width runs the action; a shorter swipe leaves the button
 * showing to be tapped, until the next press anywhere else or Escape. Vertical movement scrolls
 * as usual. The gesture is only a shortcut: every action also has a plain button (WCAG 2.5.1).
 *
 * `revealed` is the key of the row whose button is uncovered, so it can be made focusable.
 */
export function useRowSwipe(
  list: Ref<HTMLElement | null | undefined>,
  options: RowSwipeOptions,
): { revealed: Ref<string | undefined> } {
  const revealed = ref<string>();
  let start:
    | { id: number; x: number; y: number; row: HTMLElement; body: HTMLElement; key: string }
    | undefined;
  let dragging = false;
  let offset = 0;
  let open: { row: HTMLElement; body: HTMLElement } | undefined;
  let swallowClick = false;

  const direction = (row: HTMLElement) => (getComputedStyle(row).direction === 'rtl' ? -1 : 1);

  function place(row: HTMLElement, body: HTMLElement, px: number) {
    if (px === 0) body.style.removeProperty('translate');
    else body.style.translate = `${px * direction(row)}px 0`;
  }

  function close() {
    if (open) place(open.row, open.body, 0);
    open = undefined;
    revealed.value = undefined;
  }

  function onPointerdown(event: PointerEvent) {
    swallowClick = false;
    if (event.button !== 0 || !options.enabled()) return;
    const target = event.target as Element;
    if (open) {
      if (target.closest('[data-swipe-action]') && open.row.contains(target)) return;
      // A press anywhere else only covers the button again.
      swallowClick = open.row.contains(target);
      close();
      return;
    }
    if (target.closest('button, input, select, textarea')) return;
    const row = target.closest<HTMLElement>('[data-swipe-row]');
    const body = row?.querySelector<HTMLElement>('[data-swipe-body]');
    const key = row && options.rowKey(row);
    if (!row || !body || !key) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, row, body, key };
    dragging = false;
    offset = 0;
  }

  function onPointermove(event: PointerEvent) {
    if (!start || event.pointerId !== start.id) return;
    const dx = (event.clientX - start.x) * direction(start.row);
    const dy = event.clientY - start.y;
    if (!dragging) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) {
        start = undefined;
        return;
      }
      if (dx <= SLOP || dx <= Math.abs(dy)) return;
      dragging = true;
      start.row.setPointerCapture?.(event.pointerId);
      start.row.setAttribute('data-swiping', '');
      revealed.value = start.key;
    }
    offset = Math.min(Math.max(0, dx), start.row.clientWidth);
    place(start.row, start.body, offset);
    event.preventDefault();
  }

  function onPointerend(event: PointerEvent) {
    if (!start || event.pointerId !== start.id) return;
    const { row, body, key } = start;
    start = undefined;
    if (!dragging) return;
    dragging = false;
    swallowClick = true;
    row.removeAttribute('data-swiping');
    const button = row.querySelector<HTMLElement>('[data-swipe-action]');
    const width = button?.offsetWidth ?? 0;
    if (event.type === 'pointerup' && offset >= row.clientWidth * COMMIT) {
      place(row, body, 0);
      revealed.value = undefined;
      options.commit(key);
    } else if (event.type === 'pointerup' && width > 0 && offset >= width / 2) {
      place(row, body, width);
      open = { row, body };
    } else {
      place(row, body, 0);
      revealed.value = undefined;
    }
  }

  /** A click that ends a swipe, or covers a button again, must not open the row. */
  function onClick(event: MouseEvent) {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && open) {
      const focusInRow = open.row.contains(document.activeElement);
      const row = open.row;
      close();
      if (focusInRow) row.querySelector<HTMLElement>('a[href]')?.focus();
      event.stopPropagation();
    }
  }

  function onAction(event: MouseEvent) {
    const button = (event.target as Element).closest('[data-swipe-action]');
    const row = button?.closest<HTMLElement>('[data-swipe-row]');
    const key = row && options.rowKey(row);
    if (!button || !key) return;
    close();
    options.commit(key);
  }

  const listeners = [
    ['pointerdown', onPointerdown],
    ['pointermove', onPointermove],
    ['pointerup', onPointerend],
    ['pointercancel', onPointerend],
    ['keydown', onKeydown],
    ['click', onAction],
  ] as const;

  watch(
    list,
    (el, old) => {
      if (old) {
        for (const [type, listener] of listeners) old.removeEventListener(type, listener as never);
        old.removeEventListener('click', onClick, true);
      }
      start = undefined;
      dragging = false;
      close();
      if (el) {
        for (const [type, listener] of listeners) el.addEventListener(type, listener as never);
        el.addEventListener('click', onClick, true);
      }
    },
    { immediate: true, flush: 'post' },
  );

  return { revealed };
}
