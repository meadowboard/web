import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, LOCALES, THEMES } from './fixtures.ts';
import { publicServer } from './public-fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

test('the embedded roadmap links to the full pages in a new tab', async ({ page }) => {
  const server = await publicServer(page);
  await page.goto('/embed/FIELD/roadmap?locale=en');
  await expect(page.getByRole('heading', { level: 1, name: /Field notes/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
  const open = page.getByRole('link', { name: /Open full page/ });
  await expect(open).toHaveAttribute('href', '/p/FIELD');
  await expect(open).toHaveAttribute('target', '_blank');
  const item = page.getByRole('link', { name: /^Record a walk as a trail/ });
  await expect(item).toHaveAttribute('href', '/p/FIELD/items/1');
  await expect(item).toHaveAttribute('target', '_blank');
  await expect(item).toHaveAccessibleName(/opens in a new tab/);
  expect(server.requests.filter((request) => request.cookie || request.authorization)).toEqual([]);
});

test('the embedded board matches the theme the host asks for', async ({ page }) => {
  await publicServer(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/embed/FIELD/board?locale=en&theme=dark');
  await expect(page.getByRole('region', { name: 'Board of Field notes' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('link', { name: /Open full page/ })).toHaveAttribute(
    'href',
    '/p/FIELD/board',
  );
});

test('the public page offers the embed code for either view, keyboard only', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await publicServer(page);
  await page.goto('/p/FIELD?locale=en');
  const toggle = page.getByText('Embed', { exact: true });
  await toggle.focus();
  await page.keyboard.press('Enter');
  const code = page.getByRole('textbox', { name: 'Code to paste' });
  await expect(code).toHaveValue(/src="http:\/\/localhost:\d+\/embed\/FIELD\/roadmap"/);
  await page.getByRole('radio', { name: 'Board' }).focus();
  await page.keyboard.press('Space');
  await expect(code).toHaveValue(/\/embed\/FIELD\/board" title="Board · Field notes"/);
  await page.getByRole('button', { name: 'Copy code' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Copied the embed code.')).toBeAttached();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('<iframe');
  await expectNoAxeViolations(page);
});

for (const view of ['roadmap', 'board']) {
  for (const theme of THEMES) {
    for (const locale of LOCALES) {
      test(`the ${view} embed has no axe violations (${theme.name}, ${locale})`, async ({
        page,
      }) => {
        await publicServer(page);
        await page.emulateMedia(theme.media);
        await page.goto(`/embed/FIELD/${view}?locale=${locale}`);
        await expect(page.locator('main h2, main h3').first()).toBeAttached();
        await expectNoAxeViolations(page);
      });
    }
  }
}
