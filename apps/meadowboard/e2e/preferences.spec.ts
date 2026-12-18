import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, openApp, THEMES, sidebar } from './fixtures.ts';

async function openPreferences(page: Page) {
  await openApp(page);
  await (await sidebar(page)).getByRole('link', { name: 'Preferences' }).click();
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
  // The browser chrome (and the installed app's title bar) follows the chosen theme.
  const themeColor = page.locator('meta[name="theme-color"]');
  await expect(themeColor.first()).toHaveAttribute('content', '#0c130f');

  await page.keyboard.press('Tab');
  const contrast = page.getByRole('group', { name: 'Contrast' });
  await expect(contrast.getByRole('radio', { name: 'System' })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(contrast.getByRole('radio', { name: 'More' })).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-theme', 'high-contrast-dark');
  await expect(themeColor.first()).toHaveAttribute('content', '#000000');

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
    await (await sidebar(page)).getByRole('link', { name: 'Projects' }).click();
    return (await page.getByRole('button', { name: 'New project' }).boundingBox())?.height ?? 0;
  };
  await density.getByRole('radio', { name: 'Compact' }).check();
  expect(await newProject()).toBeGreaterThanOrEqual(28);
  expect(await newProject()).toBeLessThan(44);
  await (await sidebar(page)).getByRole('link', { name: 'Preferences' }).click();
  await page
    .getByRole('group', { name: 'Density' })
    .getByRole('radio', { name: 'Comfortable' })
    .check();
  expect(await newProject()).toBeGreaterThanOrEqual(44);
});

test('motion off removes transitions; reduced keeps them short', async ({ page }) => {
  await openPreferences(page);
  const motion = page.getByRole('group', { name: 'Motion' });
  await expect(motion).toHaveAccessibleDescription(/Reduced keeps only short fades/);
  const transition = () =>
    page
      .getByRole('button', { name: 'Go to…' })
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) * 1000);

  await motion.getByRole('radio', { name: 'Off' }).check();
  await expect(html(page)).toHaveAttribute('data-motion', 'off');
  expect(await transition()).toBe(0);

  await motion.getByRole('radio', { name: 'Reduced' }).check();
  await expect(html(page)).toHaveAttribute('data-motion', 'reduced');
  expect(await transition()).toBeLessThan(1);

  await motion.getByRole('radio', { name: 'System' }).check();
  await expect(html(page)).not.toHaveAttribute('data-motion');
});

test('keyboard only: move the sidebar to the right; Tab order stays navigation first', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPreferences(page);
  const sidebar = page.getByRole('group', { name: 'Sidebar' });
  await sidebar.getByRole('radio', { name: 'Left' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(sidebar.getByRole('radio', { name: 'Right' })).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-sidebar', 'end');

  const nav = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
  const main = await page.getByRole('main').boundingBox();
  expect(nav && main && nav.x > main.x).toBe(true);

  // The skip link, then the sidebar's controls: the reading order is unchanged.
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-sidebar', 'end');
  // The attribute is set before the app mounts; wait for the app before pressing Tab.
  await expect(page.getByRole('main')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sidebar' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Go to…' })).toBeFocused();
  await expectNoAxeViolations(page);
});

test('in right-to-left the sidebar starts on the right', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPreferences(page);
  await page.evaluate(() => {
    document.documentElement.dir = 'rtl';
  });
  const nav = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
  const main = await page.getByRole('main').boundingBox();
  expect(nav && main && nav.x > main.x).toBe(true);
});

test('keyboard only: switch the language, and the whole interface follows', async ({ page }) => {
  await openPreferences(page);
  // Once German is chosen, the select's own label is translated as well.
  const select = page.getByRole('combobox', {
    name: /^(Language of the interface|Sprache der Oberfläche)$/,
  });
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

/** Offers installing the app, as browsers that support it do, and records what happens. */
async function offerInstall(page: Page, outcome: 'accepted' | 'dismissed') {
  await page.evaluate((choice) => {
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string }>;
    };
    (window as unknown as { prompted: number }).prompted = 0;
    event.prompt = async () => {
      (window as unknown as { prompted: number }).prompted++;
      if (choice === 'accepted') setTimeout(() => window.dispatchEvent(new Event('appinstalled')));
    };
    event.userChoice = Promise.resolve({ outcome: choice });
    window.dispatchEvent(event);
  }, outcome);
}

