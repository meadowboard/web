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

test('keyboard only: download the items with a due day for a calendar app', async ({ page }) => {
  await openCalendar(page);
  await page.getByRole('button', { name: 'Next month' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Download for a calendar app' })).toBeFocused();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const file = await download;
  expect(file.suggestedFilename()).toBe('WEB.ics');
  const text = Buffer.concat(await (await file.createReadStream()).toArray()).toString('utf8');
  expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  expect(text).toContain('DTSTART;VALUE=DATE:20270120\r\nDTEND;VALUE=DATE:20270121\r\n');
  await expect(page.getByRole('status')).toHaveText('Downloaded 3 items as a calendar file.');
});

test('keyboard only: move an item to another day with its button', async ({ page }) => {
  await openCalendar(page);
  const month = page.getByRole('table', { name: 'December 2026' });
  await month
    .getByRole('button', { name: 'Change due date of Write the landing page copy' })
    .focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Due date')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // D on the item's link opens the same dialog.
  await month.getByRole('link', { name: 'Write the landing page copy' }).focus();
  await page.keyboard.press('d');
  await expect(dialog.getByLabel('Due date')).toBeFocused();
  await dialog.getByLabel('Due date').fill('2026-12-18');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(
    month.getByRole('cell', { name: /Friday, December 18/ }).getByRole('link'),
  ).toHaveText(['Write the landing page copy']);
  await expect(
    month.getByRole('cell', { name: /Tuesday, December 15/ }).getByRole('link'),
  ).toHaveText(['Pick the hero illustration']);
});

test('drag an item to another day', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name === 'phone',
    'The phone layout is a list; the button covers it there.',
  );
  await openCalendar(page);
  const month = page.getByRole('table', { name: 'December 2026' });
  const link = month.getByRole('link', { name: 'Write the landing page copy' });
  const target = month.getByRole('cell', { name: /Thursday, December 17/ });
  const from = (await link.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + from.height / 2, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(target.getByRole('link')).toHaveText(['Write the landing page copy']);
  await expect(page.getByText('Write the landing page copy is now due')).toBeVisible();
  // The drop doesn't open the item.
  await expect(page).toHaveURL(/\/projects\/WEB\/calendar$/);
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
