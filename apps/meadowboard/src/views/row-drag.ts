import { announce } from '@meadowboard/ui';
import { onBeforeUnmount, ref, shallowRef, type Ref } from 'vue';

/** Where a dragged row would land: in a group, before a row of it or (null) at its end. */
export interface DropTarget {
  groupKey: string;
  beforeId: string | null;
}

/** Pointer movement that starts a drag with a mouse or pen, in CSS pixels. */
export const DRAG_THRESHOLD = 4;
/** How long a finger rests on a row before it lifts. */
export const TOUCH_HOLD_MS = 300;
/** Finger movement during the hold that means the person is scrolling instead. */
export const TOUCH_SLOP = 8;
/** Distance from the window's top or bottom edge where the page scrolls during a drag. */
export const EDGE = 48;

interface Pending {
  id: string;
  /** The group the row was picked up from. */
  groupKey: string;
  pointerId: number;
  touch: boolean;
  x: number;
  y: number;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Pointer and touch dragging for list rows. Rows carry `data-item-id`, groups `data-group-key`,
 * and folded groups have their row list `hidden`. A mouse or pen drag starts after 4px; a finger
 * has to rest 300ms first, so scrolling still works. While dragging, the page scrolls near the
 * window's edges, `Escape` cancels, and the click that ends the drag does not open the item.
 * Keyboard and menu moves are the alternatives; this only adds the pointer path.
 */
export function useRowDrag(options: {
  root: Ref<HTMLElement | undefined>;
  /** False while rows can't move at all, such as in an archived project. */
  enabled: () => boolean;
  /** Set while the list is sorted: rows don't move, and this is said instead. */
  blockedMessage: () => string | undefined;
  onDrop: (id: string, target: DropTarget, fromGroupKey: string) => void;
  /** The rows' selector. Defaults to list rows. */
  rows?: string;
  /**
   * Groups side by side (board columns) instead of stacked: the group is found across, then
   * the row down, and the element this returns scrolls sideways near its edges.
   */
  across?: () => HTMLElement | undefined;
  /**
   * Groups laid out in a grid (calendar days): the group is the one under the pointer, else the
   * nearest one, and a drop always lands at its end.
   */
  grid?: boolean;
}) {
  const rowSelector = options.rows ?? 'li.row';
  /** The row being dragged, where the pointer is, and the group it was picked up from. */
  const dragging = shallowRef<{ id: string; x: number; y: number; from: string } | null>(null);
  const target = ref<DropTarget | null>(null);
  let pending: Pending | null = null;
  let frame = 0;
  let lastY = 0;
  let lastX = 0;

  function rowsOf(section: Element, id: string) {
    return [...section.querySelectorAll<HTMLElement>(rowSelector)].filter(
      (row) => row.dataset.itemId !== id,
    );
  }

  /** The group and the row the pointer is over, from the rows' current boxes. */
  function locate(x: number, y: number, id: string): DropTarget | null {
    const sections = [
      ...(options.root.value?.querySelectorAll<HTMLElement>('[data-group-key]') ?? []),
    ];
    if (sections.length === 0) return null;
    if (options.grid)
      return { groupKey: nearestCell(sections, x, y).dataset.groupKey ?? '', beforeId: null };
    const section = options.across ? nearestAcross(sections, x) : nearestDown(sections, y);
    const groupKey = section.dataset.groupKey ?? '';
    if (section.querySelector('ul[hidden]')) return { groupKey, beforeId: null };
    const before = rowsOf(section, id).find((row) => {
      const box = row.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    return { groupKey, beforeId: before?.dataset.itemId ?? null };
  }

  function nearestDown(sections: HTMLElement[], y: number) {
    return (
      sections.find((s) => {
        const box = s.getBoundingClientRect();
        return y >= box.top && y < box.bottom;
      }) ?? (y < sections[0]!.getBoundingClientRect().top ? sections[0]! : sections.at(-1)!)
    );
  }

  /** The cell under the point, else the nearest one. */
  function nearestCell(sections: HTMLElement[], x: number, y: number) {
    let best = sections[0]!;
    let bestDistance = Infinity;
    for (const s of sections) {
      const box = s.getBoundingClientRect();
      const dx = x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
      const dy = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0;
      const distance = Math.hypot(dx, dy);
      if (distance < bestDistance) [best, bestDistance] = [s, distance];
    }
    return best;
  }

  /** The column under `x`, else the nearest one; logical order doesn't matter here. */
  function nearestAcross(sections: HTMLElement[], x: number) {
    let best = sections[0]!;
    let bestDistance = Infinity;
    for (const s of sections) {
      const box = s.getBoundingClientRect();
      const distance = x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
      if (distance < bestDistance) [best, bestDistance] = [s, distance];
    }
    return best;
  }

  /** Sideways speed for a board near its inline edges, like the window's top and bottom. */
  function acrossStep(): number {
    const scroller = options.across?.();
    if (!scroller) return 0;
    const box = scroller.getBoundingClientRect();
    const distance =
      lastX < box.left + EDGE
        ? lastX - (box.left + EDGE)
        : lastX > box.right - EDGE
          ? lastX - (box.right - EDGE)
          : 0;
    if (distance === 0) return 0;
    const step = Math.max(-16, Math.min(16, distance / 3));
    scroller.scrollBy(step, 0);
    return step;
  }

  function autoScroll() {
    frame = 0;
    if (!dragging.value) return;
    const height = window.innerHeight;
    const distance =
      lastY < EDGE ? lastY - EDGE : lastY > height - EDGE ? lastY - (height - EDGE) : 0;
    // Faster nearer the edge, up to about 16px a frame.
    if (distance !== 0) window.scrollBy(0, Math.max(-16, Math.min(16, distance / 3)));
    const sideways = acrossStep();
    if (distance !== 0 || sideways !== 0) {
      target.value = locate(lastX, lastY, dragging.value.id);
      frame = requestAnimationFrame(autoScroll);
    }
  }

  function lift() {
    if (!pending) return;
    const message = options.blockedMessage();
    if (message) {
      announce(message);
      stop();
      return;
    }
    dragging.value = { id: pending.id, x: pending.x, y: pending.y, from: pending.groupKey };
    target.value = locate(pending.x, pending.y, pending.id);
    document.documentElement.classList.add('mb-dragging');
  }

  function onPointerdown(event: PointerEvent) {
    if (!options.enabled() || event.button !== 0 || !event.isPrimary) return;
    const element = event.target as HTMLElement;
    // Controls in the row keep their own behaviour.
    if (element.closest('input, button, [role="menu"]')) return;
    const row = element.closest<HTMLElement>(rowSelector);
    const id = row?.dataset.itemId;
    if (!id) return;
    stop();
    const touch = event.pointerType === 'touch';
    const groupKey = row.closest<HTMLElement>('[data-group-key]')?.dataset.groupKey ?? '';
    pending = {
      id,
      groupKey,
      pointerId: event.pointerId,
      touch,
      x: event.clientX,
      y: event.clientY,
    };
    if (touch) pending.timer = setTimeout(lift, TOUCH_HOLD_MS);
    document.addEventListener('pointermove', onPointermove);
    document.addEventListener('pointerup', onPointerup);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('touchmove', onTouchmove, { passive: false });
    document.addEventListener('contextmenu', onContextmenu, true);
  }

  function onPointermove(event: PointerEvent) {
    if (!pending || event.pointerId !== pending.pointerId) return;
    if (!dragging.value) {
      const moved = Math.hypot(event.clientX - pending.x, event.clientY - pending.y);
      if (pending.touch) {
        if (moved > TOUCH_SLOP) stop();
        return;
      }
      if (moved < DRAG_THRESHOLD) return;
      lift();
      if (!dragging.value) return;
    }
    event.preventDefault();
    lastY = event.clientY;
    lastX = event.clientX;
    dragging.value = { id: pending.id, x: event.clientX, y: event.clientY, from: pending.groupKey };
    target.value = locate(event.clientX, event.clientY, pending.id);
    if (!frame) frame = requestAnimationFrame(autoScroll);
  }

  function onPointerup(event: PointerEvent) {
    if (!pending || event.pointerId !== pending.pointerId) return;
    const drop = dragging.value && target.value;
    const { id, groupKey } = pending;
    if (dragging.value) suppressClick();
    stop();
    if (drop) options.onDrop(id, drop, groupKey);
  }

  function onCancel() {
    stop();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !dragging.value) return;
    event.preventDefault();
    event.stopPropagation();
    stop();
  }

  function onTouchmove(event: TouchEvent) {
    // Once a row is lifted, the finger moves the row, not the page.
    if (dragging.value && event.cancelable) event.preventDefault();
  }

  function onContextmenu(event: Event) {
    // A long press would otherwise open the link's context menu on touch screens.
    if (pending?.touch) event.preventDefault();
  }

  /** The click that ends a drag lands on the row's link; it must not open the item. */
  function suppressClick() {
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 0);
  }

  function stop() {
    if (pending?.timer) clearTimeout(pending.timer);
    pending = null;
    dragging.value = null;
    target.value = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    document.documentElement.classList.remove('mb-dragging');
    document.removeEventListener('pointermove', onPointermove);
    document.removeEventListener('pointerup', onPointerup);
    document.removeEventListener('pointercancel', onCancel);
    document.removeEventListener('keydown', onKeydown, true);
    document.removeEventListener('touchmove', onTouchmove);
    document.removeEventListener('contextmenu', onContextmenu, true);
  }

  onBeforeUnmount(stop);

  return { dragging, target, onPointerdown };
}
