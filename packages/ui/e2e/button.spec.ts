import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DENSITIES } from './fixtures.ts';

const THEMES = [
  { name: 'light', media: { colorScheme: 'light' } },
  { name: 'dark', media: { colorScheme: 'dark' } },
  { name: 'high-contrast light', media: { colorScheme: 'light', contrast: 'more' } },
  { name: 'high-contrast dark', media: { colorScheme: 'dark', contrast: 'more' } },
  { name: 'forced colours', media: { forcedColors: 'active' } },
] as const;

async function open(page: Page, query = '') {
  await page.goto(`/${query}`);
  await expect(page.getByRole('heading', { name: 'Button', exact: true })).toBeVisible();
}

const clicks = (page: Page) => page.getByTestId('clicks');

test('Tab reaches enabled buttons in order and skips disabled ones', async ({ page }) => {
  await open(page);
  const order = ['Save', 'Cancel', 'Bold', 'Bold (primary)'];
  for (const name of order) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeFocused();
});

for (const key of ['Enter', 'Space']) {
  test(`${key} activates a button and keeps focus on it`, async ({ page }) => {
    await open(page);
    const save = page.getByRole('button', { name: 'Save' });
    await save.focus();
    await page.keyboard.press(key);

    await expect(clicks(page)).toHaveText('1');
    await expect(save).toBeFocused();
  });

  test(`${key} toggles aria-pressed on a toggle button`, async ({ page }) => {
    await open(page);
    const bold = page.getByRole('button', { name: 'Bold', exact: true });
    await expect(bold).toHaveAttribute('aria-pressed', 'false');

    await bold.focus();
    await page.keyboard.press(key);
    await expect(bold).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press(key);
    await expect(bold).toHaveAttribute('aria-pressed', 'false');
  });
}

test('a disabled button cannot be activated', async ({ page }) => {
  await open(page);
  const archive = page.getByRole('button', { name: 'Archive' });
  await expect(archive).toBeDisabled();
  await archive.click({ force: true });
  await expect(clicks(page)).toHaveText('0');
});

test('keyboard focus shows a visible focus ring', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Tab');
  const outline = await page
    .getByRole('button', { name: 'Save' })
    .evaluate((el) => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).outlineWidth);
  expect(outline).toBe('solid 3px');
});

for (const { density, target, dense } of DENSITIES) {
  test(`every button is at least ${target} by ${target} CSS pixels (${density})`, async ({
    page,
  }) => {
    await open(page, `?density=${density}`);
    // Compact controls have their own, smaller minimum (below).
    for (const button of await page.locator('section:not(#compact)').getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(target);
      expect(box?.width).toBeGreaterThanOrEqual(target);
    }
  });

  test(`every compact control is at least ${dense} by ${dense} CSS pixels (${density})`, async ({
    page,
  }) => {
    await open(page, `?density=${density}`);
    const buttons = await page.locator('#compact').getByRole('button').all();
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      const box = await button.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(dense);
      expect(box?.width).toBeGreaterThanOrEqual(dense);
    }
  });
}

for (const theme of THEMES) {
  test(`button states have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await open(page);
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await page.keyboard.press('Tab');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
    ).toEqual([]);
  });
}

test('the layout mirrors in right-to-left', async ({ page }) => {
  await open(page, '?dir=rtl');
  const save = await page.getByRole('button', { name: 'Save' }).boundingBox();
  const cancel = await page.getByRole('button', { name: 'Cancel' }).boundingBox();
  expect(save && cancel && save.x > cancel.x).toBe(true);
});
