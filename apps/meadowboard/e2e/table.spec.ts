import { expect, test, type Page } from '@playwright/test';
import {
  chooseMenuItem,
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openTable(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Table' })
    .click();
  await expect(page).toHaveURL(/\/projects\/WEB\/table$/);
  await expect(page.getByRole('table')).toBeVisible();
}

const titles = (page: Page) => page.getByRole('table').getByRole('rowheader');

test('keyboard only: sort the table by a column, then back to the manual order', async ({
  page,
}) => {
  await openTable(page);
  const manual = await titles(page).allTextContents();
  expect(manual.length).toBeGreaterThan(2);

  const sortByTitle = page.getByRole('columnheader', { name: 'Title' }).getByRole('button');
  await sortByTitle.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Sorted by Title, ascending.');
  await expect(page.getByRole('columnheader', { name: 'Title' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  const ascending = manual.toSorted((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  await expect(titles(page)).toHaveText(ascending);
  await expect(page).toHaveURL(/sort=title/);

  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Sorted by Title, descending.');
  await expect(titles(page)).toHaveText(ascending.toReversed());

  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Back to the manual order.');
  await expect(titles(page)).toHaveText(manual);
  await expect(page.getByRole('columnheader', { name: 'Title' })).not.toHaveAttribute('aria-sort');
});

test('keyboard only: sort the table by when items entered their status', async ({ page }) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item'
        ? {
            ...row,
            record: {
              ...row.record,
              status_changed_at:
                row.record.title === 'Set up the contact form'
                  ? '2026-11-02T09:00:00Z'
                  : '2026-12-20T09:00:00Z',
            },
          }
        : row,
    ),
  );
  await page.goto('/projects/WEB/table');
  const header = page.getByRole('columnheader', { name: 'Status changed' });
  await expect(header).toBeVisible();
  await header.getByRole('button').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Sorted by Status changed, ascending.');
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(page).toHaveURL(/sort=changed/);
  await expect(titles(page).first()).toHaveText('Set up the contact form');
  await expectNoAxeViolations(page);
});

test('keyboard only: the wide table scrolls in its own focusable region', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openTable(page);
  const region = page.getByRole('region', { name: /^Items of Website/ });
  await region.focus();
  await expect(region).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('keyboard only: J moves between rows, E renames one, Backspace archives one', async ({
  page,
}) => {
  await openTable(page);
  const before = await titles(page).allTextContents();
  const link = (name: string) => page.getByRole('table').getByRole('link', { name, exact: true });
  await link(before[0]!).focus();
  await page.keyboard.press('j');
  await expect(link(before[1]!)).toBeFocused();

  await page.keyboard.press('e');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.type('Renamed from the table');
  await page.keyboard.press('Enter');
  await expect(link('Renamed from the table')).toBeVisible();

  await link('Renamed from the table').focus();
  await page.keyboard.press('Backspace');
  await expect(link('Renamed from the table')).toHaveCount(0);
  await expect(link(before[2]!)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(link('Renamed from the table')).toBeVisible();
});

test('a row title opens the item', async ({ page }) => {
  await openTable(page);
  const first = titles(page).first();
  const title = (await first.textContent())?.trim() ?? '';
  await first.getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
});

for (const theme of THEMES) {
  test(`the table has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openTable(page);
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: hide table columns, and save them as a view', async ({ page }) => {
  await openTable(page);
  const headers = page.getByRole('table').getByRole('columnheader');
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(1);
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Labels');
  await expect(page).toHaveURL(/hide=labels/);
  await expect(page.getByRole('status')).toHaveText('Hiding the Labels column.');
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(0);
  // The first column holds the row checkboxes.
  await expect(headers.first()).toHaveText('Selected');
  await expect(headers.nth(1)).toHaveText('ID');
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Lean table');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB/table');
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(1);
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Lean table' })
    .click();
  await expect(page).toHaveURL(/hide=labels/);
  await expect(headers.filter({ hasText: 'Labels' })).toHaveCount(0);
});

test('keyboard only: download the table as CSV', async ({ page }) => {
  await openTable(page);
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  const download = page.waitForEvent('download');
  await chooseMenuItem(page, 'Download as CSV');
  const file = await download;
  expect(file.suggestedFilename()).toBe('WEB.csv');
  const text = await (await file.createReadStream()).toArray();
  const [header, ...rows] = Buffer.concat(text)
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n');
  expect(header).toBe(
    'ID,Title,Status,Priority,Assignee,Labels,Cycle,Release,Start,Due,Estimate,Updated,Status changed',
  );
  expect(rows).toHaveLength(await titles(page).count());
  await expect(page.getByRole('status')).toHaveText(/^Downloaded \d+ items as CSV\.$/);
});

test('keyboard only: show a custom field as a column, and save it as a view', async ({ page }) => {
  await openApp(page);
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
        options: [
          { id: 'o-low', name: 'Low', color: 'gray' },
          { id: 'o-high', name: 'High', color: 'red' },
        ],
        position: 0,
        archived_at: null,
        version: 1,
      },
    },
  ]);
  await page.goto('/projects/WEB/table');
  const headers = page.getByRole('table').getByRole('columnheader');
  await expect(headers.filter({ hasText: 'Severity' })).toHaveCount(0);
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Severity');
  await expect(page).toHaveURL(/show=field%3Aseverity|show=field:severity/);
  await expect(page.getByRole('status')).toHaveText('Showing the Severity column.');
  await expect(headers.last()).toHaveText('Severity');
  await expect(
    page
      .getByRole('row', { name: /Pick the hero illustration/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('High');
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('By severity');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB/table');
  await expect(headers.filter({ hasText: 'Severity' })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'By severity' })
    .click();
  await expect(headers.last()).toHaveText('Severity');
});

test('keyboard only: sort the table by a number field, but not by a select field', async ({
  page,
}) => {
  const points: Record<string, number> = { i1: 8, i2: 2, i3: 5 };
  await openApp(page);
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && points[row.record.id as string] !== undefined
        ? {
            ...row,
            record: {
              ...row.record,
              custom_fields: { workspace: { points: points[row.record.id as string] } },
            },
          }
        : row,
    ),
    ...[
      { id: 'f1', key: 'points', name: 'Points', type: 'number', options: [] },
      {
        id: 'f2',
        key: 'severity',
        name: 'Severity',
        type: 'select',
        options: [{ id: 'o-low', name: 'Low', color: 'gray' }],
      },
    ].map((field, position) => ({
      kind: 'field',
      record: { ...field, project_id: null, position, archived_at: null, version: 1 },
    })),
  ]);
  await page.goto('/projects/WEB/table?show=field:points,field:severity');
  await expect(page.getByRole('table')).toBeVisible();
  await expect(
    page.getByRole('columnheader', { name: 'Severity' }).getByRole('button'),
  ).toHaveCount(0);
  const sortByPoints = page.getByRole('columnheader', { name: 'Points' }).getByRole('button');
  await sortByPoints.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Sorted by Points, ascending.');
  await expect(page.getByRole('columnheader', { name: 'Points' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(page).toHaveURL(/sort=field(%3A|:)points/);
  const sorted = await titles(page).allTextContents();
  expect(sorted.slice(0, 3)).toEqual([
    'Pick the hero illustration',
    'Set up the contact form',
    'Write the landing page copy',
  ]);
  await page.keyboard.press('Enter');
  await expect(titles(page).first()).toHaveText('Write the landing page copy');
  // Items without points stay last in both directions.
  await expect(titles(page).nth(2)).toHaveText('Pick the hero illustration');
  await expectNoAxeViolations(page);
});

test('keyboard only: Ctrl+C copies the reference of a row, Ctrl+Shift+C its link', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openTable(page);
  const title = page
    .getByRole('table')
    .getByRole('link', { name: 'Write the landing page copy', exact: true });
  await title.focus();
  await page.keyboard.press('Control+C');
  await expect(page.getByRole('status').filter({ hasText: 'Copied WEB-1.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('WEB-1');
  await page.keyboard.press('Control+Shift+C');
  await expect(page.getByRole('status').filter({ hasText: 'Link copied.' })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).pathname).toMatch(/^\/projects\/WEB\/items\/[^/]+$/);
  await expect(title).toBeFocused();
});

test('keyboard only: select rows with X and set their status from the bulk bar', async ({
  page,
}) => {
  await openTable(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('x');
  await expect(page.getByRole('status')).toHaveText('1 item selected. Press F6 for bulk actions.');
  await page.getByRole('link', { name: 'Set up the contact form' }).focus();
  await page.keyboard.press('x');
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar).toContainText('2 selected');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeChecked();
  await page.keyboard.press('s');
  await expect(page.getByRole('combobox', { name: 'Status' })).toBeFocused();
  await page.keyboard.type('In review');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Moved 2 items to In review.');
  await expect(bar).toBeHidden();
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeFocused();
});

test('keyboard only: F6 moves from a selected row to the bulk bar and back', async ({ page }) => {
  await openTable(page);
  await page.getByRole('link', { name: 'Register the domain' }).focus();
  await page.keyboard.press('x');
  await page.keyboard.press('F6');
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar.getByRole('checkbox', { name: 'Select all' })).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(page.getByRole('link', { name: 'Register the domain' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
});

for (const theme of THEMES) {
  test(`a table with selected rows and the bulk bar has no axe violations (${theme.name})`, async ({
    page,
  }) => {
    await page.emulateMedia(theme.media);
    await openTable(page);
    await page.getByRole('checkbox', { name: 'Select WEB-4 Register the domain' }).check();
    await expect(page.getByRole('toolbar', { name: 'Change several items' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('pointer: Shift+click selects the rows between two checkboxes, and Ctrl+click on a row toggles it', async ({
  page,
}) => {
  await openTable(page);
  const boxes = page.getByRole('checkbox', { name: /^Select / });
  await boxes.nth(0).click();
  await boxes.nth(2).click({ modifiers: ['Shift'] });
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar).toContainText('3 selected');
  await expect(boxes.nth(1)).toBeChecked();
  await page
    .locator('tbody tr')
    .nth(1)
    .getByRole('link')
    .first()
    .click({
      modifiers: ['ControlOrMeta'],
    });
  await expect(bar).toContainText('2 selected');
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(page).toHaveURL(/\/projects\/WEB\/table$/);
  // The Ctrl+click moved the range start, so Shift+click on a selected checkbox clears from there.
  await boxes.nth(2).click({ modifiers: ['Shift'] });
  await expect(bar).toContainText('1 selected');
  await expect(boxes.nth(0)).toBeChecked();
});

test('keyboard only: Shift+Down selects the row and the one below it', async ({ page }) => {
  await openTable(page);
  const titles = page.locator('tbody th.col-title a');
  await titles.nth(0).focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(titles.nth(1)).toBeFocused();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(titles.nth(2)).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toContainText(
    '3 selected',
  );
});

test('keyboard only: Ctrl+A on a row selects every row shown', async ({ page }) => {
  await openTable(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toContainText(
    `${await page.locator('tbody tr').count()} selected`,
  );
});
