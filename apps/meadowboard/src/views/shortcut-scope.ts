import { inject, provide, type InjectionKey, type Ref } from 'vue';

const SCOPE: InjectionKey<Ref<HTMLElement | null | undefined>> = Symbol('shortcut scope');

/**
 * Limits the item page's single-key shortcuts (E, M, S, A, P, L…) to an element. The item page
 * sets one when it is shown in a panel beside a list, so its keys act only while focus is in
 * the panel and the list keeps its own.
 */
export function provideShortcutScope(element: Ref<HTMLElement | null | undefined>): void {
  provide(SCOPE, element);
}

/** Whether a key event belongs to this part of the page: always, unless a scope was set. */
export function useShortcutScope(): (event: Event) => boolean {
  const scope = inject(SCOPE, undefined);
  return (event) => {
    if (!scope) return true;
    const target = event.target;
    return Boolean(scope.value && target instanceof Node && scope.value.contains(target));
  };
}
