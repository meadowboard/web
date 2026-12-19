import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('a page opened while the first page is still loading takes focus on its heading', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  // Hold back the app's code, so Search is chosen before the projects page has arrived.
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.goto('/projects');
  const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Search' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeFocused();
});

test('keyboard only: search every project and open a result', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Search' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeFocused();
  await page.keyboard.press('Tab');
  const field = page.getByRole('searchbox', { name: 'Search everything' });
  await expect(field).toBeFocused();
  await page.keyboard.type('hero');
  await expect(page.getByRole('status')).toHaveText('1 item found');
  await expect(page).toHaveURL(/\?q=hero$/);
  await page.keyboard.press('ArrowDown');
  const result = page.getByRole('link', { name: /Pick the hero illustration/ });
  await expect(result).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('searchbox', { name: 'Search everything' })).toHaveValue('hero');
});

test('keyboard only: a search that led somewhere is offered again, and Clear forgets it', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/search?q=hero');
  await page.getByRole('link', { name: /Pick the hero illustration/ }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
  await page.goto('/search');
  const searches = page.getByRole('region', { name: 'Recent searches' });
  const viewed = page.getByRole('region', { name: 'Recently viewed' });
  await expect(searches.getByRole('link')).toHaveText(['hero']);
  await expect(viewed.getByRole('link').first()).toContainText('Pick the hero illustration');
  await expectNoAxeViolations(page);
  const clear = searches.getByRole('button', { name: 'Clear' });
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(searches).toHaveCount(0);
  await expect(page.getByRole('searchbox', { name: 'Search everything' })).toBeFocused();
  await expect(viewed).toBeVisible();
});

test('keyboard only: arrows move from the field through the results and / goes back', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/search?q=the');
  const field = page.getByRole('searchbox', { name: 'Search everything' });
  const links = page.getByRole('main').getByRole('listitem').getByRole('link');
  await expect(links.first()).toBeVisible();
  await expect(links.first().locator('mark').first()).toHaveText(/the/i);
  await field.focus();
  await page.keyboard.press('ArrowDown');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(links.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(links.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('/');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('the');
});

test('keyboard only: narrow the search to people and agents', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/search?q=a');
  const field = page.getByRole('searchbox', { name: 'Search everything' });
  await field.focus();
  await page.keyboard.press('Tab');
  const items = page
    .getByRole('group', { name: 'Search in' })
    .getByRole('button', { name: 'Items' });
  await expect(items).toBeFocused();
  const people = page
    .getByRole('group', { name: 'Search in' })
    .getByRole('button', { name: 'People and agents' });
  await people.focus();
  await page.keyboard.press('Enter');
  await expect(people).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]in=people/u);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Enter');
  await expect(people).toHaveAttribute('aria-pressed', 'false');
});

for (const theme of THEMES) {
  test(`search results have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/search?q=the');
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
