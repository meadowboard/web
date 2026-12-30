import { expect, test, type Page } from '@playwright/test';
import {
  pickBulk,
  chooseMenuItem,
  expectNoAxeViolations,
  itemList,
  itemRow,
  itemTitles,
  openAllGroups,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  selectItem,
  THEMES,
} from './fixtures.ts';

test('a project lists its items grouped by status, with done work folded', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const list = itemList(page);
  await expect(list).toHaveAccessibleName('Items in Website, 5 items');
  await expect(list.getByRole('heading', { level: 2 })).toHaveText([
    /^Backlog\s*1$/,
    /^To do\s*2$/,
    /^In progress\s*1$/,
    /^Done\s*1$/,
  ]);
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Pick the hero illustration',
    'Set up the contact form',
    'Write the landing page copy',
  ]);
  await expect(itemRow(page, 'Write the landing page copy')).toHaveText(
    /High\s*WEB-1\s*In progress\s*Write the landing page copy\s*Copy\s*Launch blocker\s*More for WEB-1\s*Unassigned/,
  );
  await expect(itemRow(page, 'Draft the privacy notice')).toContainText('Not yet numbered');

  const done = list.getByRole('button', { name: /^Done/ });
  await expect(done).toHaveAttribute('aria-expanded', 'false');
  await done.focus();
  await page.keyboard.press('Enter');
  await expect(done).toHaveAttribute('aria-expanded', 'true');
  await expect(itemRow(page, 'Register the domain')).toBeVisible();
});

