import { onBeforeUnmount, onMounted, onUpdated, type Ref } from 'vue';

/**
 * Makes `toolbar` an APG toolbar: one of its `items` is in the tab order, the arrow keys move
 * between them (mirrored right to left), and Home and End go to the first and the last. Focus
 * comes back to the item used last. Keys in anything else inside the toolbar, such as a
 * picker's filter field, are left alone.
 */
export function useRovingToolbar(toolbar: Ref<HTMLElement | undefined>, items: string): void {
  let current: HTMLElement | undefined;

  const list = () =>
    toolbar.value
      ? [...toolbar.value.querySelectorAll<HTMLElement>(items)].filter(
          (el) => !el.hasAttribute('disabled'),
        )
      : [];

  /** Keeps exactly one item tabbable: the current one, else the first. */
  function sync() {
    const all = list();
    if (!current || !all.includes(current)) current = all[0];
    for (const el of all) el.tabIndex = el === current ? 0 : -1;
  }

  function move(to: HTMLElement | undefined) {
    if (!to) return;
    current = to;
    sync();
    to.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const all = list();
    const at = all.indexOf(event.target as HTMLElement);
    if (at === -1) return;
    const rtl = getComputedStyle(toolbar.value!).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next: HTMLElement | undefined;
    if (event.key === forward) next = all[(at + 1) % all.length];
    else if (event.key === back) next = all[(at - 1 + all.length) % all.length];
    else if (event.key === 'Home') next = all[0];
    else if (event.key === 'End') next = all.at(-1);
    else return;
    event.preventDefault();
    move(next);
  }

  function onFocusin(event: FocusEvent) {
    const target = event.target as HTMLElement;
    if (list().includes(target) && target !== current) {
      current = target;
      sync();
    }
  }

  let bound: HTMLElement | undefined;
  function bind(to: HTMLElement | undefined) {
    if (bound === to) return;
    bound?.removeEventListener('keydown', onKeydown);
    bound?.removeEventListener('focusin', onFocusin);
    bound = to;
    bound?.addEventListener('keydown', onKeydown);
    bound?.addEventListener('focusin', onFocusin);
    if (!bound) current = undefined;
  }

  const refresh = () => {
    bind(toolbar.value);
    sync();
  };
  onMounted(refresh);
  onUpdated(refresh);
  onBeforeUnmount(() => bind(undefined));
}

/** The item of `toolbar` that Tab would reach: where focus goes when the toolbar is entered. */
export function toolbarEntry(toolbar: HTMLElement | undefined): HTMLElement | undefined {
  return toolbar?.querySelector<HTMLElement>('[tabindex="0"]') ?? undefined;
}
