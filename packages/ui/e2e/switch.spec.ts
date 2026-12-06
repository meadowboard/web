import { expect, test } from '@playwright/test';
import { DENSITIES, expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

test('Space toggles a switch and Enter does not', async ({ page }) => {
  await openPlayground(page);
  const digest = page.getByRole('switch', { name: 'Daily digest' });
  await digest.focus();
  await expect(digest).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(digest).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(digest).toBeChecked();
  await page.keyboard.press('Space');
  await expect(digest).not.toBeChecked();
});

test('clicking the name toggles, and the state words follow', async ({ page }) => {
  await openPlayground(page);
  const reopen = page.getByRole('switch', { name: 'Reopen on reply' });
  await expect(reopen).toBeChecked();
  await expect(reopen).toHaveAccessibleDescription(
    'Moves a request back to Waiting on us when the customer answers.',
  );
  const section = page.locator('#switch');
  await expect(section.getByText('On', { exact: true })).toBeVisible();
  await section.getByText('Reopen on reply').click();
  await expect(reopen).not.toBeChecked();
  await expect(section.getByText('Off', { exact: true })).toBeVisible();
});

test('a disabled switch is skipped and cannot be changed', async ({ page }) => {
  await openPlayground(page);
  const locked = page.getByRole('switch', { name: 'Locked setting' });
  await expect(locked).toBeDisabled();
  await page.getByRole('switch', { name: 'Daily digest' }).focus();
  await page.keyboard.press('Tab');
  await expect(locked).not.toBeFocused();
});

test('in right-to-left text the thumb moves to the left when on', async ({ page }) => {
  await openPlayground(page);
  const rtl = page.getByRole('switch', { name: 'Right to left' });
  const thumb = page.locator('[dir="rtl"] .mb-switch__thumb');
  const off = (await thumb.boundingBox())!.x;
  await rtl.focus();
  await page.keyboard.press('Space');
  await expect(rtl).toBeChecked();
  await expect.poll(async () => (await thumb.boundingBox())!.x).toBeLessThan(off);
});

for (const { density } of DENSITIES) {
  test(`switches are at least 24 CSS pixels in each direction (${density})`, async ({ page }) => {
    await openPlayground(page, `?density=${density}`);
    for (const input of await page.locator('#switch input').all()) {
      const box = (await input.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(24);
      expect(box.width).toBeGreaterThanOrEqual(24);
    }
  });
}

for (const theme of THEMES) {
  test(`switches have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('switch', { name: 'Daily digest' }).focus();
    await expectNoAxeViolations(page, '#switch');
  });
}
