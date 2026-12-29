import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, showAllProperties, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
];
const item = (id: string, number: number, title: string) => ({
  id,
  project_id: 'p1',
  number,
  title,
  status_id: 's1',
  version: 1,
});
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
  statuses: [
    {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  ],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [item('i1', 1, 'Attach the signed contract'), item('i2', 2, 'Call the notary')],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

type Args = { item_id: string; worklog_id: string; spent_on: string; note?: string };

/** A fake server with one timer, started `minutes` ago on `itemId`, and the worklogs it leaves. */
async function fakeServer(page: Page, running?: { itemId: string; minutes: number }) {
  let timer = running
    ? {
        item_id: running.itemId,
        started_at: new Date(Date.now() - running.minutes * 60_000).toISOString(),
      }
    : null;
  let worklogs: Record<string, unknown>[] = [];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(200, ME));
    if (path === '/v1/projects')
      return route.fulfill(json(200, { projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(200, SNAPSHOT));
    if (path === '/v1/timer') return route.fulfill(json(200, { timer }));
    const worklogsOf = /^\/v1\/items\/(\w+)\/worklogs$/.exec(path)?.[1];
    if (worklogsOf) {
      const own = worklogs.filter((w) => w.item_id === worklogsOf);
      return route.fulfill(
        json(200, {
          worklogs: own,
          total_minutes: own.reduce((sum, w) => sum + Number(w.minutes), 0),
          next_cursor: null,
        }),
      );
    }
    if (path === '/v1/mutations' && route.request().method() === 'POST') {
      const { name, args } = route.request().postDataJSON() as { name: string; args: Args };
      if (name === 'startTimer')
        timer = { item_id: args.item_id, started_at: new Date().toISOString() };
      if (name === 'stopTimer' && timer) {
        const minutes = Math.round((Date.now() - Date.parse(timer.started_at)) / 60_000);
        worklogs.unshift({
          id: args.worklog_id,
          item_id: args.item_id,
          actor_id: 'me',
          on_behalf_of_actor_id: null,
          spent_by_actor_id: 'me',
          minutes: Math.max(1, minutes),
          spent_on: args.spent_on,
          note: args.note ?? '',
          created_at: new Date().toISOString(),
        });
      }
      if (name === 'stopTimer' || name === 'discardTimer') timer = null;
      if (name === 'deleteWorklog') worklogs = worklogs.filter((w) => w.id !== args.worklog_id);
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

const timeLogged = (page: Page) => page.getByRole('region', { name: /^Time logged/ });
const shellTimer = (page: Page) => page.getByRole('group', { name: 'Running timer' });

test('keyboard only: start the timer, note what it was for, stop it and undo', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  const worklog = timeLogged(page);
  await worklog.getByRole('button', { name: 'Start timer' }).focus();
  await page.keyboard.press('Enter');
  const stop = worklog.getByRole('button', { name: 'Stop and log time' });
  await expect(stop).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Timer started');
  await expect(shellTimer(page).getByRole('link')).toHaveAccessibleName(
    'WEB-1: Attach the signed contract. Running for 0 min',
  );

  await page.keyboard.press('Shift+Tab');
  await expect(worklog.getByRole('textbox', { name: 'Note' })).toBeFocused();
  await page.keyboard.type('Read it twice');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Logged 1 min on WEB-1');
  await expect(worklog.getByRole('listitem')).toContainText('Read it twice');
  await expect(worklog.getByRole('button', { name: 'Start timer' })).toBeFocused();
  await expect(shellTimer(page)).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(worklog.getByRole('listitem')).toHaveCount(0);
});

test('keyboard only: stop the timer from another page', async ({ page }) => {
  await fakeServer(page, { itemId: 'i2', minutes: 25 });
  await page.goto('/projects');
  await shellTimer(page).getByRole('button', { name: 'Stop and log time' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Logged 25 min on WEB-2');
  await expect(shellTimer(page)).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
});

test('keyboard only: discarding asks first', async ({ page }) => {
  await fakeServer(page, { itemId: 'i1', minutes: 25 });
  await page.goto('/projects/WEB/items/i1');
  await showAllProperties(page);
  const worklog = timeLogged(page);
  const discard = worklog.getByRole('button', { name: 'Discard' });
  await discard.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Discard the timer?' });
  await expect(dialog.getByRole('button', { name: 'Keep it running' }).last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(discard).toBeFocused();
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Discard the timer' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Timer discarded');
  await expect(worklog.getByRole('button', { name: 'Start timer' })).toBeFocused();
  await expect(worklog.getByRole('listitem')).toHaveCount(0);
});

for (const theme of THEMES) {
  test(`the timer has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page, { itemId: 'i1', minutes: 85 });
    await page.goto('/projects/WEB/items/i1');
    await showAllProperties(page);
    await expect(timeLogged(page).getByText('Timer running')).toBeVisible();
    await expect(shellTimer(page)).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto('/projects/WEB/items/i2');
    await showAllProperties(page);
    await expect(timeLogged(page).getByText(/Your timer is running on WEB-1/)).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
