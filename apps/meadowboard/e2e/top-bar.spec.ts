import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, openApp, SAMPLE_WORKSPACE, seedLocalData } from './fixtures.ts';

async function openProject(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

const crumbs = (page: Page) => page.getByRole('navigation', { name: 'Breadcrumb' });

test('the project name is the last crumb and the page heading', async ({ page }) => {
  await openProject(page);
  await expect(crumbs(page).getByRole('listitem')).toHaveText(['Projects', 'Website']);
  await expect(crumbs(page).getByRole('heading', { level: 1 })).toHaveText('Website');
  // The top bar stays in view while the list scrolls.
  await page.mouse.wheel(0, 2000);
  await expect(crumbs(page)).toBeInViewport();
});

test('keyboard only: star the project, then open settings from More', async ({ page }) => {
  await openProject(page);
  const star = page.getByRole('button', { name: 'Add to favourites' });
  await star.focus();
  await page.keyboard.press('Enter');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status')).toHaveText('Added Website to favourites.');

  const more = page.getByRole('button', { name: 'More project actions' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem')).toHaveText([
    'Releases',
    'Insights',
    'Settings',
    'Copy link',
  ]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
  await expect(crumbs(page).getByRole('listitem')).toHaveText(['Projects', 'Website', 'Settings']);
  await expectNoAxeViolations(page);
});

test('Copy link puts the project address on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openProject(page);
  await page.getByRole('button', { name: 'More project actions' }).click();
  await page.getByRole('menuitem', { name: 'Copy link' }).click();
  await expect(page.getByRole('status')).toHaveText('Link copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/projects\/WEB$/);
});

test('no horizontal page scroll on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openProject(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
