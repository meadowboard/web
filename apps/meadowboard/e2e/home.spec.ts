import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

/** The sample workspace, with recent changes to two items. */
const WORKSPACE = SAMPLE_WORKSPACE.map((row) =>
  row.kind === 'item' && (row.record.id === 'i1' || row.record.id === 'i3')
    ? { ...row, record: { ...row.record, updated_at: new Date().toISOString() } }
    : row,
);

test('starts on For you, and the sidebar leads there and back', async ({ page }) => {
  await openApp(page, 'en', '/');
  await expect(page).toHaveURL(/\/\?locale=en$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('For you');
  await expect(page).toHaveTitle('For you · Meadowboard');
  await expect(page.getByRole('main')).toContainText('Nothing assigned to you');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  await nav.getByRole('link', { name: 'For you' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'For you' })).toBeFocused();
});

test('keyboard only: open a recently updated item', async ({ page }) => {
  await openApp(page, 'en', '/');
  await seedLocalData(page, WORKSPACE);
  const recent = page.getByRole('region', { name: 'Recently updated' });
  await expect(recent.getByRole('link')).toHaveText([
    /Write the landing page copy|Set up the contact form/,
    /Write the landing page copy|Set up the contact form/,
  ]);
  await recent.getByRole('link', { name: 'Set up the contact form' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
});

test('the sidebar links to teams and to people and agents', async ({ page }) => {
  await openApp(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Teams', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Teams' })).toBeVisible();
  await nav.getByRole('link', { name: 'People and agents' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'People and agents' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`For you has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page, 'en', '/');
    await seedLocalData(page, WORKSPACE);
    await expect(page.getByRole('region', { name: 'Recently updated' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
