import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'member',
};
const SNAPSHOT = {
  seq: 1,
  projects: [],
  statuses: [],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};
const PUSH = {
  mentioned: true,
  assigned: true,
  review_requested: true,
  proposal_decided: true,
  commented: false,
  status_changed: false,
};
const DEVICES = [
  {
    id: '01938a00-0000-7000-8000-0000000000d1',
    channel: 'web_push',
    device_label: 'Firefox on Android',
    created_at: '2026-11-01T08:00:00Z',
    last_used_at: null,
  },
  {
    id: '01938a00-0000-7000-8000-0000000000d2',
    channel: 'web_push',
    device_label: 'Safari on Mac',
    created_at: '2026-11-20T08:00:00Z',
    last_used_at: null,
  },
];

type Request = { method: string; path: string; body: unknown };

/** A fake signed-in server with two push devices. */
async function fakeServer(page: Page) {
  const requests: Request[] = [];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'DELETE') {
      requests.push({ method, path: url.pathname, body: undefined });
      return route.fulfill({ status: 204 });
    }
    switch (`${method} ${url.pathname}`) {
      case 'GET /v1/me':
        return route.fulfill(json(200, ME));
      case 'GET /v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case 'GET /v1/notifications/preferences':
        return route.fulfill(json(200, { push: PUSH, email: { ...PUSH, due_soon: false } }));
      case 'GET /v1/push-subscriptions':
        return route.fulfill(json(200, { subscriptions: DEVICES }));
      case 'POST /v1/mutations':
        requests.push({ method, path: url.pathname, body: route.request().postDataJSON() });
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return requests;
}

const section = (page: Page) => page.getByRole('region', { name: 'Notifications' });

async function openPreferences(page: Page) {
  await page.goto('/preferences');
  await expect(section(page).getByText('Safari on Mac')).toBeVisible();
}

test('keyboard only: choose what to be pushed and emailed about, and remove a device', async ({
  page,
}) => {
  const requests = await fakeServer(page);
  await openPreferences(page);
  const reasons = section(page).getByRole('group', { name: 'Push me when' });
  const commented = reasons.getByRole('checkbox', { name: 'Someone comments on an item I watch' });
  await expect(commented).not.toBeChecked();
  await commented.focus();
  await page.keyboard.press('Space');
  await expect(commented).toBeChecked();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]!.body).toMatchObject({
    name: 'setNotificationPreferences',
    args: { push: { commented: true } },
  });

  const email = section(page).getByRole('group', { name: 'Email me when' });
  const mentioned = email.getByRole('checkbox', { name: 'Someone mentions me' });
  await expect(mentioned).toBeChecked();
  await mentioned.focus();
  await page.keyboard.press('Space');
  await expect(mentioned).not.toBeChecked();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]!.body).toMatchObject({
    name: 'setNotificationPreferences',
    args: { email: { mentioned: false } },
  });

  const devices = section(page).getByRole('list', { name: 'Devices that get push notifications' });
  await expect(devices.getByRole('listitem')).toHaveCount(2);
  await section(page).getByRole('button', { name: 'Remove Firefox on Android' }).focus();
  await page.keyboard.press('Enter');
  await expect(devices.getByRole('listitem')).toHaveCount(1);
  await expect(
    section(page).getByRole('heading', { name: 'Devices that get push notifications' }),
  ).toBeFocused();
  expect(requests.at(-1)).toMatchObject({
    method: 'DELETE',
    path: '/v1/push-subscriptions/01938a00-0000-7000-8000-0000000000d1',
  });
});

for (const theme of THEMES) {
  test(`notification settings have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openPreferences(page);
    await expectNoAxeViolations(page);
  });
}

test('notification settings are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/preferences?locale=en-XA');
  // Headings are accented here, so find the section by a device name, which isn't translated.
  const name = page.getByText('Safari on Mac');
  await expect(name).toBeVisible();
  const untranslated = await name.evaluate((element) => {
    const root = element.closest('section')!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], script, style')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
