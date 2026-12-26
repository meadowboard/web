import { expect, test, type Page } from '@playwright/test';
import {
  addFilter,
  chooseMenuItem,
  expectNoAxeViolations,
  filterChip,
  itemList,
  itemRow,
  itemTitles,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openList(page: Page, query = '') {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto(`/projects/WEB${query}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

test('keyboard only: filter by title and status without losing focus', async ({ page }) => {
  await openList(page);
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Title contains');
  const search = page
    .getByRole('group', { name: 'Filters' })
    .getByRole('searchbox', { name: 'Title contains' });
  await expect(search).toBeFocused();
  await page.keyboard.type('the');
  await expect(search).toBeFocused();
  // While filtering, every group is open, so the done item shows too.
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Pick the hero illustration',
    'Set up the contact form',
    'Write the landing page copy',
    'Register the domain',
  ]);
  await page.keyboard.type(' contact');
  await expect(search).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Set up the contact form']);
  await expect(page.getByRole('status')).toHaveText('1 item matches.');

  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  // Escape in an empty title filter removes it, and focus moves to the Filter button.
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
  await addFilter(page, 'Status', ['To do']);
  await expect(filterChip(page, 'Status')).toBeFocused();
  await expect(filterChip(page, 'Status')).toHaveText(/To do/);
  await expect(itemTitles(page)).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
  await expect(page).toHaveURL(/status=s2/);
  await expectNoAxeViolations(page);
});

test('filters come from the URL and say when nothing matches', async ({ page }) => {
  await openList(page, '?q=nothing-like-this');
  await expect(itemList(page)).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 2, name: 'No items match these filters' }),
  ).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Title contains' })).toHaveValue(
    'nothing-like-this',
  );
});

test('keyboard only: clear filters from the empty result', async ({ page }) => {
  await openList(page, '?q=nothing-like-this');
  const clear = page.getByRole('main').getByRole('button', { name: 'Clear filters' });
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(itemList(page)).toHaveCount(1);
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`the filtered list has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openList(page, '?q=the');
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: filter by cycle', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.id === 'i2'
        ? { ...row, record: { ...row.record, cycle_id: 'c1' } }
        : row,
    ),
    {
      kind: 'cycle',
      record: {
        id: 'c1',
        project_id: 'p1',
        name: 'Launch sprint',
        starts_on: '2026-12-07',
        ends_on: '2026-12-20',
        version: 1,
      },
    },
  ]);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Cycle');
  await expect(page.getByRole('option', { name: 'Launch sprint Dec 7 – 20, 2026' })).toBeVisible();
  await page.keyboard.type('launch');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(filterChip(page, 'Cycle')).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await expect(page.getByRole('status')).toHaveText('1 item matches.');
  await expect(page).toHaveURL(/cycle=c1/);
  await page.reload();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await filterChip(page, 'Cycle').focus();
  await page.keyboard.press('Enter');
  // The picker starts on the chosen value: Enter takes it off, then No cycle goes on.
  await page.keyboard.press('Enter');
  await page.keyboard.type('no cycle');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/cycle=none/);
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('keyboard only: filter by label on the list and the board', async ({ page }) => {
  await openList(page);
  await addFilter(page, 'Label', ['Design']);
  await expect(filterChip(page, 'Label')).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await expect(page).toHaveURL(/label=l1/);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Pick the hero illustration']);
  await expect(filterChip(page, 'Label')).toHaveText(/Design/);
  await expectNoAxeViolations(page);
});

test('keyboard only: filter by assignee on the list and the board', async ({ page }) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.title === 'Register the domain'
        ? { ...row, record: { ...row.record, assignee_actor_id: 'a2' } }
        : row,
    ),
  );
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await addFilter(page, 'Assignee', ['Triage bot']);
  await expect(filterChip(page, 'Assignee')).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Register the domain']);
  await expect(page).toHaveURL(/assignee=a2/);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Register the domain']);
  await expect(filterChip(page, 'Assignee')).toHaveText(/Triage bot/);
  await expectNoAxeViolations(page);
});

test('keyboard only: clear all filters and land on the Filter button', async ({ page }) => {
  await openList(page, '?q=contact&label=l1&sort=-title');
  await expect(itemTitles(page)).toHaveCount(0);
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Clear filters');
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/projects\/WEB\?sort=-title$/);
  // Done work is folded again once no filter is set.
  await expect(itemTitles(page)).toHaveCount(4);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Clear filters' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText('Filters cleared. 5 items.');
  await expectNoAxeViolations(page);
});

