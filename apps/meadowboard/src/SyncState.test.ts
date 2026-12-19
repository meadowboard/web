import { announce, dismissToast, toast } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { reportSyncStatus, setSyncRetry } from './sync-status.ts';
import { flush, mountApp } from './test-utils.ts';
import { setMemoryOnly } from './workspace/storage-mode.ts';

vi.mock('@meadowboard/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@meadowboard/ui')>()),
  toast: vi.fn(() => 7),
  dismissToast: vi.fn(),
  announce: vi.fn(),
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

  it('lists the changes waiting to sync in words, behind a disclosure button', async () => {
    const { wrapper, engine } = await mountApp({
      records: [
        ...records,
        {
          kind: 'status',
          record: {
            id: 's-done',
            project_id: 'p1',
            name_key: 'status.done',
            name: null,
            category: 'done',
            position: 0,
          },
        },
        {
          kind: 'item',
          record: { id: 'i1', project_id: 'p1', number: 12, title: 'Hero', rank: 'a', version: 1 },
        },
        { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Ada' } },
      ],
    });
    await engine.mutate('setStatus', { item_id: 'i1', status_id: 's-done' });
    await engine.mutate('assign', { item_id: 'i1', assignee_actor_id: 'a1' });
    await engine.mutate('archiveItem', { item_id: 'i1' });
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    const button = wrapper.get('header .sync-state button');
    expect(button.text()).toBe('4 changes waiting to sync');
    expect(button.attributes('aria-expanded')).toBe('false');
    expect(wrapper.find('header .sync-state li').exists()).toBe(false);
    await button.trigger('click');
    expect(button.attributes('aria-expanded')).toBe('true');
    const list = wrapper.get(`#${button.attributes('aria-controls')}`);
    expect(list.findAll('li').map((li) => li.text())).toEqual([
      'Set the status of WEB-12 to Done',
      'Assign WEB-12 to Ada',
      'Archive WEB-12',
      'Another change',
    ]);
    await button.trigger('click');
    expect(wrapper.find(`#${button.attributes('aria-controls')}`).exists()).toBe(false);
    wrapper.unmount();
  });

  it('names at most eight changes, and counts the rest', async () => {
    const { wrapper, engine } = await mountApp({ records });
    for (let i = 0; i < 10; i++)
      await engine.mutate('updateProject', { project_id: 'p1', fields: { name: `Site ${i}` } });
    await flush();
    await wrapper.get('header .sync-state button').trigger('click');
    expect(wrapper.findAll('header .sync-state li')).toHaveLength(8);
    expect(wrapper.get('header .sync-state .more').text()).toBe('and 2 more changes');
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

  it('says Up to date on a signed-in device while the stream is live', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    const { wrapper } = await mountApp({
      records,
      account: { account: { host: 'acme.test', actorId: 'me' }, signOut: async () => 'signed-out' },
    });
    reportSyncStatus('online');
    await flush();
    const state = wrapper.get('header .sync-state');
    expect(state.text()).toBe('Up to date');
    expect(state.classes()).toContain('up-to-date');
    reportSyncStatus('offline');
    reportSyncStatus('connecting');
    await flush();
    expect(wrapper.find('header .sync-state').exists()).toBe(false);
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
    await state.get('button.retry').trigger('click');
    expect(retry).toHaveBeenCalledOnce();
    reportSyncStatus('connecting');
    await flush();
    expect(wrapper.get('header .sync-state button.retry').attributes('aria-disabled')).toBe('true');
    reportSyncStatus('online');
    await flush();
    expect(wrapper.get('header .sync-state').text()).toBe('1 change waiting to sync');
    wrapper.unmount();
  });

  it('says when it last synced while offline, behind the disclosure button', async () => {
    const { wrapper } = await mountApp({ records });
    const fiveMinutesAgo = Date.now() - 5 * 60_000;
    reportSyncStatus('online', fiveMinutesAgo);
    reportSyncStatus('offline', fiveMinutesAgo);
    setOnline(false);
    await flush();
    const button = wrapper.get('header .sync-state button.summary');
    expect(button.text()).toBe('Offline');
    expect(button.attributes('aria-expanded')).toBe('false');
    await button.trigger('click');
    const details = wrapper.get(`#${button.attributes('aria-controls')}`);
    expect(details.get('.last-synced').text()).toBe('Last synced 5 minutes ago');
    expect(details.get('time').attributes('datetime')).toBe(new Date(fiveMinutesAgo).toISOString());
    // Without a connection there is nothing to sync now.
    expect(details.find('.sync-now').exists()).toBe(false);
    expect(details.find('h2').exists()).toBe(false);
    wrapper.unmount();
  });

  it('takes the moment the connection went as the last sync, while the stream was live', async () => {
    const { wrapper } = await mountApp({ records });
    reportSyncStatus('online');
    setOnline(false);
    await flush();
    await wrapper.get('header .sync-state button.summary').trigger('click');
    expect(wrapper.get('header .sync-state .last-synced').text()).toBe('Last synced this minute');
    setOnline(true);
    await flush();
    expect(wrapper.find('header .sync-state').exists()).toBe(false);
    wrapper.unmount();
  });

  it('offers Sync now while changes wait for a dropped connection', async () => {
    const retry = vi.fn();
    setSyncRetry(retry);
    const { wrapper, engine } = await mountApp({ records });
    reportSyncStatus('online');
    reportSyncStatus('offline');
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    await wrapper.get('header .sync-state button.summary').trigger('click');
    const details = wrapper.get('header .sync-state .changes');
    expect(details.get('h2').text()).toBe('Changes waiting to sync');
    expect(details.get('.last-synced').text()).toBe('Last synced this minute');
    await details.get('button.sync-now').trigger('click');
    expect(retry).toHaveBeenCalledOnce();
    reportSyncStatus('connecting');
    await flush();
    expect(wrapper.find('header .sync-state .sync-now').exists()).toBe(false);
    reportSyncStatus('online');
    await flush();
    expect(wrapper.find('header .sync-state .last-synced').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says when it is back online whether every change is saved, and says so once they are', async () => {
    const announced = vi.mocked(announce);
    const { wrapper, engine } = await mountApp({ records });
    setOnline(false);
    await flush();
    setOnline(true);
    await flush();
    expect(announced).toHaveBeenLastCalledWith('Back online. All changes saved.');
    setOnline(false);
    await engine.mutate('updateProject', { project_id: 'p1', fields: { name: 'Site' } });
    await flush();
    setOnline(true);
    await flush();
    expect(announced).toHaveBeenLastCalledWith('Back online.');
    const [mutation] = engine.pendingMutations;
    await engine.settle(mutation!.client_mutation_id, { status: 'applied' } as never);
    await flush();
    expect(announced).toHaveBeenLastCalledWith('All changes saved.');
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
