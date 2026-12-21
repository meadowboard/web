import { expect, test, type Page } from '@playwright/test';
import {
  chooseMenuItem,
  expectNoAxeViolations,
  itemList,
  itemRow,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openProject(page: Page, path = '/projects/WEB') {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

test('keyboard only: create an item, see it listed, and get focus back', async ({ page }) => {
  await openProject(page);
  const trigger = page.getByRole('button', { name: 'New item' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveAccessibleDescription(
    'Enter a title.',
  );

  await page.keyboard.type('Write the launch post');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Created Write the launch post.');
  await expect(itemRow(page, 'Write the launch post')).toBeVisible();
});

test('keyboard only: C opens New item for the project on screen, but not while typing', async ({
  page,
}) => {
  await openProject(page);
  await page.getByRole('button', { name: 'Go to…' }).focus();
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('crop the cover');
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('crop the cover');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('Escape and Cancel close without creating anything', async ({ page }) => {
  await openProject(page);
  const trigger = page.getByRole('button', { name: 'New item' });
  const rows = itemList(page).locator('li.row');
  const before = await rows.count();

  await trigger.click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Never mind');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(rows).toHaveCount(before);
});

test('an item created on the board lands in the first backlog column and survives a reload', async ({
  page,
}) => {
  await openProject(page, '/projects/WEB/board');
  await page.getByRole('button', { name: 'New item' }).click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Plan the beta');
  await page.getByRole('button', { name: 'Create item' }).click();
  const backlog = page.getByRole('region', { name: /^Backlog / });
  await expect(backlog.getByRole('heading', { level: 3, name: 'Plan the beta' })).toBeVisible();
  await page.reload();
  await expect(backlog.getByRole('heading', { level: 3, name: 'Plan the beta' })).toBeVisible();
});

test('keyboard only: create an item straight into To do on the board', async ({ page }) => {
  await openProject(page, '/projects/WEB/board');
  await page.getByRole('button', { name: 'New item' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await page.keyboard.type('Write release notes');
  const status = dialog.getByRole('combobox', { name: 'Status' });
  await expect(status.locator('option:checked')).toHaveText('Backlog');
  await status.focus();
  await status.selectOption({ label: 'To do' });
  await dialog.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(dialog).toBeHidden();
  const todo = page.getByRole('region', { name: /^To do / });
  await expect(todo.getByRole('heading', { level: 3, name: 'Write release notes' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the new item dialog has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openProject(page);
    await page.getByRole('button', { name: 'New item' }).click();
    await page.getByRole('button', { name: 'Create item' }).click();
    await expect(page.getByText('Enter a title.')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: create an urgent item', async ({ page }) => {
  await openProject(page);
  await page.getByRole('button', { name: 'New item' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await page.keyboard.type('Fix the broken signup');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Description' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('combobox', { name: 'Status' })).toBeFocused();
  await page.keyboard.press('Tab');
  const priority = dialog.getByRole('combobox', { name: 'Priority' });
  await expect(priority).toBeFocused();
  await priority.selectOption({ label: 'Urgent' });
  await dialog.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(itemRow(page, 'Fix the broken signup').locator('.priority')).toHaveText('Urgent');
});

test('keyboard only: an item created on a filtered list goes to that person', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Assignee');
  const person = (await page
    .getByRole('group', { name: 'People' })
    .getByRole('option')
    .first()
    .locator('.mb-picker__label')
    .textContent())!.trim();
  await page.keyboard.type(person);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New item' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(
    dialog.getByRole('combobox', { name: 'Assignee' }).locator('option:checked'),
  ).toHaveText(person);
  await page.keyboard.type('Review the pricing copy');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(itemRow(page, 'Review the pricing copy')).toContainText(person);
});

test('keyboard only: add labels while creating an item', async ({ page }) => {
  await openProject(page);
  await page.getByRole('button', { name: 'New item' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await page.keyboard.type('Tidy the footer');
  const labels = dialog.getByRole('group', { name: 'Labels' });
  const first = labels.getByRole('checkbox').first();
  const name = (await labels.locator('label').first().textContent())!.trim();
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeChecked();
  await expectNoAxeViolations(page);
  await dialog.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(itemRow(page, 'Tidy the footer')).toContainText(name);
});

test('keyboard only: New item opened while the project page is still loading keeps its fields and focus', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  // Hold back the app's code, so the project page arrives after the dialog has opened.
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'New item' }).first().click();
  const dialog = page.getByRole('dialog', { name: /^New item/ });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect(title).toBeFocused();
  const fields = await dialog.getByRole('combobox').count();
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeAttached();
  // The page arriving changes nothing in the open dialog.
  await expect(dialog.getByRole('combobox')).toHaveCount(fields);
  await expect(title).toBeFocused();
  await page.keyboard.type('Loaded late');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
});
