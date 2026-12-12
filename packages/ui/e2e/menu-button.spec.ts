import { expect, test } from '@playwright/test';
import { DENSITIES, expectNoAxeViolations, openPlayground, THEMES, pullDown } from './fixtures.ts';

test('keyboard only: open, move, typeahead and activate', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Actions' });
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Archive' })).toBeFocused();
  await expect(menu.getByRole('menuitem', { name: 'Archive' })).toBeDisabled();
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('last-action')).toHaveText('delete');
});

test('Space opens and activates exactly once', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Actions' }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('last-action')).toHaveText('rename');
  await expect(page.getByRole('menu')).toBeHidden();
});

test('Escape closes and returns focus; Tab closes and moves on', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(trigger).not.toBeFocused();
});

test('pointer: click opens, an item selects, clicking outside closes', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(page.getByTestId('last-action')).toHaveText('duplicate');
  await trigger.click();
  await page.getByRole('heading', { name: 'Menu button' }).click();
  await expect(page.getByRole('menu')).toBeHidden();
});

for (const { density, target } of DENSITIES) {
  test(`the trigger and items are at least ${target} CSS pixels tall (${density})`, async ({
    page,
  }) => {
    await openPlayground(page, `?density=${density}`);
    await page.getByRole('button', { name: 'Actions' }).click();
    for (const control of await page.locator('#menu-button button').all()) {
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(target);
    }
  });
}

for (const theme of THEMES) {
  test(`open menu has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('button', { name: 'Actions' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await expectNoAxeViolations(page, '#menu-button');
  });
}

test('grouped menu: radio and checkbox items show their state, danger comes last', async ({
  page,
}) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'View options' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'View options' });
  const group = menu.getByRole('group', { name: 'Order by' });
  await expect(group.getByRole('menuitemradio', { name: 'Manual' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('ArrowDown');
  await expect(group.getByRole('menuitemradio', { name: 'Priority' })).toBeFocused();
  await page.keyboard.press('Enter');
  await trigger.click();
  await expect(group.getByRole('menuitemradio', { name: 'Priority' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(menu.getByRole('menuitem').last()).toHaveAccessibleName('Delete view');
  await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toHaveAttribute(
    'aria-keyshortcuts',
    'Control+L',
  );
  await page.keyboard.press('Escape');
});

test('the mouse moves the same highlight the arrow keys use', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).hover();
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
});

test('opens above its trigger near the bottom of the window', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'View options' });
  await page.setViewportSize({ width: 800, height: 400 });
  await trigger.evaluate((element) => element.scrollIntoView({ block: 'end' }));
  await trigger.click();
  const menuBox = await page.getByRole('menu').boundingBox();
  const triggerBox = await trigger.boundingBox();
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(triggerBox!.y);
});

test('opens in the top layer, so a clipping or scrolling ancestor cuts none of it', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'phone', 'Phones open the menu as a bottom sheet.');
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  // Put the trigger in a short box that clips everything past it, as a scrolling board does.
  await trigger.evaluate((element) => {
    const box = element.closest('.mb-menu-button')!.parentElement!;
    box.style.overflow = 'hidden';
    box.style.blockSize = '3rem';
  });
  await trigger.click();
  const menu = page.getByRole('menu', { name: 'Actions' });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((element) => element.matches(':popover-open'))).toBe(true);
  // The last item, far below the clipping box, is still the topmost element where it is drawn.
  const last = menu.getByRole('menuitem', { name: 'Delete' });
  const box = (await last.boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('[role="menuitem"]')?.textContent,
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(hit?.trim()).toBe('Delete');
  // It sits just below its trigger, lined up with its start edge.
  const triggerBox = (await trigger.boundingBox())!;
  const menuBox = (await menu.boundingBox())!;
  expect(menuBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);
  expect(menuBox.y).toBeLessThan(triggerBox.y + triggerBox.height + 12);
  expect(Math.abs(menuBox.x - triggerBox.x)).toBeLessThan(2);
  // Scrolling the page keeps it with its trigger.
  await page.mouse.wheel(0, 40);
  await expect
    .poll(async () => (await menu.boundingBox())!.y - (await trigger.boundingBox())!.y)
    .toBeCloseTo(menuBox.y - triggerBox.y, 0);
});

for (const theme of THEMES) {
  test(`grouped menu has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('button', { name: 'View options' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expectNoAxeViolations(page, '#menu-button');
  });
}

test('below 40rem pulling the sheet down by its grab bar closes it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.click();
  const menu = page.getByRole('menu', { name: 'Actions' });
  await expect(menu).toBeVisible();
  const grab = menu.locator('.mb-menu-button__grab');
  await pullDown(page, grab, 20);
  await expect(menu).toBeVisible();
  await pullDown(page, grab, 250);
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('below 40rem it opens as a bottom sheet that the backdrop closes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Actions' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Actions' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Rename' })).toBeFocused();

  const box = await menu.boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.width).toBe(375);
  expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(667);
  const item = await menu.getByRole('menuitem', { name: 'Rename' }).boundingBox();
  expect(item?.height).toBeGreaterThanOrEqual(44);

  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Archive' })).toBeFocused();
  await expectNoAxeViolations(page);

  await page.mouse.click(187, 20);
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
