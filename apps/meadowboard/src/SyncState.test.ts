import { dismissToast, toast } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { reportSyncStatus, setSyncRetry } from './sync-status.ts';
import { flush, mountApp } from './test-utils.ts';
import { setMemoryOnly } from './workspace/storage-mode.ts';

vi.mock('@meadowboard/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@meadowboard/ui')>()),
  toast: vi.fn(() => 7),
  dismissToast: vi.fn(),
}));

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
];

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
  setMemoryOnly(false);
  reportSyncStatus('stopped');
  setSyncRetry(undefined);
});

describe('Sync state', () => {
  it('shows nothing while online with every change sent', async () => {
    const { wrapper } = await mountApp({ records });
    expect(wrapper.find('header .sync-state').exists()).toBe(false);
    wrapper.unmount();
  });

  it('counts the changes still waiting to sync', async () => {
    const { wrapper, engine } = await mountApp({ records });
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('1 change waiting to sync');
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Web' } });
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('2 changes waiting to sync');
    wrapper.unmount();
  });

  it('says when the device is offline, and that changes are kept', async () => {
    const { wrapper, engine } = await mountApp({ records });
    setOnline(false);
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('Offline');
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('Offline · 1 change kept on this device');
    setOnline(true);
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('1 change waiting to sync');
    wrapper.unmount();
  });

  it('says once that a signed-in browser without storage works online only', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    setMemoryOnly(true);
    const { wrapper, engine } = await mountApp({
      records,
      account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'signed-out' },
    });
    expect(wrapper.get('header .sync-state').text()).toBe('Online only');
    expect(toast).toHaveBeenCalledOnce();
    expect(vi.mocked(toast).mock.calls[0]?.[0]).toMatch(/can't work offline here/);
    // Waiting changes say more than the mode does.
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('1 change waiting to sync');
    wrapper.unmount();
    vi.unstubAllGlobals();
  });

  it('warns that local-only work without storage is gone after a reload', async () => {
    setMemoryOnly(true);
    const { wrapper } = await mountApp({ records });
    expect(wrapper.get('header .sync-state').text()).toBe('Not kept after reload');
    expect(vi.mocked(toast).mock.calls[0]?.[0]).toMatch(/gone when you reload/);
    wrapper.unmount();
  });

  it('says nothing about storage when the device keeps the workspace', async () => {
    await mountApp({ records }).then(({ wrapper }) => wrapper.unmount());
    expect(toast).not.toHaveBeenCalled();
  });
  it('ignores one dropped connection that comes straight back', async () => {
    const { wrapper } = await mountApp({ records });
    reportSyncStatus('online');
    reportSyncStatus('offline');
    reportSyncStatus('connecting');
    reportSyncStatus('online');
    await flush();
    expect(wrapper.find('header .sync-state').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says when syncing keeps failing while online, and retries at once', async () => {
    const retry = vi.fn();
    setSyncRetry(retry);
    const { wrapper, engine } = await mountApp({ records });
    reportSyncStatus('online');
    reportSyncStatus('offline');
    reportSyncStatus('connecting');
    reportSyncStatus('offline');
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    const state = wrapper.get('header .sync-state');
    expect(state.classes()).toContain('failing');
    expect(state.get('span:not(.dot)').text()).toBe("Couldn't sync · 1 change kept on this device");
    await state.get('button').trigger('click');
    expect(retry).toHaveBeenCalledOnce();
    reportSyncStatus('connecting');
    await flush();
    expect(wrapper.get('header .sync-state button').attributes('aria-disabled')).toBe('true');
    reportSyncStatus('online');
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('1 change waiting to sync');
    wrapper.unmount();
  });

  it('says only Offline when the device has no connection, even if syncing failed', async () => {
    const { wrapper } = await mountApp({ records });
    reportSyncStatus('failed');
    setOnline(false);
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('Offline');
    wrapper.unmount();
  });

  it('adds a toast that stays after a minute of failing, and takes it away once back', async () => {
    const retry = vi.fn();
    setSyncRetry(retry);
    const { wrapper } = await mountApp({ records });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    reportSyncStatus('online');
    reportSyncStatus('offline');
    reportSyncStatus('offline');
    await nextTick();
    expect(toast).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(toast).toHaveBeenCalledOnce();
    const [message, options] = vi.mocked(toast).mock.calls[0]!;
    expect(message).toBe("Meadowboard still can't reach the server.");
    expect(options).toMatchObject({ kind: 'error', action: { label: 'Retry' } });
    void options?.action?.run();
    expect(retry).toHaveBeenCalledOnce();
    reportSyncStatus('online');
    await nextTick();
    expect(dismissToast).toHaveBeenCalled();
    vi.useRealTimers();
    wrapper.unmount();
  });
});
