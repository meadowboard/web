import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

test('the outline is headings, with counts in the group names', async ({ page }) => {
  await openPlayground(page);
  const diff = page.locator('#diff-list');
  await expect(diff.getByRole('heading', { level: 3 })).toHaveText([
    'Workspace',
    'Project Support desk',
  ]);
  await expect(diff.getByRole('heading', { name: 'Statuses, 2 changes', level: 4 })).toBeVisible();
  await expect(
    diff.getByRole('list', { name: 'Statuses, 2 changes' }).getByRole('listitem'),
  ).toHaveCount(2 + 2);
});

test('keyboard only: Tab reaches only controls, and details open with Enter and Space', async ({
  page,
}) => {
  await openPlayground(page);
  const diff = page.locator('#diff-list');
  await diff.getByRole('checkbox', { name: 'Not applied yet' }).focus();
  await page.keyboard.press('Tab');
  await expect(diff.getByRole('button', { name: 'Options for Customer · Text' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    diff.getByRole('button', { name: 'Options for Severity · Single choice' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  const summary = diff.getByText('Show 4 details');
  await expect(summary).toBeFocused();
  const details = diff.locator('details');
  await expect(details).not.toHaveAttribute('open', '');
  await expect(diff.getByText('Option Critical')).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(diff.getByText('Option Critical')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(details).not.toHaveAttribute('open', '');
  await page.keyboard.press('Tab');
  await expect(diff.getByRole('button', { name: 'Options for In progress' })).toBeFocused();
});

test('actions show when their entry has focus', async ({ page }) => {
  await openPlayground(page);
  const button = page.getByRole('button', { name: 'Options for Blocked' });
  await button.focus();
  await expect(button).toBeVisible();
  await expect
    .poll(() => button.evaluate((el) => getComputedStyle(el.parentElement!).opacity))
    .toBe('1');
});

for (const theme of THEMES) {
  test(`the diff list has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.locator('#diff-list details summary').click();
    await expectNoAxeViolations(page, '#diff-list');
  });
}

test('operation words and shapes survive forced colours', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openPlayground(page);
  const diff = page.locator('#diff-list');
  await expect(diff.getByText('Removed', { exact: true })).toBeVisible();
  await expect(diff.locator('[data-op="remove"] .mb-diff__minus')).toBeVisible();
  await expect(diff.locator('[data-op="add"] .mb-diff__shape')).toBeVisible();
});
