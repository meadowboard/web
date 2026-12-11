import { onBeforeUnmount, watch, type Ref } from 'vue';

const PROPERTY = '--mb-docked-end';

/**
 * Tells the page how tall a bar docked at the end of the viewport is (such as a sticky bar of
 * actions), as the `--mb-docked-end` custom property on the root element. The root's scroll
 * padding uses it, so a control scrolled into view when it takes focus stops above the bar
 * instead of under it (WCAG 2.4.11). The property is removed when the bar goes away.
 */
export function useDockedEnd(element: Ref<HTMLElement | null | undefined>): void {
  const root = document.documentElement;
  let observer: ResizeObserver | undefined;

  function stop() {
    observer?.disconnect();
    observer = undefined;
    root.style.removeProperty(PROPERTY);
  }

  watch(
    element,
    (el) => {
      stop();
      if (!el) return;
      const measure = () =>
        root.style.setProperty(PROPERTY, `${el.getBoundingClientRect().height}px`);
      // Measured at once, so focus moved before the first resize callback already stops above
      // the bar; the observer keeps it current as the bar wraps or changes.
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      observer = new ResizeObserver(measure);
      observer.observe(el);
    },
    { immediate: true, flush: 'post' },
  );

  onBeforeUnmount(stop);
}
