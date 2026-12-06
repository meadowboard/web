import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('keyboard only: open with the shortcut, find an item by ID and go to it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await expect(dialog).toBeVisible();
  const field = dialog.getByRole('combobox', { name: 'Project, item or page' });
  await expect(field).toBeFocused();
  await expect(dialog.getByRole('option')).toHaveText([
    'For you Page',
    'Inbox Page',
    'Projects Page',
    'Teams Page',
    'People and agents Page',
    'Search Page',
    'API gateway Project API',
    'Website Project WEB',
  ]);

  await page.keyboard.type('web-3');
  await expect(dialog.getByRole('option').first()).toHaveText(
    /^WEB-3 Set up the contact form Website · /,
  );
  await expect(dialog.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up the contact form' }),
  ).toBeFocused();
});

test('keyboard only: pick a project; Escape clears, then closes', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/search');
  const opener = page.getByRole('button', { name: 'Go to…' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await page.keyboard.type('zzz');
  await expect(dialog.getByRole('option')).toHaveText(['Search all items for “zzz”']);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.type('gate');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('option', { name: /^API gateway/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/API$/);
});

test('search all items from the palette', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.getByRole('button', { name: 'Go to…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await dialog.getByRole('combobox').fill('the');
  await expect(dialog.getByRole('status').filter({ hasText: 'results' })).toHaveText('7 results');
  await dialog.getByRole('option', { name: 'Search all items for “the”' }).click();
  await expect(page).toHaveURL(/\/search\?q=the$/);
});

for (const theme of THEMES) {
  test(`the palette has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('the');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
