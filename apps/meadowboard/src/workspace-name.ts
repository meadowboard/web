import { computed, readonly, ref, type ComputedRef, type Ref } from 'vue';
import { getConfig } from './connection/config.ts';
import { useServerEvents } from './workspace/index.ts';

/**
 * The workspace's name from its settings: a string, `null` while it has none, or `undefined`
 * until it is known. Shared by every component.
 */
const name = ref<string | null>();
let loading: Promise<void> | undefined;

async function load(fetchFn: typeof fetch) {
  const answer = await getConfig(fetchFn);
  // A missing name (an older server) counts as none.
  if (answer.kind === 'ok') name.value = answer.value.settings.name ?? null;
}

/** Records a name the client just saved, before the server's event arrives. */
export function setWorkspaceName(next: string | null): void {
  name.value = next;
}

export function resetWorkspaceNameForTests(): void {
  name.value = undefined;
  loading = undefined;
}

export interface WorkspaceName {
  /** The saved name, `null` while unnamed, `undefined` until known. */
  saved: Readonly<Ref<string | null | undefined>>;
  /** What to call the workspace: its name, or the host while it has none. */
  label: ComputedRef<string>;
}

/**
 * Loads the workspace's name once and follows `settings.updated`. Call it from a component's setup
 * inside the workspace; outside, use {@link workspaceNameState}.
 */
export function useWorkspaceName(fetchFn: typeof fetch = fetch): WorkspaceName {
  loading ??= load(fetchFn);
  useServerEvents('settings.', () => void load(fetchFn));
  return workspaceNameState();
}

/** The shared name without loading it. */
export function workspaceNameState(): WorkspaceName {
  return {
    saved: readonly(name),
    label: computed(() => name.value || location.host),
  };
}
