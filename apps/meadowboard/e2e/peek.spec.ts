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

  test('keyboard only: Space peeks at a search result, and Escape closes it', async ({ page }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/search?q=the');
    const results = page.getByRole('main').getByRole('listitem').getByRole('link');
    await expect(results.first()).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search everything' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(results.first()).toBeFocused();
    await page.keyboard.press('Space');
    await expect(panel(page)).toBeVisible();
    await expect(results.first()).toHaveAttribute('aria-current', 'true');
    await expectNoAxeViolations(page);
    await page.keyboard.press('ArrowDown');
    await expect(results.nth(1)).toBeFocused();
    await expect(results.nth(1)).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(results.nth(1)).toBeFocused();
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

  test('keyboard only: resize the panel with its separator, and the width is remembered', async ({
    page,
  }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
    await page.keyboard.press('Space');
    const handle = panel(page).getByRole('separator', { name: 'Resize the item panel' });
    await expect(handle).toHaveAttribute('aria-valuenow', '30');
    const width = () => panel(page).evaluate((el) => el.getBoundingClientRect().width);
    const before = await width();
    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(handle).toHaveAttribute('aria-valuenow', '31');
    expect(await width()).toBeGreaterThan(before);
    await page.keyboard.press('End');
    await expect(handle).toHaveAttribute('aria-valuenow', '40');
    await page.keyboard.press('Home');
    await expect(handle).toHaveAttribute('aria-valuenow', '26');
    await page.reload();
    await expect(
      panel(page).getByRole('separator', { name: 'Resize the item panel' }),
    ).toHaveAttribute('aria-valuenow', '26');
    await panel(page).getByRole('separator').focus();
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('separator')).toHaveAttribute('aria-valuenow', '30');
  });

  test('drag the separator to resize the panel', async ({ page }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
    await page.keyboard.press('Space');
    const handle = panel(page).getByRole('separator');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x - 80, box.y + 200, { steps: 4 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute('aria-valuenow', '35');
  });

  test('keyboard only: on a board, Space peeks at a card and the panel follows the cursor', async ({
    page,
  }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB/board');
    const first = page.getByRole('link', { name: 'Pick the hero illustration' });
    await first.focus();
    await page.keyboard.press('Space');
    await expect(panel(page).getByRole('heading', { level: 2 }).first()).toHaveText(
      'Pick the hero illustration',
    );
    await expect(first).toBeFocused();
    await expect(page.locator('li.card[aria-current="true"]')).toContainText(
      'Pick the hero illustration',
    );

    await page.keyboard.press('j');
    const second = page.getByRole('link', { name: 'Set up the contact form' });
    await expect(second).toBeFocused();
    await expect(panel(page).getByRole('heading', { level: 2 }).first()).toHaveText(
      'Set up the contact form',
    );
    await expectNoAxeViolations(page);

    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(second).toBeFocused();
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
