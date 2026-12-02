import { expect, test } from '@playwright/test';
import { openApp } from './fixtures.ts';

test('the skip link is the first tab stop and is visible when focused', async ({ page }) => {
  await openApp(page);
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });

  await expect(skipLink).not.toBeInViewport();
  await page.keyboard.press('Tab');

  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeInViewport();
});

test('the skip link moves focus to the main region', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('main')).toBeFocused();
});
