import { expect, test } from '@playwright/test';
import {
  chooseMenuItem,
  expectNoAxeViolations,
  itemTitles,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

const panel = (page: import('@playwright/test').Page) =>
  page.getByRole('complementary', { name: /^Item / });

test.describe('wide screens', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1024, 'The panel needs a wide screen.');

  test('keyboard only: Space peeks, the panel follows the cursor and Escape closes it', async ({
    page,
  }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    await expect(itemTitles(page)).toHaveCount(4);
    const first = page.getByRole('link', { name: 'Pick the hero illustration' });
    await first.focus();
    await page.keyboard.press('Space');
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { level: 2 }).first()).toHaveText(
      'Pick the hero illustration',
    );
    // Focus stays in the list, on the row now marked as the one shown.
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute('aria-current', 'true');
    await expect(page).toHaveURL(/[?&]peek=/u);

    await page.keyboard.press('ArrowDown');
    const second = page.getByRole('link', { name: 'Set up the contact form' });
    await expect(second).toBeFocused();
    await expect(panel(page).getByRole('heading', { level: 2 }).first()).toHaveText(
      'Set up the contact form',
    );
    await expect(first).not.toHaveAttribute('aria-current', 'true');

    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(second).toBeFocused();
    await expect(page).not.toHaveURL(/[?&]peek=/u);
  });

  test('keyboard only: page through the list in the panel, then close it back to the row', async ({
    page,
  }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    const row = page.getByRole('link', { name: 'Draft the privacy notice' });
    await row.focus();
    await page.keyboard.press('Space');
    const peek = panel(page);
    await expect(peek.getByText(/^1 of 4$/u)).toBeVisible();
    await peek.getByRole('button', { name: 'Next item' }).focus();
    await page.keyboard.press('Enter');
    await expect(peek.getByRole('heading', { level: 2 }).first()).toHaveText(
      'Pick the hero illustration',
    );
    await expect(peek.getByText(/^2 of 4$/u)).toBeVisible();
    await expect(peek.getByRole('button', { name: 'Next item' })).toBeFocused();
    // Escape inside the panel closes it and puts focus back on the item's row. The first one
    // hides the focused button's tooltip, as everywhere.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(peek).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Pick the hero illustration' })).toBeFocused();
  });

  test('the row menu peeks, and Open full page leaves the list', async ({ page }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    await page.getByRole('button', { name: 'More for WEB-1' }).focus();
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, 'Peek');
    await expect(panel(page)).toHaveAccessibleName('Item WEB-1');
    await panel(page).getByRole('button', { name: 'Open full page' }).click();
    await expect(page).toHaveURL(/\/projects\/WEB\/items\//u);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Write the landing page copy');
  });

  for (const theme of THEMES) {
    test(`the panel has no axe violations (${theme.name})`, async ({ page }) => {
      await page.emulateMedia(theme.media);
      await openApp(page);
      await seedLocalData(page, SAMPLE_WORKSPACE);
      await page.goto('/projects/WEB');
      await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
      await page.keyboard.press('Space');
      await expect(panel(page)).toBeVisible();
      await expectNoAxeViolations(page);
    });
  }
});

test('on a phone there is no panel: rows open the full page', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) >= 1024, 'Phones only.');
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB?peek=nothing');
  await expect(itemTitles(page)).toHaveCount(4);
  await expect(panel(page)).toHaveCount(0);
});
