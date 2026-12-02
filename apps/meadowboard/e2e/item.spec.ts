import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openItem(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
}

test('keyboard only: rename an item and change its status and priority', async ({ page }) => {
  await openItem(page);
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.focus();
  await title.fill('Pick the hero photo');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pick the hero photo');
  await expect(page.getByRole('status')).toHaveText('Changes saved.');

  const status = page.getByRole('combobox', { name: 'Status' });
  await status.focus();
  await status.selectOption({ label: 'In progress' });
  await expect(page.getByRole('status')).toHaveText('Status set to In progress.');
  await page.getByRole('combobox', { name: 'Priority' }).selectOption({ label: 'Urgent' });
  await expect(page.getByRole('status')).toHaveText('Priority set to Urgent.');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pick the hero photo');
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue(/.+/);
  await expect(page.getByRole('combobox', { name: 'Status' }).locator('option:checked')).toHaveText(
    'In progress',
  );
  await expect(
    page.getByRole('combobox', { name: 'Priority' }).locator('option:checked'),
  ).toHaveText('Urgent');
});

test('an empty title is refused with an error on the field', async ({ page }) => {
  await openItem(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveAccessibleDescription(
    'Enter a title.',
  );
});

test('the board links to items, and the breadcrumb leads back', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/board');
  await page.getByRole('link', { name: 'Register the domain' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Register the domain' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Website' })
    .click();
  await expect(page.getByRole('table')).toBeVisible();
});

test('no horizontal page scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openItem(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const theme of THEMES) {
  test(`the item page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openItem(page);
    await expectNoAxeViolations(page);
  });
}
