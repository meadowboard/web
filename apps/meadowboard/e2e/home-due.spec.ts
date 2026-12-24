import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const status = (id: string, category: string, position: number) => ({
  id,
  project_id: 'p1',
  name_key: `status.${category}`,
  name: null,
  category,
  position,
});
const item = (id: string, number: number, title: string, extra: Record<string, unknown>) => ({
  id,
  project_id: 'p1',
  number,
  title,
  status_id: 's2',
  rank: `a${number}`,
  priority: 0,
  label_ids: [],
  assignee_actor_id: 'me',
  version: 1,
  ...extra,
});
const SNAPSHOT = {
  seq: 1,
  projects: [{ id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null }],
  statuses: [status('s2', 'todo', 0), status('s4', 'done', 1)],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [
    item('i1', 1, 'Send the invoices', {
      due_on: '2026-12-08',
      recurrence: { frequency: 'monthly', interval: 1, anchor_on: '2026-12-08' },
    }),
    item('i2', 2, 'Review the copy', { due_on: '2026-12-14' }),
    item('i3', 3, 'Plan the spring launch', { due_on: '2027-02-01' }),
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

async function fakeServer(page: Page) {
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(ME));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(SNAPSHOT));
    return route.fulfill({
      status: 404,
      contentType: 'application/problem+json',
      body: JSON.stringify({ reason_key: 'problem.not_found' }),
    });
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: For you lists what is due this week, overdue first', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await fakeServer(page);
  await page.goto('/');
  const due = page.getByRole('region', { name: 'Due soon' });
  await expect(due.getByRole('link')).toHaveText(['Send the invoices', 'Review the copy']);
  await expect(due.getByRole('listitem').first()).toContainText(
    'Overdue, due Dec 8, 2026, repeats',
  );
  await due.getByRole('link', { name: 'Review the copy' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Review the copy' })).toBeVisible();
});

test('keyboard only: download my due dates for a calendar app', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await fakeServer(page);
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Download due dates for a calendar app' });
  await button.focus();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const file = await download;
  expect(file.suggestedFilename()).toBe('my-due-dates.ics');
  const text = Buffer.concat(await (await file.createReadStream()).toArray()).toString('utf8');
  // Every month, not only this week.
  expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  expect(text).toContain('SUMMARY:WEB-3 Plan the spring launch\r\n');
  await expect(page.getByRole('status')).toHaveText('Downloaded 3 due dates as a calendar file.');
});

for (const theme of THEMES) {
  test(`For you with items due has no axe violations (${theme.name})`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Due soon' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
