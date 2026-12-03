import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_PROJECTS,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('starts on the projects page with an empty state', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveURL(/\/projects\?locale=en$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  await expect(page).toHaveTitle('Projects · Meadowboard');
  await expect(page.getByRole('main')).toContainText('No projects yet.');
});

test('keyboard: open a project, land on its heading, and go back through the breadcrumb', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_PROJECTS);
  const main = page.getByRole('main');
  await expect(main.getByRole('link')).toHaveText([/API gateway/, /Website/]);

  await expect(main.getByRole('link', { name: 'Website WEB' })).toHaveAccessibleDescription(
    'No items yet',
  );
  await main.getByRole('link', { name: 'Website WEB' }).focus();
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
});

test('the main navigation marks the current section', async ({ page }) => {
  await openApp(page);
  const link = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Projects' });
  await expect(link).toHaveAttribute('aria-current', 'page');
});

test('deep links work and unknown pages say so', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_PROJECTS);
  await page.goto('/projects/API');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('API gateway');
  await page.goto('/projects/NOPE');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await page.getByRole('link', { name: 'Back to projects' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
});

for (const theme of THEMES) {
  test(`projects and project pages have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_PROJECTS);
    await expectNoAxeViolations(page);
    await page.getByRole('link', { name: 'Website WEB' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Website');
    await expectNoAxeViolations(page);
  });
}
