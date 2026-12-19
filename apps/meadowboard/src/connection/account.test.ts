import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { purgeSignedOutData, signOut } from './account.ts';
import { rememberAccount, rememberedAccount } from './server.ts';

const ACCOUNT = { host: 'acme.test', actorId: 'a1' };
afterEach(() => localStorage.clear());

describe('signOut', () => {
  it('clears the unread count from the app icon', async () => {
    const clearAppBadge = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clearAppBadge });
    const fetchFn = vi.fn(
      async () => new Response(null, { status: 204 }),
    ) as unknown as typeof fetch;
    try {
      expect(await signOut(ACCOUNT, fetchFn)).toBe('signed-out');
      expect(clearAppBadge).toHaveBeenCalled();
    } finally {
      delete (navigator as { clearAppBadge?: unknown }).clearAppBadge;
    }
  });

  it('ends the session, forgets the account and deletes its data on the next start', async () => {
    rememberAccount(ACCOUNT);
    const fetchFn = vi.fn(
      async () => new Response(null, { status: 204 }),
    ) as unknown as typeof fetch;
    expect(await signOut(ACCOUNT, fetchFn)).toBe('signed-out');
    expect(fetchFn).toHaveBeenCalledWith(
      '/v1/auth/sign-out',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(rememberedAccount('acme.test')).toBeUndefined();

    const deleted: string[] = [];
    const idb = {
      deleteDatabase(name: string) {
        deleted.push(name);
        const request = {} as IDBOpenDBRequest;
        queueMicrotask(() => request.onsuccess?.({} as Event));
        return request;
      },
    } as unknown as IDBFactory;
    await purgeSignedOutData(idb);
    expect(deleted).toEqual(['meadowboard:acme.test:a1']);
    await purgeSignedOutData(idb);
    expect(deleted).toHaveLength(1);
  });

  it('forgets what was opened and searched for on this device', async () => {
    localStorage.setItem('meadowboard.recent', '[{"key":"item:i1","at":1}]');
    localStorage.setItem('meadowboard.recentSearches', '["salary review"]');
    localStorage.setItem('meadowboard.commentDrafts', '{"i1":"Unsent"}');
    localStorage.setItem('meadowboard.sidebar', 'hidden');
    const fetchFn = vi.fn(
      async () => new Response(null, { status: 204 }),
    ) as unknown as typeof fetch;
    expect(await signOut(ACCOUNT, fetchFn)).toBe('signed-out');
    expect(localStorage.getItem('meadowboard.recent')).toBeNull();
    expect(localStorage.getItem('meadowboard.recentSearches')).toBeNull();
    expect(localStorage.getItem('meadowboard.commentDrafts')).toBeNull();
    // Settings of the device itself stay.
    expect(localStorage.getItem('meadowboard.sidebar')).toBe('hidden');
  });

  it('signs out everywhere with DELETE /v1/me/sessions', async () => {
    rememberAccount(ACCOUNT);
    const fetchFn = vi.fn(
      async () => new Response(null, { status: 204 }),
    ) as unknown as typeof fetch;
    expect(await signOut(ACCOUNT, fetchFn, true)).toBe('signed-out');
    expect(fetchFn).toHaveBeenCalledWith(
      '/v1/me/sessions',
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(rememberedAccount('acme.test')).toBeUndefined();
  });

  it('counts an already ended session as signed out', async () => {
    const fetchFn = (async () => new Response(null, { status: 401 })) as typeof fetch;
    expect(await signOut(ACCOUNT, fetchFn)).toBe('signed-out');
  });

  it('keeps everything when the server cannot be reached', async () => {
    localStorage.setItem('meadowboard.recentSearches', '["kept"]');
    rememberAccount(ACCOUNT);
    const fetchFn = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await signOut(ACCOUNT, fetchFn)).toBe('unreachable');
    expect(rememberedAccount('acme.test')).toEqual(ACCOUNT);
    expect(localStorage.getItem('meadowboard.recentSearches')).toBe('["kept"]');
  });
});
