import { inject, provide, shallowRef, type InjectionKey, type ShallowRef } from 'vue';
import {
  cachedSnapshot,
  forgetSnapshot,
  loadPublicProject,
  PublicReadError,
  rememberSnapshot,
  type PublicFailure,
  type PublicSnapshot,
} from './api.ts';

/**
 * One public project as its pages see it. `snapshot` is what is shown; `failure` says why the
 * latest load did not work. Both can be set at once: offline, the last copy seen on this device
 * is shown with a note that it may be out of date.
 */
export interface PublicProjectState {
  snapshot: ShallowRef<PublicSnapshot | undefined>;
  failure: ShallowRef<PublicFailure | undefined>;
  loading: ShallowRef<boolean>;
  reload: () => Promise<void>;
}

const KEY: InjectionKey<PublicProjectState> = Symbol('public-project');

export function createPublicProjectState(
  projectKey: string,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): PublicProjectState {
  const snapshot = shallowRef<PublicSnapshot | undefined>(cachedSnapshot(projectKey));
  const failure = shallowRef<PublicFailure | undefined>();
  const loading = shallowRef(false);
  async function reload() {
    loading.value = true;
    try {
      const loaded = await loadPublicProject(projectKey, fetchFn);
      snapshot.value = loaded;
      failure.value = undefined;
      rememberSnapshot(loaded);
    } catch (error) {
      const reason: PublicFailure =
        error instanceof PublicReadError ? error.failure : { kind: 'unreachable' };
      failure.value = reason;
      // A project that stopped being public must not keep showing from this device's copy.
      if (reason.kind === 'not-found') {
        snapshot.value = undefined;
        forgetSnapshot(projectKey);
      }
    } finally {
      loading.value = false;
    }
  }
  return { snapshot, failure, loading, reload };
}

export function providePublicProject(state: PublicProjectState): void {
  provide(KEY, state);
}

export function usePublicProject(): PublicProjectState {
  const state = inject(KEY);
  if (!state) throw new Error('usePublicProject() needs a public project page above it');
  return state;
}
