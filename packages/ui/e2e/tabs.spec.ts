import { expect, test } from '@playwright/test';
import { DENSITIES, expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

test('arrow keys, Home and End select tabs and show their panels', async ({ page }) => {
  await openPlayground(page);
  const list = page.getByRole('tablist', { name: 'Project', exact: true });
  await list.getByRole('tab', { name: 'Overview' }).focus();

  await page.keyboard.press('ArrowRight');
  await expect(list.getByRole('tab', { name: 'Activity' })).toBeFocused();
  await expect(list.getByRole('tab', { name: 'Activity' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('tabpanel', { name: 'Activity' })).toHaveText('No activity yet.');

  await page.keyboard.press('End');
  await expect(list.getByRole('tab', { name: 'Settings' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(list.getByRole('tab', { name: 'Overview' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(list.getByRole('tab', { name: 'Settings' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(list.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('Tab moves from the selected tab to its panel, skipping the other tabs', async ({ page }) => {
  await openPlayground(page);
  const list = page.getByRole('tablist', { name: 'Project', exact: true });
  await list.getByRole('tab', { name: 'Settings' }).click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tabpanel', { name: 'Settings' }).first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Project key' }).last()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(list.getByRole('tab', { name: 'Settings' })).toBeFocused();
});

test('in right-to-left text, ArrowLeft moves forward', async ({ page }) => {
  await openPlayground(page);
  const list = page.getByRole('tablist', { name: 'Project (right to left)' });
  await list.getByRole('tab', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(list.getByRole('tab', { name: 'Activity' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(list.getByRole('tab', { name: 'Overview' })).toBeFocused();
});

for (const { density, target } of DENSITIES) {
  test(`tabs are at least ${target} CSS pixels tall (${density})`, async ({ page }) => {
    await openPlayground(page, `?density=${density}`);
    for (const tab of await page.locator('#tabs [role="tab"]').all()) {
      expect((await tab.boundingBox())?.height).toBeGreaterThanOrEqual(target);
    }
  });
}

for (const theme of THEMES) {
  test(`tabs have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('tab', { name: 'Activity' }).first().focus();
    await expectNoAxeViolations(page, '#tabs');
  });
}
