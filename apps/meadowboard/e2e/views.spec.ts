import { expect, test, type Page } from '@playwright/test';
import {
  chooseMenuItem,
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

const viewTabs = (page: Page) => page.getByRole('navigation', { name: 'Views' }).getByRole('link');

async function openDoneItems(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB?status=s4');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

test('keyboard only: save the filtered list as a view, then delete it', async ({ page }) => {
  await openDoneItems(page);
  await page.getByRole('button', { name: 'View', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Save as new view…' })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Save as a view' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Finished');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('View “Finished” saved.');
  await expect(viewTabs(page).last()).toHaveText('Finished');
  await expect(viewTabs(page).last()).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'List' })).not.toHaveAttribute('aria-current');

  // The view outlives a reload and opens from its tab with its filter.
  await page.goto('/projects/WEB');
  await viewTabs(page).last().focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/status=s4/);
  await expect(viewTabs(page).last()).toHaveAttribute('aria-current', 'page');
  // The filter's result is announced after a moment; let it, so it doesn't follow the deletion.
  await expect(page.getByRole('status')).toHaveText('1 item matches.');

  await page.getByRole('button', { name: 'View', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Delete view…' })).toBeFocused();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Delete view “Finished”?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm.getByRole('button', { name: 'Delete view' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('View “Finished” deleted.');
  await expect(viewTabs(page)).toHaveText([
    'List',
    'Backlog',
    'Board',
    'Table',
    'Timeline',
    'Calendar',
  ]);
  await expect(page.getByRole('button', { name: 'View', exact: true })).toBeFocused();
});

for (const theme of THEMES) {
  test(`saved views have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openDoneItems(page);
    await page.getByRole('button', { name: 'View', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
    await expect(page.getByRole('dialog', { name: 'Save as a view' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('textbox', { name: 'Name' }).fill('Finished');
    await page.getByRole('button', { name: 'Save view' }).click();
    await expect(page).toHaveURL(/view=/);
    await page.goto(
      '/projects/WEB?status=s2,s4&view=' + new URL(page.url()).searchParams.get('view'),
    );
    await expect(page.getByText('Unsaved')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: add a view to favourites and open it from the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openDoneItems(page);
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Finished');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);

  await page.getByRole('button', { name: 'View', exact: true }).focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Add to favourites');
  await expect(page.getByRole('status')).toHaveText('Added Finished to favourites.');

  await page.goto('/');
  const favorites = page.getByRole('region', { name: 'Favourites' });
  await favorites.getByRole('link', { name: 'Finished' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\?status=s4&view=/);
});

async function saveFinishedView(page: Page) {
  await openDoneItems(page);
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Finished');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
}

test('keyboard only: star a view on the Views page, then open it', async ({ page }) => {
  await saveFinishedView(page);
  await page.goto('/views');
  const section = page.getByRole('region', { name: 'WEB Website' });
  await expect(section.getByRole('listitem')).toHaveText([/^Finished\s*List, only you/]);
  const star = section.getByRole('button', { name: 'Favourite Finished' });
  await star.focus();
  await page.keyboard.press('Space');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status')).toHaveText('Added Finished to favourites.');
  await page.keyboard.press('Shift+Tab');
  await expect(section.getByRole('link', { name: 'Finished' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\?status=s4&view=/);
});

for (const theme of THEMES) {
  test(`the Views page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await saveFinishedView(page);
    await page.goto('/views');
    await expect(page.getByRole('link', { name: 'Finished' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('the Views page is fully translated in the pseudo-locale', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/views?locale=en-XA');
  await expect(page.locator('main h1')).toBeVisible();
  const untranslated = await page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], script, style')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
