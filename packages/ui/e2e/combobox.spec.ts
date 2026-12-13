import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

test('keyboard only: filter, move and choose', async ({ page }) => {
  await openPlayground(page);
  const input = page.getByRole('combobox', { name: 'Fruit' });
  await input.focus();
  await page.keyboard.type('ap');
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  const listbox = page.getByRole('listbox', { name: 'Fruit' });
  await expect(listbox.getByRole('option')).toHaveText(['Apple', 'Apricot Stone fruit']);
  await expect(page.getByRole('status').filter({ hasText: 'results' })).toHaveText('2 results');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(listbox.getByRole('option', { name: 'Apricot Stone fruit' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(input).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('chosen-fruit')).toHaveText('apricot');
  await expect(listbox).toBeHidden();
  await expect(input).toBeFocused();
});

test('the listbox opens in the top layer, as wide as the input, and above it near the bottom of the window', async ({
  page,
}) => {
  await openPlayground(page);
  const input = page.getByRole('combobox', { name: 'Fruit' });
  // A short box that clips everything past the input, as a dialog body or a scroller does.
  await input.evaluate((element) => {
    const box = element.closest('.mb-combobox')!.parentElement!;
    box.style.overflow = 'hidden';
    box.style.blockSize = '6rem';
    // Room to scroll the input up to the top of the window.
    document.body.style.paddingBlockEnd = '100vh';
    window.scrollBy(0, element.getBoundingClientRect().top - 100);
  });
  await input.focus();
  await page.keyboard.type('a');
  const listbox = page.getByRole('listbox', { name: 'Fruit' });
  await expect(listbox).toBeVisible();
  expect(await listbox.evaluate((element) => element.matches(':popover-open'))).toBe(true);
  const last = listbox.getByRole('option').last();
  const box = (await last.boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('[role="option"]')?.id,
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(hit).toBe(await last.getAttribute('id'));
  const inputBox = (await input.boundingBox())!;
  let listBox = (await listbox.boundingBox())!;
  expect(listBox.y).toBeGreaterThanOrEqual(inputBox.y + inputBox.height);
  expect(Math.abs(listBox.x - inputBox.x)).toBeLessThan(2);
  expect(Math.abs(listBox.width - inputBox.width)).toBeLessThan(2);

  // Near the bottom of the window, it opens above the input instead.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const height = page.viewportSize()!.height;
  await input.evaluate((element, top) => {
    window.scrollBy(0, element.getBoundingClientRect().top - top);
  }, height - 60);
  expect((await input.boundingBox())!.y).toBeGreaterThan(height - 100);
  await page.keyboard.type('a');
  await expect(listbox).toBeVisible();
  listBox = (await listbox.boundingBox())!;
  const below = (await input.boundingBox())!;
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(below.y);
});

test('keyboard only: Escape collapses, then clears', async ({ page }) => {
  await openPlayground(page);
  const input = page.getByRole('combobox', { name: 'Fruit' });
  await input.focus();
  await page.keyboard.type('b');
  await page.keyboard.press('Escape');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(input).toHaveValue('b');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
});

test('says when nothing matches', async ({ page }) => {
  await openPlayground(page);
  await page.getByRole('combobox', { name: 'Fruit' }).fill('kiwi');
  await expect(page.getByRole('status').filter({ hasText: 'No fruit' })).toHaveText(
    'No fruit matches.',
  );
  await expect(page.getByRole('listbox', { name: 'Fruit' })).toBeHidden();
});

test('pointer: click an option to choose it', async ({ page }) => {
  await openPlayground(page);
  const input = page.getByRole('combobox', { name: 'Fruit' });
  await input.click();
  await page.keyboard.press('ArrowDown');
  await page
    .getByRole('listbox', { name: 'Fruit' })
    .getByRole('option', { name: /Cherry/ })
    .click();
  await expect(page.getByTestId('chosen-fruit')).toHaveText('cherry');
  await expect(input).toBeFocused();
});

test('inline: Enter runs the top match', async ({ page }) => {
  await openPlayground(page);
  const input = page.getByRole('combobox', { name: 'Command' });
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await input.focus();
  await page.keyboard.type('bl');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('chosen-command')).toHaveText('blackberry');
});

for (const theme of THEMES) {
  test(`no axe violations, collapsed and expanded (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await expectNoAxeViolations(page, '#combobox');
    await page.getByRole('combobox', { name: 'Fruit' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expectNoAxeViolations(page, '#combobox');
    await page.getByRole('combobox', { name: 'Fruit' }).fill('kiwi');
    await expectNoAxeViolations(page, '#combobox');
  });
}
