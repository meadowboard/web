import { onBeforeUnmount, onMounted } from 'vue';

export interface EdgeSwipeOptions {
  /** Whether the gesture is on right now (the phone layout). */
  enabled: () => boolean;
  /** Runs once a swipe from the edge goes far enough. */
  open: () => void;
}

const EDGE = 24; // px from the inline-start edge where a swipe may start
const DISTANCE = 40; // px toward the inline end that opens
const SLOP = 10; // px of vertical movement that makes it a scroll instead

/**
 * Opens something (the navigation drawer) when one finger swipes in from the inline-start edge
 * of the screen. It listens to touch events, which keep coming while the browser scrolls, and
 * never blocks scrolling. It does nothing while a modal dialog is open. The gesture is only a
 * shortcut for the drawer button (WCAG 2.5.1).
 */
export function useEdgeSwipe(options: EdgeSwipeOptions): void {
  let start: { id: number; x: number; y: number; dir: number } | undefined;

  function onTouchstart(event: TouchEvent) {
    start = undefined;
    if (event.touches.length !== 1 || !options.enabled()) return;
    if (document.querySelector('dialog[open]')) return;
    const touch = event.touches[0]!;
    const dir = getComputedStyle(document.documentElement).direction === 'rtl' ? -1 : 1;
    const fromEdge = dir === 1 ? touch.clientX : window.innerWidth - touch.clientX;
    if (fromEdge > EDGE) return;
    start = { id: touch.identifier, x: touch.clientX, y: touch.clientY, dir };
  }

  function onTouchmove(event: TouchEvent) {
    if (!start) return;
    const touch = [...event.touches].find((t) => t.identifier === start!.id);
    if (!touch || event.touches.length !== 1) {
      start = undefined;
      return;
    }
    const dx = (touch.clientX - start.x) * start.dir;
    const dy = Math.abs(touch.clientY - start.y);
    if (dy > SLOP && dy > dx) {
      start = undefined;
      return;
    }
    if (dx >= DISTANCE && dx > dy * 1.5) {
      start = undefined;
      options.open();
    }
  }

  function onTouchend() {
    start = undefined;
  }

  onMounted(() => {
    document.addEventListener('touchstart', onTouchstart, { passive: true });
    document.addEventListener('touchmove', onTouchmove, { passive: true });
    document.addEventListener('touchend', onTouchend, { passive: true });
    document.addEventListener('touchcancel', onTouchend, { passive: true });
  });
  onBeforeUnmount(() => {
    document.removeEventListener('touchstart', onTouchstart);
    document.removeEventListener('touchmove', onTouchmove);
    document.removeEventListener('touchend', onTouchend);
    document.removeEventListener('touchcancel', onTouchend);
  });
}
