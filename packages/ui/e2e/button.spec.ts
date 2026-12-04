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
  expect(outline).toBe('solid 2px');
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

test('an unavailable button stays in the tab order, explains why and ignores activation', async ({
  page,
}) => {
  await open(page);
  const merge = page.getByRole('button', { name: 'Merge' });
  await expect(merge).toHaveAttribute('aria-disabled', 'true');
  await expect(merge).toHaveAccessibleDescription('Merging needs a passing check first.');
  await page.getByRole('button', { name: 'Delete project' }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(merge).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  // Playwright treats aria-disabled as not actionable, so force the pointer click.
  await merge.click({ force: true });
  await expect(clicks(page)).toHaveText('0');
});

test('a busy button keeps its label and width', async ({ page }) => {
  await open(page);
  const invite = page.getByRole('button', { name: 'Invite' });
  const before = await invite.boundingBox();
  await invite.click();
  await expect(invite).toHaveAttribute('aria-busy', 'true');
  await expect(invite).toHaveText('Invite');
  const after = await invite.boundingBox();
  expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(1);
});

test('icon buttons are named circles, and a toggle icon button reports its state', async ({
  page,
}) => {
  await open(page);
  const more = page.getByRole('button', { name: 'Project menu' });
  const box = await more.boundingBox();
  expect(box && Math.abs(box.width - box.height)).toBeLessThan(1);
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(clicks(page)).toHaveText('1');

  const star = page.getByRole('button', { name: 'Add to favourites' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.focus();
  await page.keyboard.press('Space');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
});

for (const { density } of DENSITIES) {
  test(`sizes follow the control scale (${density})`, async ({ page }) => {
    await open(page, `?density=${density}`);
    const height = (name: string) =>
      page
        .getByRole('button', { name, exact: true })
        .evaluate((el) => (el as HTMLElement).offsetHeight);
    // Measure each token with a probe, so rem and px resolve the way the page resolves them.
    const token = (name: string) =>
      page.evaluate((n) => {
        const probe = document.createElement('div');
        probe.style.blockSize = `var(${n})`;
        document.body.append(probe);
        const size = probe.offsetHeight;
        probe.remove();
        return size;
      }, name);
    expect(await height('Filter')).toBe(await token('--mb-control-sm'));
    expect(await height('Save')).toBe(await token('--mb-control-md'));
    expect(await height('Create project')).toBe(await token('--mb-control-lg'));
  });
}
