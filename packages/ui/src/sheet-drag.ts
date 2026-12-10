import { onBeforeUnmount, watch, type Ref } from 'vue';

export interface SheetDragOptions {
  /** Whether the element is showing as a bottom sheet right now. */
  isSheet: () => boolean;
  /** Whether a press at this event may start a drag (the grab bar or the header). */
  isHandle: (event: PointerEvent, sheet: HTMLElement) => boolean;
  /** Closes the sheet; called once a drag ends far or fast enough. */
  dismiss: () => void;
}

/** A drag past this share of the sheet's height, or a quick flick, closes it. */
const DISTANCE = 0.25;
const FLICK = 0.6; // px per ms
const SLOP = 4; // px before a press counts as a drag

const INTERACTIVE = 'button, a[href], input, select, textarea, [contenteditable], [tabindex]';

/**
 * Lets a bottom sheet be pulled down by its grab bar or header and closed by letting go past a
 * quarter of its height (or with a flick); a shorter pull springs back. The sheet's close button,
 * Escape and back still close it, so the gesture is only a shortcut (WCAG 2.5.1, 2.5.7). Presses
 * on controls never start a drag.
 */
export function useSheetDrag(
  element: Ref<HTMLElement | null | undefined>,
  options: SheetDragOptions,
): void {
  let start: { id: number; y: number; time: number } | undefined;
  let offset = 0;
  let dragging = false;
  let last = { y: 0, time: 0 };

  function reset(el: HTMLElement) {
    el.style.removeProperty('translate');
    el.style.removeProperty('transition');
    el.removeAttribute('data-dragging');
  }

  function onPointerdown(event: PointerEvent) {
    const el = element.value;
    if (!el || event.button !== 0 || !options.isSheet()) return;
    const target = event.target as Element | null;
    if (target?.closest(INTERACTIVE) && target.closest(INTERACTIVE) !== el) return;
    if (!options.isHandle(event, el)) return;
    start = { id: event.pointerId, y: event.clientY, time: event.timeStamp };
    last = { y: event.clientY, time: event.timeStamp };
    offset = 0;
    dragging = false;
  }

  function onPointermove(event: PointerEvent) {
    const el = element.value;
    if (!el || !start || event.pointerId !== start.id) return;
    const dy = event.clientY - start.y;
    if (!dragging) {
      if (dy < SLOP) return;
      dragging = true;
      el.setPointerCapture?.(event.pointerId);
      el.setAttribute('data-dragging', '');
      el.style.transition = 'none';
    }
    offset = Math.max(0, dy);
    el.style.translate = `0 ${offset}px`;
    last = { y: event.clientY, time: event.timeStamp };
    event.preventDefault();
  }

  function onPointerend(event: PointerEvent) {
    const el = element.value;
    if (!el || !start || event.pointerId !== start.id) return;
    const wasDragging = dragging;
    const elapsed = Math.max(1, event.timeStamp - last.time);
    const speed = (event.clientY - last.y) / elapsed;
    start = undefined;
    dragging = false;
    if (!wasDragging) return;
    const far = offset > el.getBoundingClientRect().height * DISTANCE;
    if (event.type === 'pointerup' && (far || speed > FLICK)) {
      reset(el);
      options.dismiss();
      return;
    }
    // Spring back (instantly where motion is reduced: the transition is left to CSS).
    el.style.removeProperty('transition');
    el.removeAttribute('data-dragging');
    el.style.removeProperty('translate');
  }

  /** A click that ends a drag must not reach what lies under the pointer. */
  function onClick(event: MouseEvent) {
    if (offset > SLOP) {
      event.stopPropagation();
      event.preventDefault();
    }
    offset = 0;
  }

  watch(
    element,
    (el, old) => {
      if (old) {
        old.removeEventListener('pointerdown', onPointerdown);
        old.removeEventListener('pointermove', onPointermove);
        old.removeEventListener('pointerup', onPointerend);
        old.removeEventListener('pointercancel', onPointerend);
        old.removeEventListener('click', onClick, true);
        reset(old);
      }
      if (el) {
        el.addEventListener('pointerdown', onPointerdown);
        el.addEventListener('pointermove', onPointermove);
        el.addEventListener('pointerup', onPointerend);
        el.addEventListener('pointercancel', onPointerend);
        el.addEventListener('click', onClick, true);
      }
    },
    { immediate: true, flush: 'post' },
  );

  onBeforeUnmount(() => {
    const el = element.value;
    if (el) reset(el);
  });
}

/** True when the press is within `size` pixels of the sheet's top edge (its grab bar). */
export function nearTop(event: PointerEvent, sheet: HTMLElement, size = 28): boolean {
  return event.clientY - sheet.getBoundingClientRect().top <= size;
}
