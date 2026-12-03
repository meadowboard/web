import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('a project lists its items in a table with headers', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const table = page.getByRole('table', { name: 'Items in Website, 5 items' });
  await expect(table.getByRole('columnheader')).toHaveText([
    'ID',
    'Title',
    'Labels',
    'Assignee',
    'Status',
    'Priority',
  ]);
  await expect(table.getByRole('row')).toHaveCount(6);
  await expect(table.getByRole('row').nth(1)).toHaveText(
    /WEB-1\s*Write the landing page copy\s*Copy\s*Launch blocker\s*In progress\s*High/,
  );
  await expect(table.getByRole('rowheader', { name: 'Draft the privacy notice' })).toBeVisible();
  await expect(table.getByRole('row').last()).toContainText('Not yet numbered');
});

test('the table scrolls inside itself on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('table')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const theme of THEMES) {
  test(`the item list has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    await expect(page.getByRole('table')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: sort the list by a column and back to the manual order', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const priority = page.getByRole('columnheader', { name: 'Priority' });
  const button = priority.getByRole('button', { name: 'Priority' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(priority).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.getByRole('status')).toHaveText('Sorted by Priority, ascending.');
  await expect(button).toBeFocused();
  await expect(page).toHaveURL(/sort=priority/);
  const first = page.getByRole('rowheader').first();
  const ascendingFirst = await first.textContent();

  await page.keyboard.press('Enter');
  await expect(priority).toHaveAttribute('aria-sort', 'descending');
  await expect(first).not.toHaveText(ascendingFirst ?? '');
  await page.reload();
  await expect(page.getByRole('columnheader', { name: 'Priority' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await page.getByRole('button', { name: 'Priority' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('columnheader', { name: 'Priority' })).not.toHaveAttribute(
    'aria-sort',
  );
  await expect(page.getByRole('status')).toHaveText(
    'Sorting removed. Items are in their manual order.',
  );
  await expectNoAxeViolations(page);
});

test('keyboard only: the list shows assignees and sorts by them', async ({ page }) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.title === 'Register the domain'
        ? { ...row, record: { ...row.record, assignee_actor_id: 'a2' } }
        : row.kind === 'item' && row.record.title === 'Set up the contact form'
          ? { ...row, record: { ...row.record, assignee_actor_id: 'a1' } }
          : row,
    ),
  );
  await page.goto('/projects/WEB');
  const header = page.getByRole('columnheader', { name: 'Assignee' });
  await header.getByRole('button', { name: 'Assignee' }).focus();
  await page.keyboard.press('Enter');
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.getByRole('rowheader').nth(0)).toHaveText('Set up the contact form');
  await expect(page.getByRole('row', { name: /Set up the contact form/ })).toContainText(
    'Alex Novak',
  );
  await expect(page.getByRole('rowheader').nth(1)).toHaveText('Register the domain');
  await expectNoAxeViolations(page);
});

test('keyboard only: move several items to another status at once', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('group', { name: 'Change several items' });
  await expect(bulk).toContainText('No items selected');
  await page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }).focus();
  await page.keyboard.press('Space');
  await expect(bulk).toContainText('2 selected');
  await expect(bulk.getByRole('checkbox', { name: 'Select all shown' })).toHaveJSProperty(
    'indeterminate',
    true,
  );
  await expectNoAxeViolations(page);
  await bulk.getByRole('combobox', { name: 'Status' }).selectOption({ label: 'Done' });
  await bulk.getByRole('button', { name: 'Set status' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Moved 2 items to Done.');
  await expect(bulk.getByRole('checkbox', { name: 'Select all shown' })).toBeFocused();
  for (const title of ['Pick the hero illustration', 'Set up the contact form']) {
    await expect(page.getByRole('row', { name: new RegExp(title) })).toContainText('Done');
  }
  await page.reload();
  await expect(page.getByRole('row', { name: /Set up the contact form/ })).toContainText('Done');
});

test('keyboard only: assign and prioritise several items at once', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('group', { name: 'Change several items' });
  await bulk.getByRole('checkbox', { name: 'Select all shown' }).focus();
  await page.keyboard.press('Space');
  await bulk.getByRole('combobox', { name: 'Priority' }).selectOption({ label: 'Low' });
  await bulk.getByRole('button', { name: 'Set priority' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText(/^Set \d+ items to priority Low\.$/);
  await expect(page.getByRole('row', { name: /Register the domain/ })).toContainText('Low');

  await page.getByRole('checkbox', { name: /^Select WEB-4 / }).focus();
  await page.keyboard.press('Space');
  await bulk.getByRole('combobox', { name: 'Assignee' }).selectOption({ label: 'Triage bot' });
  await expectNoAxeViolations(page);
  await bulk.getByRole('button', { name: 'Assign' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Assigned 1 item to Triage bot.');
  await expect(page.getByRole('row', { name: /Register the domain/ })).toContainText('Triage bot');
});
