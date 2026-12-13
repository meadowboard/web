import { expect, test } from '@playwright/test';
import { DENSITIES, expectNoAxeViolations, openPlayground, THEMES, pullDown } from './fixtures.ts';

test('keyboard only: open, filter, choose, and focus returns to the trigger', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Status To do' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const filter = page.getByRole('combobox', { name: 'Status' });
  await expect(filter).toBeFocused();
  await expect(page.getByRole('option', { name: 'To do' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.type('prog');
  await expect(page.locator('#picker').getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByTestId('picked-status')).toHaveText('doing');
  await expect(page.getByRole('button', { name: 'Status In progress' })).toBeFocused();
});

test('opens in the top layer, so a clipping or scrolling ancestor cuts none of it', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'phone', 'Phones open the picker as a bottom sheet.');
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Status To do' });
  await trigger.evaluate((element) => {
    const box = element.closest('.mb-picker')!.parentElement!;
    box.style.overflow = 'hidden';
    box.style.blockSize = '3rem';
  });
  await trigger.click();
  const popup = page.locator('.mb-picker__popup');
  await expect(popup).toBeVisible();
  expect(await popup.evaluate((element) => element.matches(':popover-open'))).toBe(true);
  const last = page.locator('#picker').getByRole('option').last();
  const box = (await last.boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('[role="option"]')?.id,
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(hit).toBe(await last.getAttribute('id'));
  const triggerBox = (await trigger.boundingBox())!;
  const popupBox = (await popup.boundingBox())!;
  expect(popupBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);
  expect(popupBox.y).toBeLessThan(triggerBox.y + triggerBox.height + 12);
  expect(Math.abs(popupBox.x - triggerBox.x)).toBeLessThan(2);
});

test('Escape closes without choosing; Tab leaves and closes', async ({ page }) => {
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Status To do' });
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('picked-status')).toHaveText('todo');

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('groups people, agents and apps, and says when nothing matches', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Assignee No assignee' }).click();
  await expect(page.getByRole('group', { name: 'Agents' })).toContainText('Triage bot');
  await page.keyboard.type('nobody');
  await expect(page.locator('#picker .mb-picker__empty')).toHaveText('No matches');
  await expect(page.locator('#picker').getByRole('listbox')).toBeHidden();
});

test('labels: toggle several, create one, clear', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('button', { name: 'Labels 1 labels' }).click();
  const listbox = page.getByRole('listbox', { name: 'Labels' });
  await expect(listbox).toHaveAttribute('aria-multiselectable', 'true');
  await page.getByRole('option', { name: 'Docs' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.mb-picker__footer')).toContainText('2 selected');
  await page.keyboard.type('Urgent');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('picked-labels')).toContainText('urgent');
  await expect(page.locator('.mb-picker__footer')).toContainText('3 selected');
  await page.locator('#picker').getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByTestId('picked-labels')).toHaveText('[]');
});

for (const { density, target } of DENSITIES) {
  test(`trigger and options are at least ${target} CSS pixels tall (${density})`, async ({
    page,
  }) => {
    await openPlayground(page, `?density=${density}`);
    await page.getByRole('button', { name: 'Status To do' }).click();
    for (const control of await page
      .locator('#picker [role="option"], #picker .mb-picker__trigger')
      .all()) {
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(target);
    }
  });
}

for (const theme of THEMES) {
  test(`open pickers have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await page.getByRole('button', { name: 'Assignee No assignee' }).click();
    await expectNoAxeViolations(page, '#picker');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Labels 1 labels' }).click();
    await expectNoAxeViolations(page, '#picker');
  });
}

test('below 40rem pulling the sheet down by its grab bar closes it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Status To do' });
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Status' });
  await expect(sheet).toBeVisible();
  const grab = sheet.locator('.mb-picker__grab');
  await pullDown(page, grab, 20);
  await expect(sheet).toBeVisible();
  await pullDown(page, grab, 250);
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('picked-status')).not.toHaveText('doing');
});

test('below 40rem a short list keeps the on-screen keyboard down until the filter is tapped', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  await page.getByRole('button', { name: 'Status To do' }).click();
  const filter = page.getByRole('combobox', { name: 'Status' });
  await expect(filter).toBeFocused();
  await expect(filter).toHaveAttribute('inputmode', 'none');
  await filter.click();
  await expect(filter).not.toHaveAttribute('inputmode');
  await page.keyboard.type('prog');
  await expect(page.locator('#picker').getByRole('option')).toHaveCount(1);
});

test('below 40rem it opens as a bottom sheet that the backdrop closes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openPlayground(page);
  const trigger = page.getByRole('button', { name: 'Status To do' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Status' });
  await expect(page.getByRole('combobox', { name: 'Status' })).toBeFocused();

  const box = await sheet.boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.width).toBe(375);
  expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(667);
  const option = await page.getByRole('option', { name: 'To do' }).boundingBox();
  expect(option?.height).toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page);

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(sheet).toBeVisible();
  await page.mouse.click(187, 20);
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('picked-status')).not.toHaveText('doing');
});
