import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_PROJECTS,
  seedLocalData,
  sidebar,
  THEMES,
} from './fixtures.ts';

test('the projects page has an empty state', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveURL(/\/projects\?locale=en$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  await expect(page).toHaveTitle('Projects · Meadowboard');
  await expect(
    page.getByRole('main').getByRole('heading', { level: 2, name: 'No projects yet' }),
  ).toBeVisible();
});

test('keyboard: open a project, land on its heading, and go back through the breadcrumb', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_PROJECTS);
  const main = page.getByRole('main');
  await expect(main.getByRole('link')).toHaveText([/API gateway/, /Website/]);

  await expect(main.getByRole('link', { name: 'WEB Website' })).toHaveAccessibleDescription(
    'No items yet',
  );
  await main.getByRole('link', { name: 'WEB Website' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB$/);
  const heading = page.getByRole('heading', { level: 1, name: 'Website' });
  await expect(heading).toBeFocused();
  await expect(page).toHaveTitle('Website · Meadowboard');

  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Projects' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeFocused();

  // J and K, or the arrow keys, move between the projects.
  await page.keyboard.press('j');
  await expect(main.getByRole('link', { name: 'API API gateway' })).toBeFocused();
  await page.keyboard.press('j');
  await expect(main.getByRole('link', { name: 'WEB Website' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(main.getByRole('link', { name: 'API API gateway' })).toBeFocused();
});

test('the main navigation marks the current section', async ({ page }) => {
  await openApp(page);
  const link = (await sidebar(page)).getByRole('link', { name: 'Projects' });
  await expect(link).toHaveAttribute('aria-current', 'page');
});

test('deep links work and unknown pages say so', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_PROJECTS);
  await page.goto('/projects/API');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('API gateway');
  await page.goto('/projects/NOPE');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await expectNoAxeViolations(page);
  await page.getByRole('link', { name: 'Back to projects' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
});

for (const theme of THEMES) {
  test(`projects and project pages have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_PROJECTS);
    await expectNoAxeViolations(page);
    await page.getByRole('main').getByRole('link', { name: 'WEB Website' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Website');
    await expectNoAxeViolations(page);
  });
}

test('an empty project offers New item from the keyboard', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_PROJECTS);
  await page.goto('/projects/WEB');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'No items yet' })).toBeVisible();
  await main.getByRole('button', { name: 'New item' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item' });
  await expect(dialog).toBeVisible();
  // The project on screen is the one the item goes to.
  await expect(dialog.getByRole('combobox', { name: 'Project' })).toHaveCount(0);
});

test('keyboard only: the intro panel goes for good once dismissed', async ({ page }) => {
  await openApp(page);
  const intro = page.getByRole('region', { name: 'How Meadowboard is different' });
  await expect(intro).toBeVisible();
  await expectNoAxeViolations(page);
  await intro.getByRole('button', { name: 'Dismiss' }).focus();
  await page.keyboard.press('Enter');
  await expect(intro).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await expect(intro).toHaveCount(0);
});
