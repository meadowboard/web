import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
} from './fixtures.ts';

/** The calendar day `offset` days from today, in the browser's time zone. */
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const cycle = (id: string, name: string, start: number, end: number): SeedRecord => ({
  kind: 'cycle',
  record: { id, project_id: 'p1', name, starts_on: day(start), ends_on: day(end), version: 1 },
});
const WORKSPACE: SeedRecord[] = [
  ...SAMPLE_WORKSPACE,
  cycle('c1', 'Sprint 1', -16, -3),
  cycle('c2', 'Sprint 2', -2, 11),
  cycle('c3', 'Sprint 3', 12, 25),
];

test('keyboard only: open the Cycles page from the project menu and star a cycle', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'More project actions' }).focus();
  await page.keyboard.press('Enter');
  const entry = page.getByRole('menuitem', { name: 'Cycles' });
  while (!(await entry.evaluate((el) => el === document.activeElement)))
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/cycles$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Cycles' })).toBeVisible();
  for (const [group, name] of [
    ['Current', 'Sprint 2'],
    ['Upcoming', 'Sprint 3'],
    ['Past', 'Sprint 1'],
  ]) {
    await expect(
      page.getByRole('region', { name: group }).getByRole('link', { name, exact: true }),
    ).toBeVisible();
  }
  const star = page.getByRole('button', { name: 'Favourite Sprint 2' });
  await star.focus();
  await page.keyboard.press('Enter');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status')).toHaveText('Added Sprint 2 to favourites.');
});

test("keyboard only: a cycle's Burn-up link opens Insights on that cycle", async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB/cycles');
  const link = page.getByRole('link', { name: 'Burn-up chart for Sprint 2' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/insights\?cycle=c2$/);
  // Charts come from the server, which this test has none of; the unit tests cover the chart.
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
});

test('keyboard only: the Velocity link opens Insights on the velocity chart', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB/cycles');
  await page.getByRole('link', { name: 'Velocity', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/insights\?chart=velocity$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
});

test('keyboard only: a cycle opens the list with what the cycle is above it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB/cycles');
  const link = page
    .getByRole('region', { name: 'Current' })
    .getByRole('link', { name: 'Sprint 2', exact: true });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\?cycle=c2$/);
  const summary = page.getByRole('region', { name: 'Sprint 2' });
  await expect(summary.getByRole('heading', { level: 2, name: 'Sprint 2' })).toBeVisible();
  await expect(summary.getByRole('link', { name: 'Burn-up chart for Sprint 2' })).toBeVisible();
  // A running cycle is compared with what the ended one finished.
  await expect(
    summary.getByText(/planned\. Recent cycles finished .* on average\.$/u),
  ).toBeVisible();
  await expect(summary.getByRole('link', { name: 'Velocity', exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await summary.getByRole('link', { name: 'All cycles' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/cycles$/);
});

test("keyboard only: move a past cycle's open items on to the next cycle", async ({ page }) => {
  const planned = (id: string, title: string, status_id: string): SeedRecord => ({
    kind: 'item',
    record: {
      id,
      project_id: 'p1',
      number: null,
      title,
      status_id,
      cycle_id: 'c1',
      rank: id,
      priority: 0,
      label_ids: [],
      version: 1,
    },
  });
  await openApp(page);
  await seedLocalData(page, [
    ...WORKSPACE,
    planned('i10', 'Left over', 's2'),
    planned('i11', 'Also left over', 's3'),
    planned('i12', 'Finished', 's4'),
  ]);
  await page.goto('/projects/WEB/cycles');
  await page.getByRole('button', { name: 'Actions for Sprint 1' }).focus();
  await page.keyboard.press('Enter');
  const action = page.getByRole('menuitem', { name: 'Move 2 open items to Sprint 2' });
  while (!(await action.evaluate((el) => el === document.activeElement)))
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Moved 2 open items to Sprint 2.')).toBeVisible();
  const past = page.getByRole('region', { name: 'Past' });
  await expect(past.getByText('Nothing open, 1 done')).toBeVisible();
  await expectNoAxeViolations(page);
});

test("keyboard only: an ended cycle's summary moves its open items on", async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...WORKSPACE,
    {
      kind: 'item',
      record: {
        id: 'i10',
        project_id: 'p1',
        number: null,
        title: 'Left over',
        status_id: 's2',
        cycle_id: 'c1',
        rank: 'i10',
        priority: 0,
        label_ids: [],
        version: 1,
      },
    },
  ]);
  await page.goto('/projects/WEB?cycle=c1');
  const move = page.getByRole('button', { name: 'Move 1 open item to Sprint 2' });
  await move.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Moved 1 open item to Sprint 2.')).toBeVisible();
  await expect(move).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Sprint 1' })).toBeFocused();
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`the Cycles page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, WORKSPACE);
    await page.goto('/projects/WEB/cycles');
    await expect(page.getByRole('heading', { level: 1, name: 'Cycles' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
