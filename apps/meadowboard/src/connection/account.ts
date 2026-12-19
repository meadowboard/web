import { inject, type App, type InjectionKey } from 'vue';
import { clearAppIcon } from '../app-badge.ts';
import { forgetPersonalStorage } from '../personal-storage.ts';
import { accountDatabase, API_BASE, forgetAccount, type Account } from './server.ts';

/** Databases to delete on the next start, once nothing has them open. */
const PURGE_KEY = 'meadowboard.purge';

/** Deletes the local databases of accounts that signed out. Call it before opening any. */
export async function purgeSignedOutData(idb: IDBFactory | undefined = globalThis.indexedDB) {
  let names: string[] = [];
  try {
    names = JSON.parse(localStorage.getItem(PURGE_KEY) ?? '[]') as string[];
  } catch {
    return;
  }
  if (!idb || names.length === 0) return;
  await Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve) => {
          const request = idb.deleteDatabase(name);
          request.onsuccess = request.onerror = request.onblocked = () => resolve();
        }),
    ),
  );
  try {
    localStorage.removeItem(PURGE_KEY);
  } catch {
    // Tried again next time.
  }
}

function schedulePurge(name: string) {
  try {
    const names = JSON.parse(localStorage.getItem(PURGE_KEY) ?? '[]') as string[];
    localStorage.setItem(PURGE_KEY, JSON.stringify([...new Set([...names, name])]));
  } catch {
    // Without storage there is nothing to purge either: the data lived in memory.
  }
}

export type SignOutResult = 'signed-out' | 'unreachable';

/**
 * Ends the session on the server, then forgets the account on this device and deletes its local
 * data on the next start, so the next person on a shared device sees none of it. What it
 * opened and searched for is forgotten at once. `everywhere`
 * also ends every other session of the person on the workspace and disconnects every client
 * they connected (`DELETE /v1/me/sessions`).
 */
export async function signOut(
  account: Account,
  fetchFn: typeof fetch = fetch,
  everywhere = false,
): Promise<SignOutResult> {
  try {
    const response = await fetchFn(
      everywhere ? `${API_BASE}/me/sessions` : `${API_BASE}/auth/sign-out`,
      { method: everywhere ? 'DELETE' : 'POST', credentials: 'same-origin' },
    );
    // 401: the session had already ended. Either way it is over now.
    if (!response.ok && response.status !== 401) return 'unreachable';
  } catch {
    return 'unreachable';
  }
  forgetAccount();
  forgetPersonalStorage();
  clearAppIcon();
  schedulePurge(accountDatabase(account));
  return 'signed-out';
}

export interface AccountContext {
  account: Account;
  /** Signs out on this device, or everywhere on the workspace. */
  signOut(everywhere?: boolean): Promise<SignOutResult>;
}

export const ACCOUNT_KEY: InjectionKey<AccountContext> = Symbol('account');

/** Makes the signed-in account available to the app. Local-only and demo starts have none. */
export function provideAccount(app: App, context: AccountContext): void {
  app.provide(ACCOUNT_KEY, context);
}

export function useAccount(): AccountContext | undefined {
  return inject(ACCOUNT_KEY, undefined);
}
