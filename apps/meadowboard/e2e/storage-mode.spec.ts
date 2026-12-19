import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

/** Makes the page's IndexedDB refuse to open, as some private browsing modes do. */
async function refuseStorage(page: Page) {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('The user denied permission to access the database.', 'SecurityError');
    };
  });
}

test('says the work is not kept when the browser refuses to store data', async ({ page }) => {
  await refuseStorage(page);
  await page.goto('/');
  await expect(page.locator('header .sync-state')).toHaveText('Not kept after reload');
  // The toast is also announced, so its text appears in the live region too; check the toast.
  await expect(
    page
      .getByRole('region', { name: 'Notifications' })
      .getByText(/gone when you reload or close the tab/),
  ).toBeVisible();
});

for (const theme of THEMES) {
  test(`the not-kept state has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await refuseStorage(page);
    await page.goto('/');
    await expect(page.locator('header .sync-state')).toHaveText('Not kept after reload');
    await expectNoAxeViolations(page);
  });
}
