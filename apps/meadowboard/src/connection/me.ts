import { hasInjectionContext, readonly, ref, type Ref } from 'vue';
import { useAccount } from './account.ts';
import { call } from './http.ts';
import type { Me } from './server.ts';

export const getMe = (fetchFn: typeof fetch = fetch) => call<Me>('GET', '/me', undefined, fetchFn);

const me = ref<Me>();
let loading: Promise<void> | undefined;

/**
 * The signed-in caller (`GET /v1/me`), loaded once per session and shared. Undefined until
 * loaded, or when there is no server: called from a component's setup without a signed-in
 * account, it isn't asked for at all.
 */
export function useMe(fetchFn: typeof fetch = fetch): Readonly<Ref<Me | undefined>> {
  if (hasInjectionContext() && !useAccount()) return readonly(me) as Readonly<Ref<Me | undefined>>;
  loading ??= getMe(fetchFn).then((answer) => {
    if (answer.kind === 'ok') me.value = answer.value;
    else loading = undefined;
  });
  return readonly(me) as Readonly<Ref<Me | undefined>>;
}

/** Owners and admins see every change set and apply them. */
export const canApplyChanges = (value: Me | undefined) =>
  value?.role === 'owner' || value?.role === 'admin';

/** For tests: forget the loaded caller. */
export function resetMeForTests(): void {
  me.value = undefined;
  loading = undefined;
}
