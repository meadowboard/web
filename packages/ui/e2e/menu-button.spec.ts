import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

test('keyboard only: open, move, typeahead and activate', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Actions' });
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Archive' })).toBeFocused();
  await expect(menu.getByRole('menuitem', { name: 'Archive' })).toBeDisabled();
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('last-action')).toHaveText('delete');
});

test('Space opens and activates exactly once', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Actions' }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('last-action')).toHaveText('rename');
  await expect(page.getByRole('menu')).toBeHidden();
});

test('Escape closes and returns focus; Tab closes and moves on', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).not.toBeFocused();
});

test('pointer: click opens, an item selects, clicking outside closes', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(page.getByTestId('last-action')).toHaveText('duplicate');
  await trigger.click();
  await page.getByRole('heading', { name: 'Menu button' }).click();
  await expect(page.getByRole('menu')).toBeHidden();
});

test('the trigger and items are at least 44 CSS pixels tall', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Actions' }).click();
  for (const target of await page.locator('#menu-button button').all()) {
    expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
});

for (const theme of THEMES) {
  test(`open menu has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('button', { name: 'Actions' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expectNoAxeViolations(page, '#menu-button');
  });
}
