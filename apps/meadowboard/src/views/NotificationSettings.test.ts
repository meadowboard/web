import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const DEVICE = {
  id: 'd-phone',
  channel: 'web_push',
  device_label: 'Firefox · Android',
  created_at: '2026-11-20T08:00:00Z',
  last_used_at: null,
};
const PREFERENCES = {
  mentioned: true,
  assigned: true,
  review_requested: true,
  proposal_decided: false,
  replied: true,
  commented: false,
  status_changed: false,
  due_soon: true,
  overdue: true,
  project_update_posted: false,
  change_set_waiting: true,
  change_set_decided: true,
};

type Call = { path: string; method: string; body?: unknown };

function fakeServer(role?: string, email?: Record<string, boolean>) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (path === '/v1/notifications/preferences') return json({ push: PREFERENCES, email });
      if (path === '/v1/push-subscriptions' && method === 'GET')
        return json({ subscriptions: [DEVICE] });
      if (path === '/v1/push-subscriptions' && method === 'POST')
        return json({ ...DEVICE, id: 'd-here', device_label: 'Chrome · Linux' }, 201);
      if (path === '/v1/push/vapid-public-key') return json({ key: 'BAAA' });
      if (path === '/v1/mutations') return json({ status: 'applied', seq: 3 });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (path === '/v1/me' && role) return json({ actor: { id: 'me', kind: 'human' }, role });
      if (path.startsWith('/v1/me/')) return json({ sessions: [], connections: [] });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

/** Makes this browser look able to receive push, with the given permission answer. */
function supportPush(permission: NotificationPermission) {
  const subscription = {
    toJSON: () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => true),
  };
  let current: typeof subscription | null = null;
  const pushManager = {
    getSubscription: vi.fn(async () => current),
    subscribe: vi.fn(async () => (current = subscription)),
  };
  vi.stubGlobal('PushManager', function PushManager() {});
  vi.stubGlobal('Notification', { requestPermission: vi.fn(async () => permission) });
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { ready: Promise.resolve({ pushManager }) },
    configurable: true,
  });
  onTestFinished(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });
  return { pushManager, subscription };
}

async function open() {
  const mounted = await mountApp({
    path: '/preferences',
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  const section = mounted.wrapper
    .findAll('main section')
    .find((s) => s.find('h2').text() === 'Notifications')!;
  return { ...mounted, section };
}

describe('NotificationSettings', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetMeForTests();
  });

  it('shows the push reasons and saves a change at once', async () => {
    const calls = fakeServer();
    const { wrapper, section } = await open();
    const boxes = section.findAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes.map((b) => b.element.checked)).toEqual([
      true,
      true,
      true,
      false,
      true,
      false,
      false,
      true,
      true,
      false,
      true,
    ]);
    expect(section.text()).toContain('A change set I drafted is applied or discarded');
    expect(section.text()).toContain('Someone replies to a comment thread I wrote in');
    expect(section.text()).toContain('A project I follow posts an update');
    expect(section.text()).toContain("An item I'm responsible for is overdue");
    expect(section.text()).not.toContain('A change set waits for my review');
    await boxes[5]!.setValue(true);
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/mutations',
      body: { name: 'setNotificationPreferences', args: { push: { commented: true } } },
    });
    wrapper.unmount();
  });

  it('shows the email reasons when the server emails notifications, and saves a change', async () => {
    const email = {
      ...PREFERENCES,
      due_soon: false,
      change_set_decided: false,
    };
    const calls = fakeServer(undefined, email);
    const { wrapper, section } = await open();
    expect(section.find('fieldset[data-channel="email"] legend').text()).toBe('Email me when');
    const boxes = section.findAll<HTMLInputElement>(
      'fieldset[data-channel="email"] input[type="checkbox"]',
    );
    expect(boxes.map((b) => b.element.checked)).toEqual([
      true,
      true,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
    await boxes[0]!.setValue(false);
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/mutations',
      body: { name: 'setNotificationPreferences', args: { email: { mentioned: false } } },
    });
    // The push choices stay as they were.
    const push = section.findAll<HTMLInputElement>(
      'fieldset[data-channel="push"] input[type="checkbox"]',
    );
    expect(push[0]!.element.checked).toBe(true);
    wrapper.unmount();
  });

  it('leaves email out when the server does not email notifications', async () => {
    fakeServer();
    const { wrapper, section } = await open();
    expect(section.find('fieldset[data-channel="email"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('offers owners and admins push for change sets waiting for them', async () => {
    fakeServer('admin');
    const { wrapper, section } = await open();
    await vi.waitFor(() => expect(section.text()).toContain('A change set waits for my review'));
    expect(section.findAll('input[type="checkbox"]')).toHaveLength(12);
    wrapper.unmount();
  });

  it('says when this browser cannot get push, and still lists other devices', async () => {
    const calls = fakeServer();
    const { wrapper, section } = await open();
    expect(section.text()).toContain("This browser can't show push notifications.");
    expect(section.text()).toContain('Firefox · Android');
    await section.get('button[aria-label="Remove Firefox · Android"]').trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/push-subscriptions/d-phone',
      method: 'DELETE',
    });
    expect(section.text()).not.toContain('Firefox · Android');
    wrapper.unmount();
  });

  it('turns push on for this device, and off again', async () => {
    const calls = fakeServer();
    const { pushManager, subscription } = supportPush('granted');
    const { wrapper, section } = await open();
    expect(section.text()).toContain('Push notifications are off for this device.');
    await section
      .findAll('button')
      .find((b) => b.text() === 'Turn on push notifications')!
      .trigger('click');
    await flush();
    await flush();
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    expect(
      calls.find((c) => c.method === 'POST' && c.path === '/v1/push-subscriptions')?.body,
    ).toEqual({
      channel: 'web_push',
      web_push: { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } },
      device_label: expect.any(String),
    });
    expect(section.text()).toContain('Push notifications are on for this device.');
    expect(section.text()).toContain('Chrome · Linux This device');

    await section
      .findAll('button')
      .find((b) => b.text() === 'Turn off push notifications')!
      .trigger('click');
    await flush();
    await flush();
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(calls.at(-1)).toMatchObject({ path: '/v1/push-subscriptions/d-here', method: 'DELETE' });
    expect(section.text()).toContain('Push notifications are off for this device.');
    wrapper.unmount();
  });

  it('explains blocked notifications', async () => {
    fakeServer();
    supportPush('denied');
    const { wrapper, section } = await open();
    await section
      .findAll('button')
      .find((b) => b.text() === 'Turn on push notifications')!
      .trigger('click');
    await flush();
    expect(section.get('[role="alert"]').text()).toContain(
      'Notifications are blocked for this site.',
    );
    wrapper.unmount();
  });
});
