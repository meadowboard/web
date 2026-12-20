// Web Push for Meadowboard (specs/notifications.md, Push delivery). The generated service
// worker imports this file. The server sends ready-to-show, localised text; for confidential
// items it sends only a generic title, so nothing private reaches a lock screen.

/**
 * Where opening a notification leads: its item or change set when the payload names one, else
 * the inbox.
 */
function targetUrl(data) {
  const changeSet = data && data.change_set && data.change_set.id;
  if (typeof changeSet === 'string' && changeSet) {
    return `/changes/${encodeURIComponent(changeSet)}`;
  }
  const ref = data && data.item && data.item.ref;
  const id = data && data.item && data.item.id;
  const key = typeof ref === 'string' ? ref.slice(0, ref.lastIndexOf('-')) : '';
  if (key && typeof id === 'string') {
    return `/projects/${encodeURIComponent(key)}/items/${encodeURIComponent(id)}`;
  }
  return '/inbox';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Meadowboard';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : undefined,
      icon: '/icons/icon-192.png',
      // One notification per item, change set or project, like the server's Topic header, so
      // a burst shows once.
      tag:
        (data.item && data.item.id) ||
        (data.change_set && data.change_set.id) ||
        (data.project && data.project.id) ||
        data.notification_id ||
        undefined,
      data: { url: targetUrl(data) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(
    (event.notification.data && event.notification.data.url) || '/inbox',
    self.location.origin,
  ).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
