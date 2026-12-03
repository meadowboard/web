import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from './test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
];

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

afterEach(() => {
  vi.restoreAllMocks();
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
});
