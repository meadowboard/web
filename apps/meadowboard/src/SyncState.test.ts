import { toast } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from './test-utils.ts';
import { setMemoryOnly } from './workspace/storage-mode.ts';

vi.mock('@meadowboard/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@meadowboard/ui')>()),
  toast: vi.fn(),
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
});
