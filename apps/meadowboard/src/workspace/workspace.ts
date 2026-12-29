import type { AppliedEvent, LocalRecord, Mutation, SyncEngine } from '@meadowboard/sync-core';
import {
  computed,
  getCurrentScope,
  inject,
  onScopeDispose,
  shallowRef,
  type App,
  type ComputedRef,
  type InjectionKey,
} from 'vue';
import { dependOn } from '../depend-on';
import { useI18n } from '../i18n/index.ts';
import type { Actor } from './records.ts';

export interface Workspace {
  readonly engine: SyncEngine;
  install(app: App): void;
}

interface WorkspaceState {
  engine: SyncEngine;
  /** Bumped on every engine change, so computed views re-read the engine. */
  revision: { value: number };
}

const WORKSPACE_KEY: InjectionKey<WorkspaceState> = Symbol('workspace');

/** Makes the engine's local data available to components as reactive views. */
export function createWorkspace(engine: SyncEngine): Workspace {
  const revision = shallowRef(0);
  engine.subscribe((change) => {
    // `events` only reports what a `view` change already showed.
    if (change.type !== 'events') revision.value += 1;
  });
  return {
    engine,
    install(app) {
      app.provide(WORKSPACE_KEY, { engine, revision });
    },
  };
}

function useState(): WorkspaceState {
  const state = inject(WORKSPACE_KEY);
  if (!state) throw new Error('useWorkspace() needs the workspace plugin');
  return state;
}

export function useEngine(): SyncEngine {
  return useState().engine;
}

/**
 * All local records of a kind, recomputed whenever the local data changes. Actors whose data was
 * erased get a placeholder name in the UI language, so no page has to look out for them.
 */
export function useRecords<T extends LocalRecord = LocalRecord>(kind: string): ComputedRef<T[]> {
  const { engine, revision } = useState();
  const records = computed(() => {
    dependOn(revision.value);
    return engine.list(kind) as T[];
  });
  if (kind !== 'actor') return records;
  const i18n = useI18n();
  return computed(() =>
    (records.value as unknown as Actor[]).some((actor) => actor.erased)
      ? records.value.map((actor) =>
          actor.erased ? { ...actor, display_name: i18n.t('actor.erased') } : actor,
        )
      : records.value,
  );
}

/**
 * True until this device has its first copy of the workspace (no snapshot applied yet), so
 * pages can show that it is loading instead of an empty workspace.
 */
export function useFirstSync(): ComputedRef<boolean> {
  const { engine, revision } = useState();
  return computed(() => {
    dependOn(revision.value);
    return engine.lastSeq === null;
  });
}

/** The changes made on this device that the server has not confirmed yet, oldest first. */
export function usePendingMutations(): ComputedRef<readonly Mutation[]> {
  const { engine, revision } = useState();
  return computed(() => {
    dependOn(revision.value);
    return engine.pendingMutations;
  });
}

/** How many local changes are still waiting to be sent to the server. */
export function usePendingCount(): ComputedRef<number> {
  const { engine, revision } = useState();
  return computed(() => {
    dependOn(revision.value);
    return engine.pendingMutations.length;
  });
}

/**
 * Calls `callback` with the server events of each applied batch that `match` accepts, as a
 * hint to refetch what isn't synced (change sets, automations). A string matches event
 * types that start with it, so `'change_set.'` matches every change set event. Stops when
 * the calling component or effect scope is disposed.
 */
export function useServerEvents(
  match: string | readonly string[] | ((event: AppliedEvent) => boolean),
  callback: (events: AppliedEvent[]) => void,
): () => void {
  const test =
    typeof match === 'function'
      ? match
      : (event: AppliedEvent) =>
          (typeof match === 'string' ? [match] : match).some((prefix) =>
            event.type.startsWith(prefix),
          );
  const stop = useState().engine.subscribe((change) => {
    if (change.type !== 'events') return;
    const matched = change.events.filter(test);
    if (matched.length > 0) callback(matched);
  });
  if (getCurrentScope()) onScopeDispose(stop);
  return stop;
}
