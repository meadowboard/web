import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vite-plus/test';

/** Runs public/push-sw.js against a fake service worker scope and returns its listeners. */
function loadWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn(async () => undefined);
  const client = { url: 'https://acme.test/projects', focus: vi.fn(), navigate: vi.fn() };
  const clients = { matchAll: vi.fn(async () => [client]), openWindow: vi.fn() };
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener;
    },
    registration: { showNotification },
    clients,
    location: { origin: 'https://acme.test' },
  };
  // Tests run from this package's directory.
  const source = readFileSync(join(process.cwd(), 'public/push-sw.js'), 'utf8');
  runInNewContext(source, { self: scope, URL });
  return { listeners, showNotification, client, clients };
}

/** Dispatches an event and waits for what it passed to `waitUntil`. */
async function dispatch(listener: (event: unknown) => void, event: Record<string, unknown>) {
  let pending: Promise<unknown> = Promise.resolve();
  listener({ ...event, waitUntil: (p: Promise<unknown>) => (pending = p) });
  await pending;
}

describe('push service worker', () => {
  it('shows the server text and links the notification to its item', async () => {
    const { listeners, showNotification } = loadWorker();
    const payload = {
      notification_id: 'n1',
      reason: 'mentioned',
      item: { id: 'i1', ref: 'WEB-12', title: 'Fix the export button' },
      title: 'WEB-12 Fix the export button',
      body: 'You were mentioned',
    };
    await dispatch(listeners.push!, { data: { json: () => payload } });
    expect(showNotification).toHaveBeenCalledWith('WEB-12 Fix the export button', {
      body: 'You were mentioned',
      icon: '/icons/icon-192.png',
      tag: 'i1',
      data: { url: '/projects/WEB/items/i1' },
    });
  });

  it('links a change set notification to the change set', async () => {
    const { listeners, showNotification } = loadWorker();
    const payload = {
      notification_id: 'n3',
      reason: 'change_set_waiting',
      change_set: { id: 'c1', title: 'Support desk' },
      title: 'Support desk',
      body: 'A change set waits for your review',
    };
    await dispatch(listeners.push!, { data: { json: () => payload } });
    expect(showNotification).toHaveBeenCalledWith('Support desk', {
      body: 'A change set waits for your review',
      icon: '/icons/icon-192.png',
      tag: 'c1',
      data: { url: '/changes/c1' },
    });
  });

  it('collapses project update pushes per project, opening the inbox', async () => {
    const { listeners, showNotification } = loadWorker();
    const payload = {
      notification_id: 'n4',
      reason: 'project_update_posted',
      project: { id: 'p1', name: 'Mobile app' },
      title: 'Mobile app',
      body: 'New project update',
    };
    await dispatch(listeners.push!, { data: { json: () => payload } });
    expect(showNotification).toHaveBeenCalledWith('Mobile app', {
      body: 'New project update',
      icon: '/icons/icon-192.png',
      tag: 'p1',
      data: { url: '/inbox' },
    });
  });

  it('shows a confidential notification without details, opening the inbox', async () => {
    const { listeners, showNotification } = loadWorker();
    await dispatch(listeners.push!, {
      data: { json: () => ({ notification_id: 'n2', title: 'You have a new notification' }) },
    });
    expect(showNotification).toHaveBeenCalledWith('You have a new notification', {
      body: undefined,
      icon: '/icons/icon-192.png',
      tag: 'n2',
      data: { url: '/inbox' },
    });
  });

  it('focuses an open window and takes it to the item when clicked', async () => {
    const { listeners, client, clients } = loadWorker();
    const close = vi.fn();
    await dispatch(listeners.notificationclick!, {
      notification: { close, data: { url: '/projects/WEB/items/i1' } },
    });
    expect(close).toHaveBeenCalled();
    expect(client.focus).toHaveBeenCalled();
    expect(client.navigate).toHaveBeenCalledWith('https://acme.test/projects/WEB/items/i1');
    expect(clients.openWindow).not.toHaveBeenCalled();
  });
});
