import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const THEMES = [
  { name: 'light', media: { colorScheme: 'light' } },
  { name: 'dark', media: { colorScheme: 'dark' } },
  { name: 'high-contrast light', media: { colorScheme: 'light', contrast: 'more' } },
  { name: 'high-contrast dark', media: { colorScheme: 'dark', contrast: 'more' } },
  { name: 'forced colours', media: { forcedColors: 'active' } },
] as const;

async function open(page: Page, query = '') {
  await page.goto(`/${query}`);
  await expect(page.getByRole('heading', { name: 'Tooltip', exact: true })).toBeVisible();
}

const archive = (page: Page) => page.getByRole('button', { name: 'Retire project' });
const archiveTip = (page: Page) =>
  page.getByRole('tooltip', { name: 'Moves the project out of the sidebar. You can restore it.' });

test('keyboard focus shows the tooltip at once, and Escape hides it without moving focus', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Delete project' }).focus();
  // Tab forward until the archive button has keyboard focus.
  for (
    let i = 0;
    i < 20 && !(await archive(page).evaluate((el) => el === document.activeElement));
    i++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(archive(page)).toBeFocused();
  await expect(archiveTip(page)).toBeVisible();
  await expect(archive(page)).toHaveAccessibleDescription(
    'Moves the project out of the sidebar. You can restore it.',
  );
  await page.keyboard.press('Escape');
  await expect(archiveTip(page)).toBeHidden();
  await expect(archive(page)).toBeFocused();
});

test('hover shows the tooltip after a delay, and it stays while the pointer is over it', async ({
  page,
}) => {
  await open(page);
  await archive(page).hover();
  await expect(archiveTip(page)).toBeHidden();
  await expect(archiveTip(page)).toBeVisible({ timeout: 2000 });
  await archiveTip(page).hover();
  await page.waitForTimeout(300);
  await expect(archiveTip(page)).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(archiveTip(page)).toBeHidden();
});

test('a tap on a touch screen shows no tooltip', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'Only touch screens tap');
  await open(page);
  await archive(page).tap();
  await page.waitForTimeout(700);
  await expect(archiveTip(page)).toBeHidden();
});

test('an icon button shows its name and shortcut, but the tooltip is not announced twice', async ({
  page,
}) => {
  await open(page);
  const search = page.getByRole('button', { name: 'Search', exact: true });
  await expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K');
  await search.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const tip = page.locator('.mb-tooltip', { hasText: 'Search' });
  await expect(tip).toBeVisible();
  await expect(tip).toHaveAttribute('aria-hidden', 'true');
  await expect(tip.locator('kbd')).toHaveText(['Ctrl', 'K']);
  await expect(search).not.toHaveAttribute('aria-describedby');
});

test('the tooltip stays inside the viewport', async ({ page }) => {
  await open(page);
  await archive(page).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(archiveTip(page)).toBeVisible();
  const box = await archiveTip(page).boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0).toBe(true);
});

for (const theme of THEMES) {
  test(`an open tooltip has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await open(page);
    await archive(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(archiveTip(page)).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
    ).toEqual([]);
  });
}