test('keyboard only: J, K and the arrow keys move between items across groups', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(itemTitles(page)).toHaveCount(4);
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('j');
  await expect(page.getByRole('link', { name: 'Draft the privacy notice' })).toBeFocused();
  await page.keyboard.press('j');
  await expect(page.getByRole('link', { name: 'Pick the hero illustration' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('link', { name: 'Write the landing page copy' })).toBeFocused();
  await page.keyboard.press('k');
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('link', { name: 'Write the landing page copy' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('link', { name: 'Draft the privacy notice' })).toBeFocused();
  // The checkbox of a row shows when the row has focus.
  await page.keyboard.press('Shift+Tab');
  await expect(
    page.getByRole('checkbox', { name: 'Select Not yet numbered Draft the privacy notice' }),
  ).toBeFocused();
  await expect(
    page.getByRole('checkbox', { name: 'Select Not yet numbered Draft the privacy notice' }),
  ).toHaveCSS('opacity', '1');
  // Then the group header: its Add button, then the button that folds the group.
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Add an item to Backlog' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(itemList(page).getByRole('button', { name: /^Backlog/ })).toBeFocused();
});

test('keyboard only: Control+C on a row copies its reference, with Shift its link', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const title = page.getByRole('link', { name: 'Write the landing page copy' });
  await title.focus();
  await page.keyboard.press('Control+C');
  await expect(page.getByRole('status')).toHaveText('Copied WEB-1.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('WEB-1');
  await page.keyboard.press('Control+Shift+C');
  await expect(page.getByRole('status')).toHaveText('Link copied.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).pathname).toMatch(/^\/projects\/WEB\/items\/[^/]+$/);
  await expect(title).toBeFocused();

  // The row menu does the same, and shows the keys.
  await itemRow(page, 'Set up the contact form')
    .getByRole('button', { name: 'More for WEB-3' })
    .click();
  const copy = page.getByRole('menuitem', { name: 'Copy reference' });
  await expect(copy).toHaveAttribute('aria-keyshortcuts', 'Control+C');
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('WEB-3');
});

test('the list fits a narrow screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(itemList(page)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('on a phone a row keeps its title readable beside a blocked note', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/items/i2');
  const links = page.locator('section.links');
  await links.getByRole('button', { name: 'Add link' }).click();
  await links.getByRole('combobox', { name: 'Relation' }).selectOption({ label: 'Blocked by' });
  await links.getByRole('combobox', { name: 'Item' }).fill('WEB-3');
  await links.getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByText('Blocked by WEB-3')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Website' })
    .click();
  const row = itemRow(page, 'Pick the hero illustration');
  await expect(row).toContainText('Blocked by WEB-3');
  // The title takes the first line; the note (its icon and the blockers) and the other details
  // move to a second line.
  const title = row.getByRole('link', { name: 'Pick the hero illustration' });
  const titleBox = (await title.boundingBox())!;
  const rowBox = (await row.boundingBox())!;
  expect(titleBox.width).toBeGreaterThan(rowBox.width / 2);
  const shortNote = row.getByRole('paragraph').filter({ hasText: 'Blocked by WEB-3' });
  await expect(shortNote).toBeVisible();
  const note = (await shortNote.boundingBox())!;
  // Wide enough for the icon and "WEB-3" in full.
  expect(note.width).toBeGreaterThanOrEqual(70);
  expect(note.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`the item list has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    await expect(itemList(page)).toBeVisible();
    await openAllGroups(page);
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: order the list by priority and back to the manual order', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Priority', 'menuitemradio');
  await expect(display).toBeFocused();
  await expect(page).toHaveURL(/sort=priority/);
  // Within To do, high (WEB-3) comes before medium (WEB-2).
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Set up the contact form',
    'Pick the hero illustration',
    'Write the landing page copy',
  ]);
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Descending');
  await expect(itemTitles(page).nth(1)).toHaveText('Pick the hero illustration');
  await page.reload();
  await page.getByRole('button', { name: 'Display' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Descending' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('menuitemradio', { name: 'Manual order' }).click();
  await expect(page).not.toHaveURL(/sort=/);
  await expectNoAxeViolations(page);
});

test('keyboard only: order the list by when items entered their status', async ({ page }) => {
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
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Status changed', 'menuitemradio');
  await expect(display).toBeFocused();
  await expect(page).toHaveURL(/sort=changed/);
  // Within To do, the contact form has waited longest, so it comes first.
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Set up the contact form',
    'Pick the hero illustration',
    'Write the landing page copy',
  ]);
  await expectNoAxeViolations(page);
});

test('keyboard only: the list shows assignees and orders by them', async ({ page }) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.title === 'Pick the hero illustration'
        ? { ...row, record: { ...row.record, assignee_actor_id: 'a2' } }
        : row.kind === 'item' && row.record.title === 'Set up the contact form'
          ? { ...row, record: { ...row.record, assignee_actor_id: 'a1' } }
          : row,
    ),
  );
  await page.goto('/projects/WEB');
  await expect(itemRow(page, 'Set up the contact form')).toContainText('Alex Novak');
  await expect(itemRow(page, 'Write the landing page copy')).toContainText('Unassigned');
  await page.getByRole('button', { name: 'Display' }).click();
  await page.getByRole('menuitemradio', { name: 'Assignee', exact: true }).click();
  await expect(itemTitles(page).nth(1)).toHaveText('Set up the contact form');
  await expect(itemTitles(page).nth(2)).toHaveText('Pick the hero illustration');
  await expectNoAxeViolations(page);
});

test('keyboard only: move several items to another status at once', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bulk).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }).focus();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    '1 item selected. Press F6 for bulk actions.',
  );
  await page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }).focus();
  await page.keyboard.press('Space');
  await expect(bulk).toContainText('2 selected');
  const all = bulk.getByRole('checkbox', { name: 'Select all shown' });
  await expect(all).toHaveJSProperty('indeterminate', true);
  await expectNoAxeViolations(page);
  // F6 goes to the bar and Shift+F6 back to the row.
  await page.keyboard.press('F6');
  await expect(all).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeFocused();
  await pickBulk(page, 'Status', 'Done');
  await expect(page.getByRole('status')).toHaveText('Moved 2 items to Done.');
  await expect(bulk).toHaveCount(0);
  // The moved rows went into the folded Done group, so focus goes to the first row shown.
  await expect(page.locator('.item-list input.select:focus')).toHaveCount(1);
  await openAllGroups(page);
  for (const title of ['Pick the hero illustration', 'Set up the contact form']) {
    await expect(itemRow(page, title)).toContainText('Done');
  }
  await page.reload();
  await openAllGroups(page);
  await expect(itemRow(page, 'Set up the contact form')).toContainText('Done');
});

test('keyboard only: the bulk bar is a toolbar, one Tab stop with arrows between its actions', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const row = page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' });
  await row.focus();
  await page.keyboard.press('Space');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  const all = bulk.getByRole('checkbox', { name: 'Select all shown' });
  const status = bulk.getByRole('button', { name: 'Status', exact: true });
  const priority = bulk.getByRole('button', { name: 'Priority', exact: true });
  const clear = bulk.getByRole('button', { name: 'Clear selection' });
  await page.keyboard.press('F6');
  await expect(all).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(status).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(priority).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(status).toBeFocused();
  await page.keyboard.press('End');
  await expect(clear).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(all).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(clear).toBeFocused();
  await page.keyboard.press('Home');
  await expect(all).toBeFocused();
  // One Tab stop: only the current action is in the tab order.
  await page.keyboard.press('ArrowRight');
  await expect(bulk.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(status).toHaveAttribute('tabindex', '0');
  // Coming back to the bar lands on the action used last.
  await page.keyboard.press('Shift+F6');
  await expect(row).toBeFocused();
  await page.keyboard.press('F6');
  await expect(status).toBeFocused();
  await expectNoAxeViolations(page);
});

test('keyboard only: select a whole group from the checkbox in its header', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const group = page.getByRole('checkbox', { name: 'Select all 2 items in To do' });
  await expect(group).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }).focus();
  await page.keyboard.press('Space');
  await expect(group).toHaveJSProperty('indeterminate', true);
  await group.focus();
  await page.keyboard.press('Space');
  await expect(group).toBeChecked();
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bulk).toContainText('2 selected');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeChecked();
  await expectNoAxeViolations(page);
  // Clearing it clears the selection, so the checkbox goes and focus stays on the group.
  await page.keyboard.press('Space');
  await expect(bulk).toHaveCount(0);
  await expect(group).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^To do/ })).toBeFocused();
});

test('keyboard only: X selects a row, Shift+arrows extend, Escape clears', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const title = page.getByRole('link', { name: 'Pick the hero illustration' });
  await title.focus();
  await page.keyboard.press('x');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bulk).toContainText('1 selected');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }),
  ).toBeChecked();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeFocused();
  await expect(bulk).toContainText('2 selected');
  await expect(page.getByRole('status')).toHaveText('2 selected');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(bulk).toContainText('3 selected');
  await page.keyboard.press('x');
  await expect(bulk).toContainText('2 selected');
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(bulk).toHaveCount(0);
});

test('keyboard only: archive a selection from the command palette, then undo', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const first = page.getByRole('link', { name: 'Pick the hero illustration' });
  const second = page.getByRole('link', { name: 'Set up the contact form' });
  await first.focus();
  await page.keyboard.press('x');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Archive');
  await page.keyboard.press('Enter');
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Archived 2 items.' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
});

test('keyboard only: P on a row sets its priority, and on a selection sets theirs', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const title = page.getByRole('link', { name: 'Pick the hero illustration' });
  await title.focus();
  await page.keyboard.press('p');
  const filter = page.getByRole('combobox', { name: 'Priority' });
  await expect(filter).toBeFocused();
  await page.keyboard.type('Urgent');
  await expect(page.getByRole('option').first()).toContainText('Urgent');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Set 1 item to priority Urgent.');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Urgent');
  // The change clears the selection, and focus comes back to the row.
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Set up the contact form' }).focus();
  await page.keyboard.press('x');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('p');
  await expect(filter).toBeFocused();
  await page.keyboard.type('Low');
  await expect(page.getByRole('option').first()).toContainText('Low');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Set 2 items to priority Low.');
});

test('keyboard only: assign and prioritise several items at once', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page
    .getByRole('checkbox', { name: /^Select WEB-/ })
    .first()
    .focus();
  await page.keyboard.press('ControlOrMeta+a');
  await pickBulk(page, 'Priority', 'Low');
  await expect(page.getByRole('status')).toHaveText(/^Set \d+ items to priority Low\.$/);
  await openAllGroups(page);
  await expect(itemRow(page, 'Register the domain')).toContainText('Low');

  await page.getByRole('checkbox', { name: /^Select WEB-4 / }).focus();
  await page.keyboard.press('Space');
  await pickBulk(page, 'Assignee', 'Triage bot');
  await expect(page.getByRole('status')).toHaveText('Assigned 1 item to Triage bot.');
  await expect(itemRow(page, 'Register the domain')).toContainText('Triage bot');
});

test('keyboard only: add a label to several items, then take it off them all', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const select = async () => {
    for (const name of ['WEB-2 Pick the hero illustration', 'WEB-3 Set up the contact form']) {
      await page.getByRole('checkbox', { name: `Select ${name}` }).focus();
      await page.keyboard.press('Space');
    }
  };
  await select();
  await pickBulk(page, 'Labels', 'Copy');
  await expect(page.getByRole('status')).toHaveText('Added Copy to 2 items.');
  await expect(itemRow(page, 'Set up the contact form')).toContainText('Copy');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Copy');

  await select();
  await pickBulk(page, 'Labels', 'Copy');
  await expect(page.getByRole('status')).toHaveText('Took Copy off 2 items.');
  await expect(itemRow(page, 'Set up the contact form')).not.toContainText('Copy');
  await expectNoAxeViolations(page);
});

test('keyboard only: undo a bulk change from its toast or with Ctrl+Z', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  const toasts = page.getByRole('region', { name: 'Notifications' });
  await selectItem(page, 'WEB-2 Pick the hero illustration');
  await expect(bulk).toBeVisible();
  await expectNoAxeViolations(page);
  await pickBulk(page, 'Priority', 'Low');
  await expect(toasts).toContainText('Set 1 item to priority Low.');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Low');
  await expectNoAxeViolations(page);

  const undo = toasts.getByRole('button', { name: /^Undo/ });
  await undo.focus();
  await page.keyboard.press('Enter');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Medium');
  await expect(undo).toHaveCount(0);

  await selectItem(page, 'WEB-2 Pick the hero illustration');
  await pickBulk(page, 'Priority', 'Urgent');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Urgent');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Medium');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Nothing to undo.');

  // Ctrl+Shift+Z makes the undone change again, and it can be undone once more.
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Urgent');
  await expect(toasts).toContainText('Set 1 item to priority Urgent.');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Nothing to redo.');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Medium');
});

test('keyboard only: reorder an item with Alt+arrows, then undo it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const contact = page.getByRole('link', { name: 'Set up the contact form' });
  await contact.focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Set up the contact form',
    'Pick the hero illustration',
    'Write the landing page copy',
  ]);
  await expect(contact).toBeFocused();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Moved WEB-3 to the top of To do.',
  );
  await page.reload();
  await expect(itemTitles(page).nth(1)).toHaveText('Set up the contact form');
  await page.getByRole('link', { name: 'Set up the contact form' }).focus();
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(itemTitles(page).nth(2)).toHaveText('Set up the contact form');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(itemTitles(page).nth(1)).toHaveText('Set up the contact form');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(itemTitles(page).nth(2)).toHaveText('Set up the contact form');
});

test('single pointer: reorder an item from its row menu', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const row = itemRow(page, 'Pick the hero illustration');
  await row.hover();
  const more = row.getByRole('button', { name: 'More for WEB-2' });
  await more.click();
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expectNoAxeViolations(page);
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect(itemTitles(page).nth(2)).toHaveText('Pick the hero illustration');
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    'Moved WEB-2 after WEB-3 in To do.',
  );
});

/** Scrolls a row to the middle of the window, away from the edges where a drag scrolls. */
async function centre(page: Page, title: string) {
  await itemRow(page, title).evaluate((row) => row.scrollIntoView({ block: 'center' }));
  return (await itemRow(page, title).boundingBox())!;
}

async function dragRow(page: Page, title: string, to: { x: number; y: number }) {
  const box = (await itemRow(page, title).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 6, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

test('drag a row up within its group, then into another group', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const hero = await centre(page, 'Pick the hero illustration');
  await dragRow(page, 'Set up the contact form', { x: hero.x + 200, y: hero.y + 4 });
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveClass(/drop-before/);
  await expectNoAxeViolations(page);
  await page.mouse.up();
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Set up the contact form',
    'Pick the hero illustration',
    'Write the landing page copy',
  ]);
  // The drop did not open the item.
  await expect(page).toHaveURL(/\/projects\/WEB$/);
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    'Moved WEB-3 to the top of To do.',
  );

  const landing = await centre(page, 'Write the landing page copy');
  await dragRow(page, 'Pick the hero illustration', {
    x: landing.x + 200,
    y: landing.y + landing.height - 4,
  });
  await page.mouse.up();
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('In progress');
  await expect(itemTitles(page)).toHaveText([
    'Draft the privacy notice',
    'Set up the contact form',
    'Write the landing page copy',
    'Pick the hero illustration',
  ]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('To do');
});

test('Escape cancels a drag, and a sorted list does not drag', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const hero = await centre(page, 'Pick the hero illustration');
  await dragRow(page, 'Set up the contact form', { x: hero.x + 200, y: hero.y + 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(itemTitles(page).nth(1)).toHaveText('Pick the hero illustration');
  await expect(itemRow(page, 'Pick the hero illustration')).not.toHaveClass(/drop-before/);

  await page.goto('/projects/WEB?sort=title');
  const first = await centre(page, 'Pick the hero illustration');
  await dragRow(page, 'Set up the contact form', { x: first.x + 200, y: first.y + 4 });
  await page.mouse.up();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Sorted by Title. Switch to manual order to reorder.',
  );
  await expect(itemTitles(page).nth(1)).toHaveText('Pick the hero illustration');
});

test('keyboard only: group the list by priority, move an item to another priority, and save it as a view', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'By priority');
  await expect(page).toHaveURL(/group=priority/);
  const sections = itemList(page).getByRole('heading', { level: 2 });
  await expect(sections).toHaveText([
    /^Urgent1$/,
    /^High1$/,
    /^Medium1$/,
    /^Low1$/,
    /^No priority1$/,
  ]);
  await expectNoAxeViolations(page);

  // Alt+Down past the end of Urgent moves the item into High.
  const urgent = itemList(page).getByRole('region', { name: /^Urgent/ });
  const moved = urgent.getByRole('link').first();
  const title = (await moved.textContent())!;
  await moved.focus();
  await page.keyboard.press('Alt+ArrowDown');
  const high = itemList(page).getByRole('region', { name: /^High/ });
  await expect(high.getByRole('link').first()).toHaveText(title);
  await expect(high.getByRole('link', { name: title })).toBeFocused();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(/to the top of High\.$/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(
    itemList(page)
      .getByRole('region', { name: /^Urgent/ })
      .getByRole('link')
      .first(),
  ).toHaveText(title);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('By priority');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB');
  await expect(itemList(page).getByRole('region', { name: /^Urgent/ })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'By priority' })
    .click();
  await expect(page).toHaveURL(/group=priority/);
  await expect(sections).toHaveCount(5);
});

test('keyboard only: group the list by a custom field and move an item into another option', async ({
  page,
}) => {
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
  await page.goto('/projects/WEB');
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'By Severity');
  await expect(page).toHaveURL(/group=field%3Aseverity|group=field:severity/);
  const sections = itemList(page).getByRole('heading', { level: 2 });
  await expect(sections).toHaveText([/^High1$/, /^No Severity\d+$/]);
  await expectNoAxeViolations(page);

  // Alt+Up from the top of "No Severity" moves the item into High.
  const none = itemList(page).getByRole('region', { name: /^No Severity/ });
  const moved = none.getByRole('link').first();
  const title = (await moved.textContent())!;
  await moved.focus();
  await page.keyboard.press('Alt+ArrowUp');
  const high = itemList(page).getByRole('region', { name: /^High/ });
  await expect(high.getByRole('link', { name: title })).toBeFocused();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(/ in High\.$/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(none.getByRole('link').first()).toHaveText(title);
});

test('drag a row into another priority section of a list grouped by priority', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB?group=priority');
  const urgent = itemList(page).getByRole('region', { name: /^Urgent/ });
  const high = itemList(page).getByRole('region', { name: /^High/ });
  const title = (await urgent.getByRole('link').first().textContent())!;
  const target = (await high.getByRole('link').first().textContent())!;
  const box = await centre(page, target);
  await dragRow(page, title, { x: box.x + 200, y: box.y + 4 });
  await page.mouse.up();
  await expect(high.getByRole('link')).toHaveText([title, target]);
  await expect(urgent).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    /to the top of High\./,
  );
  await page.keyboard.press('ControlOrMeta+z');
  await expect(urgent.getByRole('link')).toHaveText([title]);
});

test('keyboard only: show due dates and estimates in the list, and save them as a view', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.title === 'Set up the contact form'
        ? { ...row, record: { ...row.record, due_on: '2020-01-10', estimate: 5 } }
        : row,
    ),
  );
  await page.goto('/projects/WEB');
  const contact = itemRow(page, 'Set up the contact form');
  await expect(contact).not.toContainText('Overdue');
  const display = page.getByRole('button', { name: 'Display' });
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Due');
  await expect(page).toHaveURL(/show=/);
  await expect(page.getByRole('status')).toHaveText('Rows now show Due.');
  await expect(contact).toContainText('Overdue, due Jan 10, 2020');
  await display.focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Estimate');
  await expect(contact).toContainText('Estimate 5');
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('With dates');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB');
  await expect(itemRow(page, 'Set up the contact form')).not.toContainText('Estimate 5');
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'With dates' })
    .click();
  await expect(itemRow(page, 'Set up the contact form')).toContainText('Estimate 5');
});

test('on a phone a toast sits above the bottom bar, not over it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await selectItem(page, 'WEB-2 Pick the hero illustration');
  // The bulk bar floats above the bottom bar.
  const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  const floating = (await bulk.boundingBox())!;
  expect(floating.y + floating.height).toBeLessThanOrEqual(nav.y);
  await pickBulk(page, 'Priority', 'Low');
  const toast = page.getByRole('region', { name: 'Notifications' }).getByText(/^Set 1 item/);
  await expect(toast).toBeVisible();
  const box = (await toast.boundingBox())!;
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
});

test('a toast rises above the bulk bar instead of covering it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await selectItem(page, 'WEB-2 Pick the hero illustration');
  await pickBulk(page, 'Priority', 'Low');
  const toast = page.getByRole('region', { name: 'Notifications' }).getByText(/^Set 1 item/);
  await expect(toast).toBeVisible();
  // Selecting again while the toast is still up brings the bar back; the two never overlap.
  // A short viewport docks the bar at its end, where the toasts are.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 360 });
  await selectItem(page, 'WEB-2 Pick the hero illustration');
  await expect(bulk).toBeVisible();
  await expect(toast).toBeVisible();
  await expect
    .poll(async () => {
      const box = (await toast.boundingBox())!;
      const bar = (await bulk.boundingBox())!;
      return box.y + box.height <= bar.y || bar.y + bar.height <= box.y;
    })
    .toBe(true);
  const bar = (await bulk.boundingBox())!;
  expect(bar.y + bar.height).toBeGreaterThan(260);
});

test('moving focus back up the list never leaves it under the sticky headers', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await openAllGroups(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await itemList(page).locator('a.title').last().focus();
  const covered: string[] = [];
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press('Shift+Tab');
    const hidden = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active.closest('.top-bar, .group-header')) return undefined;
      if (!active.closest('main')) return undefined;
      const box = active.getBoundingClientRect();
      if (box.height === 0) return undefined;
      // Hidden when a sticky header, drawn over the list, covers it wholly.
      const under = [...document.querySelectorAll('.top-bar, .group-header')].some((bar) => {
        const b = bar.getBoundingClientRect();
        return (
          box.bottom <= b.bottom + 1 &&
          box.top >= b.top - 1 &&
          box.left >= b.left - 1 &&
          box.right <= b.right + 1
        );
      });
      return under ? active.outerHTML.slice(0, 120) : undefined;
    });
    if (hidden) covered.push(hidden);
  }
  expect(covered).toEqual([]);
});

test('on a phone the bulk bar stays on one line and its actions scroll sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await selectItem(page, 'WEB-2 Pick the hero illustration');
  const bar = (await bulk.boundingBox())!;
  expect(bar.height).toBeLessThan(60);
  // The select-all box keeps its name, though its label isn't shown.
  await expect(bulk.getByRole('checkbox', { name: 'Select all shown' })).toBeVisible();
  // Every action can be reached from the keyboard, scrolling into view as it takes focus.
  const clear = bulk.getByRole('button', { name: 'Clear selection' });
  await bulk.getByRole('button', { name: 'Status', exact: true }).focus();
  for (let i = 0; i < 8 && !(await clear.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('ArrowRight');
  await expect(clear).toBeFocused();
  await expectNoAxeViolations(page);
});

test('pointer: Shift+click selects a range of rows and Ctrl+click toggles one, without opening them', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const list = itemList(page);
  await selectItem(page, 'WEB-2 Pick the hero illustration');
  await list.getByRole('link', { name: 'Write the landing page copy' }).click({
    modifiers: ['Shift'],
  });
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bulk).toContainText('3 selected');
  await expect(
    list.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeChecked();
  await expect(page).toHaveURL(/\/projects\/WEB$/);
  await list.getByRole('link', { name: 'Set up the contact form' }).click({
    modifiers: ['ControlOrMeta'],
  });
  await expect(bulk).toContainText('2 selected');
  await expect(
    list.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).not.toBeChecked();
  await expect(page).toHaveURL(/\/projects\/WEB$/);
  expect(page.context().pages()).toHaveLength(1);
});

test('keyboard only: a status group starts a new item in its status', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const add = page.getByRole('button', { name: 'Add an item to In progress' });
  await add.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(
    dialog.getByRole('combobox', { name: 'Status' }).locator('option:checked'),
  ).toHaveText('In progress');
  await page.keyboard.type('Review the hero copy');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();
  await expect(
    page
      .getByRole('region', { name: /^In progress/ })
      .getByRole('link', { name: 'Review the hero copy' }),
  ).toBeVisible();
});

test('keyboard only: Ctrl+A on a row selects every item shown', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toContainText(
    '5 selected',
  );
});

test('a right-click or Shift+F10 on a row opens its menu, and Shift+right-click leaves the browser menu', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  const title = page.getByRole('link', { name: 'Pick the hero illustration' });
  await title.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  await title.focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // With Shift, the row's menu stays closed: the browser's own menu is the one asked for.
  const prevented = await title.evaluate((element) => {
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      shiftKey: true,
    });
    return !element.dispatchEvent(event);
  });
  expect(prevented).toBe(false);
  await expect(menu).toBeHidden();
});

test.describe('on a touch screen', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a row shows no checkbox until its menu selects it, then every row does', async ({
    page,
  }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    const row = itemRow(page, 'Pick the hero illustration');
    const slots = itemList(page).locator('.select-slot');
    await expect(slots.first()).toHaveCSS('clip-path', 'inset(50%)');
    await expectNoAxeViolations(page);
    await row.getByRole('button', { name: /^More/ }).tap();
    await chooseMenuItem(page, 'Select');
    await expect(page.getByRole('toolbar', { name: 'Change several items' })).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }),
    ).toBeChecked();
    await expect(slots.first()).toHaveCSS('clip-path', 'none');
    await expectNoAxeViolations(page);
  });

  test("a board card's menu selects it", async ({ page }) => {
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB/board');
    const card = page.locator('.card', { hasText: 'Draft the privacy notice' });
    await expect(card.locator('.card-select')).toHaveCSS('opacity', '0');
    await card.getByRole('button', { name: /^Move/ }).tap();
    await chooseMenuItem(page, 'Select');
    await expect(card.getByRole('checkbox')).toBeChecked();
    await expect(card.locator('.card-select')).toHaveCSS('opacity', '1');
  });
});
