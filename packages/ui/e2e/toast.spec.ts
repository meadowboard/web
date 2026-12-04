import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

const region = (page: Page) => page.getByRole('region', { name: 'Notifications' });

test('keyboard only: a toast never takes focus, its action is reachable, Escape closes it', async ({
  page,
}) => {
  await openPlayground(page);
  const show = page.getByRole('button', { name: 'Show undo toast' });
  await show.focus();
  await page.keyboard.press('Enter');
  await expect(region(page)).toContainText('Moved 2 items to Done.');
  await expect(show).toBeFocused();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Moved 2 items to Done.');

  const undo = region(page).getByRole('button', { name: /^Undo/ });
  await expect(undo).toHaveAttribute('aria-keyshortcuts', 'Control+Z');
  await undo.focus();
  // Focus inside pauses the timer, so the toast stays while someone reaches it.
  await page.waitForTimeout(6500);
  await expect(undo).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Restored 1 times.')).toBeVisible();
  await expect(region(page).getByRole('button')).toHaveCount(0);

  await show.focus();
  await page.keyboard.press('Enter');
  await region(page).getByRole('button', { name: /^Undo/ }).focus();
  await page.keyboard.press('Tab');
  await expect(region(page).getByRole('button', { name: 'Close' })).toBeFocused();
  // The first Escape hides the close button's tooltip, the second closes the toast.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(region(page).getByRole('button')).toHaveCount(0);
  await expect(show).toBeFocused();
});

test('an error is read assertively and stays until closed', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Show error toast' }).click();
  await expect(page.locator('[data-mb-live="assertive"]')).toHaveText(
    'Could not move WEB-2. It was deleted.',
  );
  await page.mouse.move(0, 0);
  await page.waitForTimeout(6500);
  await expect(region(page)).toContainText('Could not move WEB-2.');
});

for (const theme of THEMES) {
  test(`toasts have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('button', { name: 'Show undo toast' }).click();
    await page.getByRole('button', { name: 'Show error toast' }).click();
    await expect(region(page).getByRole('button', { name: 'Close' })).toHaveCount(2);
    await expectNoAxeViolations(page, '.mb-toast-region');
  });
}
