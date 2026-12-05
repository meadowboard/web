import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const PROJECTS = [
  {
    id: 'p1',
    key: 'WEB',
    name: 'Website',
    visibility: 'workspace',
    archived_at: null,
    team_id: 't1',
  },
];
const TEAMS = [{ id: 't1', key: 'DES', name: 'Design', color_token: 'green', version: 1 }];
const SNAPSHOT = {
  seq: 1,
  projects: PROJECTS,
  statuses: [],
  labels: [],
  cycles: [
    {
      id: 'c1',
      project_id: 'p1',
      name: 'Cycle 7',
      starts_on: '2026-11-23',
      ends_on: '2026-12-06',
      version: 1,
    },
  ],
  releases: [],
  teams: TEAMS,
  views: [],
  favorites: [],
  preferences: {},
  items: [],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

/** Fourteen days of made-up history: scope grows, then work gets done. */
function series(chart: string, interval: string) {
  const points = Array.from({ length: 14 }, (_, day) => ({
    date: new Date(Date.UTC(2026, 10, 23 + day)).toISOString().slice(0, 10),
    values:
      chart === 'cumulative_flow'
        ? {
            backlog: 6 - Math.floor(day / 3),
            todo: 3,
            in_progress: 2 + (day % 2),
            done: day,
            cancelled: 1,
          }
        : chart === 'burn_up'
          ? { scope: 8 + Math.min(day, 6), completed: Math.max(0, day - 3) }
          : {
              completed: day % 3 === 0 ? 0 : 2,
              p50_hours: day % 3 === 0 ? null : 18 + day,
              p85_hours: day % 3 === 0 ? null : 30 + 2 * day,
            },
  }));
  return { chart, interval, measure: 'count', time_zone: 'UTC', items: 14, points };
}

async function fakeServer(page: Page) {
  const queries: { chart: string; filter: unknown }[] = [];
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(ME));
    if (path === '/v1/projects')
      return route.fulfill(json({ projects: PROJECTS, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(SNAPSHOT));
    if (path === '/v1/insights/series') {
      const query = route.request().postDataJSON() as {
        chart: string;
        interval: string;
        filter: unknown;
      };
      queries.push(query);
      return route.fulfill(json(series(query.chart, query.interval)));
    }
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{}' });
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return queries;
}

const chart = (page: Page, name: string) => page.getByRole('img', { name: new RegExp(`^${name}`) });

test('keyboard only: open insights, switch to cycle time and chart a cycle', async ({ page }) => {
  const queries = await fakeServer(page);
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'More project actions' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Insights' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/insights$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  await expect(chart(page, 'Burn-up')).toHaveAccessibleName('Burn-up 10 of 14 items done.');

  await page.getByRole('radio', { name: 'Burn-up' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Cumulative flow' })).toBeChecked();
  await expect(chart(page, 'Cumulative flow')).toHaveAccessibleName(
    'Cumulative flow Now 3 in progress, 3 to do, 2 in the backlog and 13 done.',
  );
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Cycle time' })).toBeChecked();
  await expect(chart(page, 'Cycle time')).toBeVisible();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Items' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Items' }).selectOption({ label: 'Cycle 7' });
  await expect(page.getByText('Charted over the cycle')).toBeVisible();
  await expect
    .poll(() => queries.at(-1))
    .toMatchObject({
      chart: 'cycle_time',
      filter: { all: [{ field: 'project' }, { field: 'cycle', value: ['c1'] }] },
    });

  await page.getByText('Show as a table').focus();
  await page.keyboard.press('Enter');
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText([
    'Day',
    'Median',
    '85th percentile',
    'Finished items',
  ]);
  await expect(table.getByRole('row')).toHaveCount(15);
});

test('burn-up can sum estimates instead of counting items', async ({ page }) => {
  const queries = await fakeServer(page);
  await page.goto('/projects/WEB/insights');
  await expect(chart(page, 'Burn-up')).toBeVisible();
  await page.getByRole('combobox', { name: 'Count' }).selectOption({ label: 'Estimates' });
  await expect.poll(() => queries.at(-1)).toMatchObject({ chart: 'burn_up', measure: 'estimate' });
});

test('hovering the chart shows the values of the nearest day', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/insights');
  const img = chart(page, 'Burn-up');
  // On a phone the chart starts below the fold.
  await img.scrollIntoViewIfNeeded();
  const box = (await img.boundingBox())!;
  await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
  const tooltip = page.locator('.tooltip');
  await expect(tooltip).toContainText('Completed: 10');
  await expect(tooltip).toContainText('Scope: 14');
});

test("keyboard only: open a team's insights from its page", async ({ page }) => {
  const queries = await fakeServer(page);
  await page.goto('/teams/DES');
  await page.getByRole('button', { name: 'More actions for Design' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Insights' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/teams\/DES\/insights$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  await expect(chart(page, 'Burn-up')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Items' })).toHaveCount(0);
  expect(queries.at(-1)).toMatchObject({
    chart: 'burn_up',
    filter: { all: [{ field: 'team', op: 'in', value: ['t1'] }] },
  });
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`insights have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await page.goto('/projects/WEB/insights');
    await expect(chart(page, 'Burn-up')).toBeVisible();
    await page.getByText('Show as a table').click();
    await expectNoAxeViolations(page);
    await page.getByRole('radio', { name: 'Cumulative flow' }).check();
    await expect(chart(page, 'Cumulative flow')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('insights are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/insights?locale=en-XA');
  const main = page.getByRole('main');
  await expect(main.getByRole('img')).toBeVisible();
  await main.locator('details summary').click();
  // The project's name in the top bar isn't translated, so leave the top bar out.
  const untranslated = await main.evaluate((main) => {
    const root = main.querySelector('.controls')!.parentElement!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], .top-bar, script, style'))
        continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});

test('names each series at the end of its line where there is room', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects/WEB/insights');
  const labels = chart(page, 'Burn-up').locator('text.end-label');
  if ((page.viewportSize()?.width ?? 0) >= 800) {
    await expect(labels).toHaveText(['Scope', 'Completed']);
    await page.getByRole('radio', { name: 'Cumulative flow' }).check();
    await expect(chart(page, 'Cumulative flow').locator('text.end-label')).toHaveText([
      'Backlog',
      'To do',
      'In progress',
      'Done',
    ]);
    await page.screenshot({
      path: test.info().outputPath('insights.png'),
    });
  } else {
    // A phone keeps the legend only.
    await expect(chart(page, 'Burn-up')).toBeVisible();
    await expect(labels).toHaveCount(0);
  }
});
