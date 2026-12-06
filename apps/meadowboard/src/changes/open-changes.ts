import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue';
import { listChangeSets, type ChangeSet } from '../connection/change-sets.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import type { Me } from '../connection/server.ts';
import { useServerEvents } from '../workspace/index.ts';

const open = ref<ChangeSet[]>();

/** Change sets someone other than `actorId` drafted, and so waits for them to review. */
export function waitingFor(sets: readonly ChangeSet[], actorId: string): number {
  return sets.filter((s) => s.author_actor_id !== actorId && s.on_behalf_of_actor_id !== actorId)
    .length;
}

export interface OpenChanges {
  /** Whether the sidebar shows Changes: owners and admins, and members with a set of their own. */
  visible: ComputedRef<boolean>;
  /** Open change sets waiting for this person to review; 0 for members. */
  waiting: ComputedRef<number>;
}

/**
 * The open change sets, for the sidebar. Loaded when the app starts, and again on
 * `change_set.*` events, when the window regains focus and when the device comes back online.
 */
export function useOpenChanges(
  enabled: () => boolean = () => true,
  fetchFn: typeof fetch = fetch,
): OpenChanges {
  const me = shallowRef<Readonly<Ref<Me | undefined>>>();
  watch(
    enabled,
    (on) => {
      if (on) me.value ??= useMe(fetchFn);
    },
    { immediate: true },
  );
  const caller = () => (enabled() ? me.value?.value : undefined);
  async function load() {
    const answer = await listChangeSets({ status: 'open', limit: 100 }, fetchFn);
    if (answer.kind === 'ok') open.value = answer.value.change_sets;
  }
  const loadIfAllowed = () => {
    const value = caller();
    if (value && value.role !== 'guest') void load();
  };
  watch(caller, loadIfAllowed, { immediate: true });
  useServerEvents('change_set.', loadIfAllowed);
  onMounted(() => {
    window.addEventListener('focus', loadIfAllowed);
    window.addEventListener('online', loadIfAllowed);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('focus', loadIfAllowed);
    window.removeEventListener('online', loadIfAllowed);
  });
  return {
    visible: computed(() => {
      const value = caller();
      if (!value || value.role === 'guest') return false;
      return canApplyChanges(value) || (open.value?.length ?? 0) > 0;
    }),
    waiting: computed(() => {
      const value = caller();
      return value && canApplyChanges(value) && open.value
        ? waitingFor(open.value, value.actor.id)
        : 0;
    }),
  };
}

/** For tests: forget the loaded change sets. */
export function resetOpenChangesForTests(): void {
  open.value = undefined;
}
