import { expect, test } from '@playwright/test';
import { DENSITIES, expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

test('typing updates the value and clicking the label focuses the input', async ({ page }) => {
  await openPlayground(page);
  const title = page.getByRole('textbox', { name: 'Title' });

  await page.getByText('Title', { exact: true }).click();
  await expect(title).toBeFocused();
  await page.keyboard.type('Ship it');
  await expect(page.getByTestId('title-value')).toHaveText('Ship it');
});

test('the description and error are the accessible description', async ({ page }) => {
  await openPlayground(page);
  const email = page.getByRole('textbox', { name: 'Email' });

  await expect(email).toHaveAccessibleDescription(
    'We only use it to sign you in. Enter an email address.',
  );
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.fill('ada@example.com');
  await expect(email).not.toHaveAttribute('aria-invalid');
  await expect(email).toHaveAccessibleDescription('We only use it to sign you in.');
});

test('Tab moves through the fields and skips the disabled one', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('textbox', { name: 'Title' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Project key' })).not.toBeFocused();
});

for (const { density, target } of DENSITIES) {
  test(`inputs are at least ${target} CSS pixels tall (${density})`, async ({ page }) => {
    await openPlayground(page, `?density=${density}`);
    for (const input of await page.locator('#text-field .mb-text-field__input').all()) {
      expect((await input.boundingBox())?.height).toBeGreaterThanOrEqual(target);
    }
  });
}

for (const theme of THEMES) {
  test(`text fields have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('textbox', { name: 'Title' }).focus();
    await expectNoAxeViolations(page, '#text-field');
  });
}