test('keyboard only: choose the first day of the week and a 24-hour clock', async ({ page }) => {
  await openPreferences(page);
  const clock = page.getByRole('group', { name: 'Clock' });
  const example = page.getByText('Dates and times look like this:');
  await expect(example).toContainText(/2:30\sPM/);
  await clock.getByRole('radio', { name: /Language default/ }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(clock.getByRole('radio', { name: '24-hour' })).toBeChecked();
  await expect(example).toContainText('14:30');
  await expect(clock).toHaveAccessibleDescription(/Dates and times look like this/);
  const week = page.getByRole('group', { name: 'First day of the week' });
  await week.getByRole('radio', { name: /Language default/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(week.getByRole('radio', { name: 'Monday' })).toBeChecked();
  await expectNoAxeViolations(page);
  // Kept across a reload.
  await page.reload();
  await expect(
    page.getByRole('group', { name: 'Clock' }).getByRole('radio', { name: '24-hour' }),
  ).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Monday' })).toBeChecked();
});

test('keyboard only: install the app from This device', async ({ page }) => {
  await openPreferences(page);
  const device = page.getByRole('region', { name: 'This device' });
  const install = device.getByRole('button', { name: 'Install app' });
  // Without the browser's offer there is nothing to install.
  await expect(install).toHaveCount(0);
  await offerInstall(page, 'accepted');
  await expect(install).toBeVisible();
  await expectNoAxeViolations(page);
  await install.focus();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { prompted: number }).prompted))
    .toBe(1);
  await expect(device.getByText('Meadowboard is installed on this device.')).toBeVisible();
  await expect(install).toHaveCount(0);
});

/** Stands in for the browser's storage manager, which headless browsers answer at random. */
async function stubStorage(page: Page, grant: boolean) {
  await page.addInitScript((granted) => {
    let kept = false;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        getDirectory: navigator.storage.getDirectory?.bind(navigator.storage),
        estimate: async () => ({ usage: 4_200_000, quota: 1_000_000_000 }),
        persisted: async () => kept,
        persist: async () => (kept = granted),
      },
    });
  }, grant);
}

test('keyboard only: keep the offline copy on this device', async ({ page }) => {
  await stubStorage(page, true);
  await openPreferences(page);
  const device = page.getByRole('region', { name: 'This device' });
  await expect(device).toContainText('uses 4.2 MB on this device');
  await expect(device).toContainText('The browser may clear this copy');
  await expectNoAxeViolations(page);
  const keep = device.getByRole('button', { name: 'Keep data on this device' });
  await keep.focus();
  await page.keyboard.press('Enter');
  await expect(device.getByText('The browser keeps this copy')).toBeFocused();
  await expect(keep).toHaveCount(0);
});

test('says when the browser refuses to keep the offline copy', async ({ page }) => {
  await stubStorage(page, false);
  await openPreferences(page);
  const device = page.getByRole('region', { name: 'This device' });
  await device.getByRole('button', { name: 'Keep data on this device' }).click();
  await expect(device).toContainText("The browser didn't allow it.");
  // The button stays, for when the browser changes its mind.
  await expect(device.getByRole('button', { name: 'Keep data on this device' })).toBeVisible();
});

test('declining the install keeps the offer for later', async ({ page }) => {
  await openPreferences(page);
  await offerInstall(page, 'dismissed');
  const install = page.getByRole('button', { name: 'Install app' });
  await install.click();
  // Browsers offer the prompt only once per event; the button waits for the next offer.
  await expect(install).toHaveCount(0);
  await offerInstall(page, 'dismissed');
  await expect(install).toBeVisible();
});

test('keyboard only: jump to a section from the section navigation', async ({ page }) => {
  await openPreferences(page);
  const nav = page.getByRole('navigation', { name: 'Preferences sections' });
  await expect(nav.getByRole('link')).toHaveText([
    'Appearance',
    'Language',
    'Keyboard',
    'This device',
  ]);
  await expect(nav.getByRole('link', { name: 'Appearance' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  await nav.getByRole('link', { name: 'Keyboard' }).focus();
  await page.keyboard.press('Enter');
  await expect(nav.getByRole('link', { name: 'Keyboard' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  await expect(page.getByRole('heading', { level: 2, name: 'Keyboard' })).toBeInViewport();
  // Focus moved to the section, so Tab goes on inside it.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('switch', { name: /Single-key shortcuts/ })).toBeFocused();
  await expectNoAxeViolations(page);
});
