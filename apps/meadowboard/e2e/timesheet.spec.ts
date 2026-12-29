import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, LOCALES, sidebar, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  { id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null },
  { id: 'p2', key: 'API', name: 'API gateway', visibility: 'workspace', archived_at: null },
];
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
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
  actors: [
    ME.actor,
    { id: 'a2', kind: 'human', display_name: 'Petr' },
    { id: 'bot', kind: 'agent', display_name: 'Claude' },
  ],
};

/** Who logged how much where: actor, project, day in December 2026, minutes, title, note. */
const LOGGED: [string, string, string, number, string, string][] = [
  ['me', 'p1', '2026-12-18', 95, 'Attach the signed contract', 'Read it twice'],
  ['me', 'p2', '2026-12-17', 240, 'Rate limits for exports', ''],
  ['a2', 'p1', '2026-12-16', 480, 'New landing page', 'First draft'],
  ['bot', 'p2', '2026-12-16', 25, 'Rate limits for exports', ''],
  ['me', 'p1', '2026-12-15', 60, 'New landing page', ''],
  ['me', 'p1', '2026-12-03', 30, 'Call the notary', ''],
];

async function fakeServer(page: Page) {
  await page.route('**/v1/**', (route) => {
    const url = new URL(route.request().url());
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: status >= 400 ? 'application/problem+json' : 'application/json',
        body: JSON.stringify(body),
      });
    if (url.pathname === '/v1/me') return json(200, ME);
    if (url.pathname === '/v1/timer') return json(200, { timer: null });
    if (url.pathname === '/v1/projects')
      return json(200, { projects: PROJECTS, next_cursor: null });
    if (url.pathname === '/v1/sync/snapshot') return json(200, SNAPSHOT);
    const query = url.searchParams;
    const from = query.get('from') ?? '';
    const to = query.get('to') ?? '';
    const found = LOGGED.filter(
      ([who, project, day]) =>
        day >= from &&
        day <= to &&
        (query.get('spent_by') ?? who) === who &&
        (query.get('project_id') ?? project) === project,
    );
    if (url.pathname === '/v1/timesheet') {
      const rows = new Map<string, Record<string, unknown>>();
      for (const [who, project] of found) {
        const own = found.filter(([w, p]) => w === who && p === project);
        rows.set(`${who} ${project}`, {
          spent_by_actor_id: who,
          project_id: project,
          total_minutes: own.reduce((sum, [, , , minutes]) => sum + minutes, 0),
          days: own.map(([, , date, minutes]) => ({ date, minutes })),
        });
      }
      return json(200, {
        from,
        to,
        total_minutes: found.reduce((sum, [, , , minutes]) => sum + minutes, 0),
        rows: [...rows.values()],
      });
    }
    if (url.pathname === '/v1/timesheet/entries')
      return json(200, {
        entries: found.map(([who, project, day, minutes, title, note], index) => ({
          worklog: {
            id: `${day}-${who}`,
            item_id: `i${index}`,
            actor_id: who,
            on_behalf_of_actor_id: null,
            spent_by_actor_id: who,
            minutes,
            spent_on: day,
            note,
            created_at: `${day}T10:00:00Z`,
          },
          project_id: project,
          item_ref: `${project === 'p1' ? 'WEB' : 'API'}-${index + 1}`,
          item_title: title,
        })),
        next_cursor: null,
      });
    return json(404, { reason_key: 'problem.not_found' });
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
}

test('keyboard only: open it from the navigation, change what it shows, download it', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
  await fakeServer(page);
  await page.goto('/projects');
  await (await sidebar(page)).getByRole('link', { name: 'Timesheet' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Timesheet' })).toBeFocused();
  const table = page.getByRole('table');
  await expect(table.getByRole('row', { name: /^Total/ })).toContainText('6:35');

  await page.getByRole('combobox', { name: 'Person' }).focus();
  await page.keyboard.type('Everyone');
  await expect(table.getByRole('rowheader', { name: 'Petr' })).toBeVisible();
  await expect(page).toHaveURL(/person=everyone/);

  await page.getByRole('combobox', { name: 'Period' }).focus();
  await page.keyboard.type('Month');
  await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Call the notary' })).toBeVisible();

  await page.getByRole('button', { name: 'Download as CSV' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Totals per day' })).toBeFocused();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  expect((await download).suggestedFilename()).toBe('timesheet-2026-12-01-2026-12-31.csv');

  await page.getByRole('button', { name: 'Previous month' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No time logged in this period.')).toBeVisible();
  await page.getByRole('button', { name: 'This month' }).focus();
  await page.keyboard.press('Enter');
  await expect(table).toBeVisible();
});

test('the page never scrolls sideways', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/timesheet?day=2026-12-18&person=everyone');
  await expect(page.getByRole('table')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const width of [320, 360, 390, 430]) {
  for (const period of ['week', 'month']) {
    test(`every column of a ${period} is in view on a ${width}px phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
      await fakeServer(page);
      await page.goto(`/timesheet?day=2026-12-18&person=everyone&period=${period}`);
      const headings = page.getByRole('table').getByRole('columnheader');
      // The names' heading, the week's days or the month's weeks, and the total.
      await expect(headings).toHaveCount(period === 'week' ? 9 : 7);
      const boxes = await headings.evaluateAll((cells) =>
        cells.slice(1).map((cell) => {
          const { left, right } = cell.getBoundingClientRect();
          return { left, right };
        }),
      );
      boxes.forEach((box, index) => {
        expect(box.left).toBeGreaterThanOrEqual(boxes[index - 1]?.right ?? 0);
        expect(box.right).toBeLessThanOrEqual(width);
      });
      await expect(page.getByRole('table').getByRole('rowheader', { name: 'Petr' })).toBeVisible();
    });
  }
}

for (const theme of THEMES) {
  for (const locale of LOCALES) {
    test(`the timesheet has no axe violations (${theme.name}, ${locale})`, async ({ page }) => {
      await page.emulateMedia(theme.media);
      await fakeServer(page);
      await page.goto(`/timesheet?day=2026-12-18&person=everyone&locale=${locale}`);
      await expect(page.getByRole('table')).toBeVisible();
      await expectNoAxeViolations(page);
    });
  }
}
