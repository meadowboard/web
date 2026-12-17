import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, openPlayground, THEMES, pullDown } from './fixtures.ts';

async function openDialog(page: Page) {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Rename project' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Rename project' });
  await expect(dialog).toBeVisible();
  return { trigger, dialog };
}

test('opens with focus on the first field and its description read', async ({ page }) => {
  const { dialog } = await openDialog(page);
  await expect(dialog).toHaveAccessibleDescription(
    'The new name is shown to everyone in the workspace.',
  );
  await expect(page.getByRole('textbox', { name: 'Project name' })).toBeFocused();
});

test('Tab and Shift+Tab stay inside the dialog', async ({ page }) => {
  const { dialog } = await openDialog(page);
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
});

test('Escape closes and returns focus to the trigger', async ({ page }) => {
  const { trigger, dialog } = await openDialog(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('the close button closes without saving', async ({ page }) => {
  const { trigger, dialog } = await openDialog(page);
  await page.keyboard.type(' 2');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('project-name')).toHaveText('Meadow');
});

test('an action button saves and closes', async ({ page }) => {
  const { trigger, dialog } = await openDialog(page);
  await page.keyboard.press('End');
  await page.keyboard.type(' 2');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('project-name')).toHaveText('Meadow 2');
  await expect(trigger).toBeFocused();
});

test('fits a 320px wide viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const { dialog } = await openDialog(page);
  const box = await dialog.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
});

test('below 40rem it is a bottom sheet with its actions in view', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const { dialog } = await openDialog(page);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(375);
  expect(Math.round(box.y + box.height)).toBe(667);
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport();
  // The grab bar is decorative.
  await expect(dialog.locator('.mb-dialog__grab')).toHaveAttribute('aria-hidden', 'true');
});

test('below 40rem pulling the sheet down closes it; a short pull springs back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const { trigger, dialog } = await openDialog(page);
  const grab = dialog.locator('.mb-dialog__grab');
  await pullDown(page, grab, 30);
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((el) => el.style.translate)).toBe('');
  await pullDown(page, dialog.getByRole('heading', { name: 'Rename project' }), 300);
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const theme of THEMES) {
  test(`dialog has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openDialog(page);
    await expectNoAxeViolations(page, '#dialog');
  });
}

test('a sheet whose body scrolls without controls can be scrolled from the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  await page.getByRole('button', { name: 'Release notes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Release notes' });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  const body = dialog.getByRole('region', { name: 'Release notes' });
  // The body becomes a tab stop once a resize observer has measured it, just after the dialog
  // opens; wait for that before pressing Tab.
  await expect(body).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('Tab');
  await expect(body).toBeFocused();
  await page.keyboard.press('End');
  await expect(dialog.getByText('Change 30:')).toBeInViewport();
  await expectNoAxeViolations(page);
});

test('a body that fits, or holds controls, is not a separate stop', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  await page.getByRole('button', { name: 'Rename project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename project' });
  await expect(dialog.getByRole('region')).toHaveCount(0);
});
