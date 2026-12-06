import { expect, test, type Page } from '@playwright/test';
import {
  chooseMenuItem,
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openTable(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Table' })
    .click();
  await expect(page).toHaveURL(/\/projects\/WEB\/table$/);
  await expect(page.getByRole('table')).toBeVisible();
}

const titles = (page: Page) => page.getByRole('table').getByRole('rowheader');

test('keyboard only: sort the table by a column, then back to the manual order', async ({
  page,
}) => {
  await openTable(page);
  const manual = await titles(page).allTextContents();
  expect(manual.length).toBeGreaterThan(2);

  const sortByTitle = page.getByRole('columnheader', { name: 'Title' }).getByRole('button');
  await sortByTitle.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Sorted by Title, ascending.');
  await expect(page.getByRole('columnheader', { name: 'Title' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  const ascending = manual.toSorted((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  await expect(titles(page)).toHaveText(ascending);
  await expect(page).toHaveURL(/sort=title/);

  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Sorted by Title, descending.');
  await expect(titles(page)).toHaveText(ascending.toReversed());

  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Back to the manual order.');
  await expect(titles(page)).toHaveText(manual);
  await expect(page.getByRole('columnheader', { name: 'Title' })).not.toHaveAttribute('aria-sort');
});

test('keyboard only: the wide table scrolls in its own focusable region', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openTable(page);
  const region = page.getByRole('region', { name: /^Items of Website/ });
  await region.focus();
  await expect(region).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('a row title opens the item', async ({ page }) => {
  await openTable(page);
  const first = titles(page).first();
  const title = (await first.textContent())?.trim() ?? '';
  await first.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the table has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openTable(page);
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: hide table columns, and save them as a view', async ({ page }) => {
  await openTable(page);
  const headers = page.getByRole('table').getByRole('columnheader');
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(1);
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Labels');
  await expect(page).toHaveURL(/hide=labels/);
  await expect(page.getByRole('status')).toHaveText('Hiding the Labels column.');
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(0);
  await expect(headers.first()).toHaveText('ID');
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Lean table');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB/table');
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(1);
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Lean table' })
    .click();
  await expect(page).toHaveURL(/hide=labels/);
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(0);
});
