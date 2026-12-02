import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openList(page: Page, query = '') {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto(`/projects/WEB${query}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

test('keyboard only: filter by title and status without losing focus', async ({ page }) => {
  await openList(page);
  const search = page
    .getByRole('search', { name: 'Filter items' })
    .getByRole('searchbox', { name: 'Search titles' });
  await search.focus();
  await page.keyboard.type('the');
  await expect(search).toBeFocused();
  await expect(page.getByRole('rowheader')).toHaveText([
    'Write the landing page copy',
    'Pick the hero illustration',
    'Set up the contact form',
    'Register the domain',
    'Draft the privacy notice',
  ]);
  await page.keyboard.type(' contact');
  await expect(search).toBeFocused();
  await expect(page.getByRole('rowheader')).toHaveText(['Set up the contact form']);
  await expect(page.getByRole('status')).toHaveText('1 item matches.');

  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab');
  const status = page.getByRole('combobox', { name: 'Status' });
  await expect(status).toBeFocused();
  await status.selectOption({ label: 'To do' });
  await expect(page.getByRole('rowheader')).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
  await expect(page).toHaveURL(/status=s2/);
});

test('filters come from the URL and say when nothing matches', async ({ page }) => {
  await openList(page, '?q=nothing-like-this');
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByText('No items match these filters.')).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search titles' })).toHaveValue(
    'nothing-like-this',
  );
});

for (const theme of THEMES) {
  test(`the filtered list has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openList(page, '?q=the');
    await expectNoAxeViolations(page);
  });
}
