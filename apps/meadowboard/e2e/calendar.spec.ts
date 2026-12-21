import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
} from './fixtures.ts';

const DATES: Record<string, Record<string, unknown>> = {
  // Write the landing page copy, and Pick the hero illustration, which repeats.
  i1: { due_on: '2026-12-15' },
  i2: {
    due_on: '2026-12-15',
    recurrence: { frequency: 'weekly', interval: 1, anchor_on: '2026-12-15' },
  },
  // Register the domain: next month.
  i4: { due_on: '2027-01-20' },
};

const WORKSPACE: SeedRecord[] = SAMPLE_WORKSPACE.map((seed) =>
  seed.kind === 'item' && DATES[seed.record.id as string]
    ? { ...seed, record: { ...seed.record, ...DATES[seed.record.id as string] } }
    : seed,
);

async function openCalendar(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('heading', { level: 1, name: 'Website' }).focus();
  // V then C switches the project to its calendar.
  await page.keyboard.press('v');
  await page.keyboard.press('c');
  await expect(page).toHaveURL(/\/projects\/WEB\/calendar$/);
  await expect(page.getByRole('heading', { level: 2, name: 'December 2026' })).toBeVisible();
}

test('keyboard only: see items on their due day, change month and open an item', async ({
  page,
}) => {
  await openCalendar(page);
  await expect(
    page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Calendar' }),
  ).toHaveAttribute('aria-current', 'page');
  const month = page.getByRole('table', { name: 'December 2026' });
  const day = month.getByRole('cell', { name: /Tuesday, December 15/ });
  await expect(day.getByRole('link')).toHaveText([
    'Write the landing page copy',
    'Pick the hero illustration',
  ]);
  await expect(day).toContainText('repeats');

  await page.getByRole('button', { name: 'Next month' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Showing January 2027.');
  const january = page.getByRole('table', { name: 'January 2027' });
  await january.getByRole('link', { name: 'Register the domain' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Register the domain' })).toBeVisible();
});

test('on a phone the month is a list of the days that have items', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openCalendar(page);
  const month = page.getByRole('table', { name: 'December 2026' });
  await expect(month.getByText('Tuesday, December 15')).toBeVisible();
  // Days without items are left out, except today.
  await expect(month.getByText('Wednesday, December 16')).toBeHidden();
  await expect(month.getByText('Thursday, December 10')).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
});

for (const theme of THEMES) {
  test(`the calendar has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openCalendar(page);
    await expectNoAxeViolations(page);
  });
}
