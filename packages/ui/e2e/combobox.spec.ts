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
