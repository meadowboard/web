import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, openApp, sidebar, THEMES } from './fixtures.ts';

test('keyboard only: ? lists the shortcuts, and Escape closes the list', async ({ page }) => {
  await openApp(page);
  await page.getByRole('heading', { level: 1, name: 'Projects' }).focus();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
    'Anywhere',
    'Lists',
    'Item page',
    'Change sets',
  ]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('keyboard only: G shows where it can go, then the letter goes there', async ({ page }) => {
  await openApp(page);
  await page.getByRole('heading', { level: 1, name: 'Projects' }).focus();
  await page.keyboard.press('g');
  const hint = page.getByRole('status').filter({ hasText: 'Go to…' });
  await expect(hint).toBeVisible();
  await expect(hint.getByRole('listitem')).toHaveCount(6);
  await page.keyboard.press('i');
  await expect(hint).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeFocused();
});

test('Preferences opens the same list', async ({ page }) => {
  await openApp(page);
  await (await sidebar(page)).getByRole('link', { name: 'Preferences' }).click();
  await page.getByRole('button', { name: 'Show keyboard shortcuts' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the shortcuts list has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await page.getByRole('heading', { level: 1, name: 'Projects' }).focus();
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: single-key shortcuts can be turned off on this device', async ({ page }) => {
  await openApp(page);
  await (await sidebar(page)).getByRole('link', { name: 'Preferences' }).click();
  const toggle = page.getByRole('switch', { name: 'Single-key shortcuts' });
  await expect(toggle).toBeChecked();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();

  // It stays off after a reload, and ? no longer opens the list.
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Single-key shortcuts' })).not.toBeChecked();
  await page.getByRole('heading', { level: 1, name: 'Preferences' }).focus();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  // The button still opens it.
  await page.getByRole('button', { name: 'Show keyboard shortcuts' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
});