test('keyboard only: Shift+F clears the filters, and the menu shows the key', async ({ page }) => {
  await openList(page, '?q=contact&label=l1');
  await expect(itemTitles(page)).toHaveCount(0);
  await page.keyboard.press('f');
  await expect(page.getByRole('menuitem', { name: 'Clear filters' })).toHaveAttribute(
    'aria-keyshortcuts',
    'Shift+F',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+F');
  await expect(page).toHaveURL(/\/projects\/WEB$/);
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Filters cleared. 5 items.');
});

test('keyboard only: filter by priority on the list and the board', async ({ page }) => {
  await openList(page);
  await addFilter(page, 'Priority', ['High']);
  await expect(page).toHaveURL(/priority=2/);
  await expect(itemTitles(page)).toHaveText(['Write the landing page copy']);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Write the landing page copy']);
  await expect(filterChip(page, 'Priority')).toHaveText(/High/);
  await expectNoAxeViolations(page);
});

test('remove one filter from its chip, and pick several values for one field', async ({ page }) => {
  await openList(page, '?priority=2');
  await filterChip(page, 'Priority').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('medium');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox', { name: 'Priority' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filterChip(page, 'Priority')).toHaveText(/High or Medium/);
  await expect(page).toHaveURL(/priority=2%2C3|priority=2,3/);
  await page.getByRole('button', { name: 'Remove filter: Priority' }).click();
  await expect(page.getByRole('group', { name: 'Filters' })).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Filter removed: Priority');
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
});

for (const theme of THEMES) {
  test(`the view bar with an open filter picker has no axe violations (${theme.name})`, async ({
    page,
  }) => {
    await page.emulateMedia(theme.media);
    // On the board, so the open popup covers no list checkbox (a covered control fails
    // axe's target-size rule although nobody can reach it while the popup is open).
    await openList(page);
    await page.goto('/projects/WEB/board?priority=2,3&q=the');
    await filterChip(page, 'Priority').click();
    await expect(page.getByRole('listbox', { name: 'Priority' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: filter by a custom field, keeping it when switching to the board', async ({
  page,
}) => {
  await openApp(page);
  const options = [
    { id: 'o-low', name: 'Low', color: 'gray' },
    { id: 'o-high', name: 'High', color: 'red' },
  ];
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.id === 'i2'
        ? {
            ...row,
            record: { ...row.record, custom_fields: { workspace: { severity: 'o-high' } } },
          }
        : row,
    ),
    {
      kind: 'field',
      record: {
        id: 'f1',
        project_id: null,
        key: 'severity',
        name: 'Severity',
        type: 'select',
        options,
        position: 0,
        archived_at: null,
        version: 1,
      },
    },
  ]);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Severity');
  await page.keyboard.type('high');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(filterChip(page, 'Severity')).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await expect(page).toHaveURL(/f\.severity=o-high/);
  await expectNoAxeViolations(page);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page).toHaveURL(/board.*f\.severity=o-high/);
});

test('keyboard only: filter by time in status, and keep it on the board', async ({ page }) => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item'
        ? {
            ...row,
            record: {
              ...row.record,
              status_changed_at: daysAgo(row.record.title === 'Set up the contact form' ? 20 : 2),
            },
          }
        : row,
    ),
  );
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Time in status');
  const filter = page.getByRole('combobox', { name: 'Time in status' });
  await expect(filter).toBeFocused();
  await filter.fill('14');
  await expect(page.getByRole('option', { name: 'More than 14 days', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  // Choosing the one value closes the picker and returns focus to the chip.
  await expect(filterChip(page, 'Time in status')).toBeFocused();
  await expect(filterChip(page, 'Time in status')).toHaveText(/More than 14 days/);
  await expect(page).toHaveURL(/waiting=14/);
  await expect(itemTitles(page)).toHaveText(['Set up the contact form']);
  await expectNoAxeViolations(page);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page).toHaveURL(/board.*waiting=14/);
  await expect(filterChip(page, 'Time in status')).toHaveText(/More than 14 days/);
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pick the hero illustration' })).toHaveCount(0);
});
