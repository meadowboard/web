import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, openApp, THEMES } from './fixtures.ts';

async function openPreferences(page: Page) {
  await openApp(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Preferences' })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
}

const html = (page: Page) => page.locator('html');

test('keyboard only: choose a dark theme, more contrast and comfortable density', async ({
  page,
}) => {
  await openPreferences(page);
  const theme = page.getByRole('group', { name: 'Theme' });
  await theme.getByRole('radio', { name: 'System' }).focus();
  // Arrow keys move through a native radio group and select as they go.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(theme.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');

  await page.keyboard.press('Tab');
  const contrast = page.getByRole('group', { name: 'Contrast' });
  await expect(contrast.getByRole('radio', { name: 'System' })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(contrast.getByRole('radio', { name: 'More' })).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-theme', 'high-contrast-dark');

  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowLeft');
  await expect(
    page.getByRole('group', { name: 'Density' }).getByRole('radio', { name: 'Comfortable' }),
  ).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-density', 'comfortable');

  // The choices stay after a reload, and apply before the app shows anything.
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-theme', 'high-contrast-dark');
  await expect(html(page)).toHaveAttribute('data-density', 'comfortable');
  await expect(
    page.getByRole('group', { name: 'Theme' }).getByRole('radio', { name: 'Dark' }),
  ).toBeChecked();
});

test('comfortable density makes the targets 44px, compact 28px', async ({ page }) => {
  await openPreferences(page);
  const density = page.getByRole('group', { name: 'Density' });
  const newProject = async () => {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Projects' })
      .click();
    return (await page.getByRole('button', { name: 'New project' }).boundingBox())?.height ?? 0;
  };
  await density.getByRole('radio', { name: 'Compact' }).check();
  expect(await newProject()).toBeGreaterThanOrEqual(28);
  expect(await newProject()).toBeLessThan(44);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Preferences' })
    .click();
  await page
    .getByRole('group', { name: 'Density' })
    .getByRole('radio', { name: 'Comfortable' })
    .check();
  expect(await newProject()).toBeGreaterThanOrEqual(44);
});

test('keyboard only: switch the language, and the whole interface follows', async ({ page }) => {
  await openPreferences(page);
  const select = page.getByRole('combobox', { name: 'Language of the interface' });
  await select.focus();
  await select.selectOption('de');
  await expect(html(page)).toHaveAttribute('lang', 'de');
  await select.selectOption('en');
  await expect(html(page)).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Preferences');
});

test('on a touch screen, fields use 16px text so the page does not zoom', async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await openPreferences(page);
  await page
    .getByRole('group', { name: 'Density' })
    .getByRole('radio', { name: 'Compact' })
    .check();
  const size = await page
    .getByRole('combobox', { name: 'Language of the interface' })
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(16);
  await context.close();
});

for (const theme of THEMES) {
  test(`preferences have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPreferences(page);
    await expectNoAxeViolations(page);
  });
}

test('every string on the preferences page is translated in the pseudo-locale', async ({
  page,
}) => {
  await page.goto('/preferences?locale=en-XA');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const untranslated = await page.locator('main').evaluate((main) => {
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"]')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
