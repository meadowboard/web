/**
 * Placement for a popup (a menu or a picker) that opens in the top layer beside its trigger,
 * so no clipping or scrolling ancestor cuts it off.
 */

/** Where a placed popup ended up: above its trigger, and from its trigger's other edge. */
export interface Flip {
  block: boolean;
  inline: boolean;
}

/** The popup's fixed position, as logical insets from the window's block and inline start. */
export interface Insets {
  block: number;
  inline: number;
}

/** The space between the trigger and the popup, and between the popup and the window's edge. */
const GAP = 4;

/** Shows a `popover="manual"` element in the top layer, if it is not shown already. */
export function showInTopLayer(element: HTMLElement | undefined): void {
  try {
    element?.showPopover?.();
  } catch {
    // Already shown.
  }
}

/**
 * Puts the popup below its trigger, lined up with the trigger's inline start or end, and keeps
 * it inside the window: above the trigger when there is more room there, from the trigger's
 * other edge when the requested one would run out of the window, and never past a window edge.
 */
export function placeBeside(
  trigger: HTMLElement,
  popup: HTMLElement,
  align: 'start' | 'end',
): { flip: Flip; at: Insets } {
  const anchor = trigger.getBoundingClientRect();
  const box = popup.getBoundingClientRect();
  const width = document.documentElement.clientWidth || window.innerWidth;
  const height = window.innerHeight;
  const rtl = getComputedStyle(trigger).direction === 'rtl';
  const block = anchor.bottom + GAP + box.height > height && anchor.top > height - anchor.bottom;
  // Physical left edges for a popup lined up with the trigger's inline start or end.
  const fromStart = rtl ? anchor.right - box.width : anchor.left;
  const fromEnd = rtl ? anchor.left : anchor.right - box.width;
  const fits = (left: number) => left >= 0 && left + box.width <= width;
  const wanted = align === 'end' ? fromEnd : fromStart;
  const other = align === 'end' ? fromStart : fromEnd;
  const inline = !fits(wanted) && fits(other);
  const left = Math.min(
    Math.max(inline ? other : wanted, GAP),
    Math.max(GAP, width - box.width - GAP),
  );
  const top = block ? Math.max(GAP, anchor.top - GAP - box.height) : anchor.bottom + GAP;
  return {
    flip: { block, inline },
    at: { block: top, inline: rtl ? width - left - box.width : left },
  };
}

/** Inline styles for a placed popup, or none while it is not placed (or is a sheet). */
export function insetStyle(at: Insets | undefined): Record<string, string> | undefined {
  return at ? { insetBlockStart: `${at.block}px`, insetInlineStart: `${at.inline}px` } : undefined;
}

const SCROLL = { capture: true, passive: true } as const;

/** Calls `follow` whenever anything scrolls or the window resizes, until the returned stop. */
export function followScroll(follow: () => void): () => void {
  document.addEventListener('scroll', follow, SCROLL);
  window.addEventListener('resize', follow);
  return () => {
    document.removeEventListener('scroll', follow, SCROLL);
    window.removeEventListener('resize', follow);
  };
}
