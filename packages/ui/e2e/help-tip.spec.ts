import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const THEMES = [
  { name: 'light', media: { colorScheme: 'light' } },
  { name: 'dark', media: { colorScheme: 'dark' } },
  { name: 'high-contrast light', media: { colorScheme: 'light', contrast: 'more' } },
  { name: 'high-contrast dark', media: { colorScheme: 'dark', contrast: 'more' } },
  { name: 'forced colours', media: { forcedColors: 'active' } },
] as const;

const button = (page: Page) => page.getByRole('button', { name: 'About teams' });
const text = (page: Page) => page.locator('.mb-help-tip__text');

test('keyboard only: Enter shows the text, Escape and moving on hide it', async ({ page }) => {
  await page.goto('/');
  await button(page).focus();
  await expect(text(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(text(page)).toBeVisible();
  await expect(button(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(text(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(text(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Next control' })).toBeFocused();
  await expect(text(page)).toHaveCount(0);
});

test('hovering shows the text, which stays while the pointer is on it', async ({ page }) => {
  await page.goto('/');
  await button(page).hover();
  await expect(text(page)).toBeVisible();
  await text(page).hover();
  await page.waitForTimeout(300);
  await expect(text(page)).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(text(page)).toHaveCount(0);
});

test.describe('on a narrow touch screen', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test('a tap shows the text inside the window, and a tap elsewhere hides it', async ({ page }) => {
    await page.goto('/');
    await button(page).tap();
    await expect(text(page)).toBeVisible();
    const box = (await text(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    await page.getByRole('heading', { name: 'Help tip' }).tap();
    await expect(text(page)).toHaveCount(0);
  });
});

for (const theme of THEMES) {
  test(`no accessibility violations with the text open: ${theme.name}`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await page.goto('/');
    await button(page).click();
    await expect(text(page)).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).include('#help-tip').analyze();
    expect(violations).toEqual([]);
  });
}
