import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_PROJECTS,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('keyboard only: create a project, with key validation', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_PROJECTS);
  await page.goto('/projects');
  const trigger = page.getByRole('button', { name: 'New project' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Mobile apps');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Key' })).toBeFocused();
  await page.keyboard.type('web');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Key' })).toBeFocused();
  await expect(dialog.getByRole('textbox', { name: 'Key' })).toHaveAccessibleDescription(
    /Another project already uses WEB\./,
  );
  await dialog.getByRole('textbox', { name: 'Key' }).fill('mob');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Created project Mobile apps.');
  await page.reload();
  await expect(page.getByRole('main').getByRole('link', { name: 'MOB Mobile apps' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the new project dialog has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_PROJECTS);
    await page.goto('/projects');
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByText('Enter a name.')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
