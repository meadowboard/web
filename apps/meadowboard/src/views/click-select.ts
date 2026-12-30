import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import { isApple } from '../undo.ts';

/**
 * Shift+F10 or the context menu key, which open an item's own menu from the keyboard, as a
 * right-click does with the pointer.
 */
export const isMenuKey = (event: KeyboardEvent) =>
  (event.key === 'F10' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) ||
  event.key === 'ContextMenu';

/** Ctrl+A (⌘A on Apple devices), which selects every item shown. */
export const isSelectAll = (event: KeyboardEvent) =>
  (isApple ? event.metaKey : event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === 'a';

/**
 * On a touch screen a row's checkbox stays out of the way until something is selected, so the
 * row's menu offers to select it. Pointers that hover show the checkbox instead.
 */
export const selectsFromMenu = () =>
  globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches === false;

export interface ClickSelectionOptions {
  /** The selected item ids. */
  selected: Ref<Set<string>>;
  /** The element that holds one item: it carries `data-item-id`. */
  row: string;
  /** False while nothing may be selected, such as in an archived project. */
  enabled: () => boolean;
}

/**
 * Mouse selection shared by the list, the board and the table: Shift+click selects the
 * items between the last one clicked and this one, and Ctrl+click (Cmd+click on macOS)
 * on an item selects it or clears it. Neither opens the item. A plain click on an item's
 * checkbox sets where the next range starts.
 *
 * Mark the element that holds the items with `data-click-select`. The listener is a plain
 * capture listener on the document, so it runs before the item's own link, button or menu,
 * and stays out of the way of Vue's own event handlers on them.
 */
export function useClickSelection(options: ClickSelectionOptions) {
  let anchor: string | undefined;

  function setAnchor(id: string) {
    anchor = id;
  }

  function onClickCapture(event: MouseEvent) {
    if (!options.enabled() || event.button !== 0 || event.altKey) return;
    const target = event.target as Element;
    const container = target.closest<HTMLElement>('[data-click-select]');
    const row = target.closest<HTMLElement>(options.row);
    const id = row?.dataset.itemId;
    if (!container || !row || !id || !container.contains(row)) return;
    const onCheckbox = Boolean(target.closest('input[type="checkbox"]'));
    const toggleKey = event.ctrlKey || event.metaKey;
    if (!event.shiftKey && !toggleKey) {
      if (onCheckbox) anchor = id;
      return;
    }
    // Ctrl+click on the checkbox already toggles it.
    if (!event.shiftKey && onCheckbox) {
      anchor = id;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const next = new Set(options.selected.value);
    if (event.shiftKey) {
      const ids = [...container.querySelectorAll<HTMLElement>(`${options.row}[data-item-id]`)].map(
        (element) => element.dataset.itemId!,
      );
      const from = anchor && ids.includes(anchor) ? ids.indexOf(anchor) : ids.indexOf(id);
      const to = ids.indexOf(id);
      // The checkbox's click decides whether the range is selected or cleared;
      // a click elsewhere on the item always selects.
      const select = onCheckbox ? !next.has(id) : true;
      for (const rangeId of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) {
        if (select) next.add(rangeId);
        else next.delete(rangeId);
      }
      if (anchor === undefined || !ids.includes(anchor)) anchor = id;
    } else {
      if (next.has(id)) next.delete(id);
      else next.add(id);
      anchor = id;
    }
    options.selected.value = next;
  }

  onMounted(() => document.addEventListener('click', onClickCapture, true));
  onBeforeUnmount(() => document.removeEventListener('click', onClickCapture, true));

  return { setAnchor };
}
