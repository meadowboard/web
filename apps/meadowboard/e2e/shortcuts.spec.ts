import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  sidebar,
  THEMES,
} from './fixtures.ts';

test('keyboard only: ? lists the shortcuts, and Escape closes the list', async ({ page }) => {
  await openApp(page);
  await page.getByRole('heading', { level: 1, name: 'Projects' }).focus();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
    'Anywhere',
    'Lists',
    'Search',
    'Boards',
    'Tables',
    'Item page',
    'Proposals to review',
    'Inbox',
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

test('keyboard only: V shows the layouts, then the letter shows the project that way', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('heading', { level: 1, name: 'Website' }).focus();
  await page.keyboard.press('v');
  const hint = page.getByRole('status').filter({ hasText: 'Show as…' });
  await expect(hint).toBeVisible();
  await expect(hint.getByRole('listitem')).toHaveText([
    'L List',
    'B Board',
    'T Table',
    'I Timeline',
    'C Calendar',
  ]);
  await page.keyboard.press('b');
  await expect(hint).toBeHidden();
  await expect(page).toHaveURL(/\/projects\/WEB\/board$/);
  await page.keyboard.press('v');
  await page.keyboard.press('l');
  await expect(page).toHaveURL(/\/projects\/WEB$/);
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
