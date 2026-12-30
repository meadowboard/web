import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('keyboard only: open with the shortcut, find an item by ID and go to it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await expect(dialog).toBeVisible();
  const field = dialog.getByRole('combobox', { name: 'Project, item or page' });
  await expect(field).toBeFocused();
  // Hiding the sidebar is offered where there is one to hide (60rem and up).
  const wide = page.viewportSize()!.width >= 960;
  await expect(dialog.getByRole('option')).toHaveText([
    /^New item\s*C$/,
    ...(wide ? [/^Show or hide the sidebar\s*\[$/] : []),
    /^Keyboard shortcuts\s*\?$/,
    'For you Page',
    'Inbox Page',
    'Projects Page',
    'Teams Page',
    'People and agents Page',
    'Search Page',
    'API gateway Project API',
    'Website Project WEB',
  ]);

  await page.keyboard.type('web-3');
  await expect(dialog.getByRole('option').first()).toHaveText(
    /^WEB-3 Set up the contact form Website, /,
  );
  await expect(dialog.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up the contact form' }),
  ).toBeFocused();
});

test('keyboard only: pick a project; Escape clears, then closes', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/search');
  const opener = page.getByRole('button', { name: 'Go to…' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await page.keyboard.type('zzz');
  await expect(dialog.getByRole('option')).toHaveText([
    'Create item “zzz”',
    'Search all items for “zzz”',
  ]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.type('gate');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('option', { name: /^API gateway/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/API$/);
});

test('keyboard only: find a label with #, and open its project filtered to it', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/search');
  await page.getByRole('button', { name: 'Go to…' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await expect(dialog.getByRole('list', { name: 'Narrow the search' })).toContainText('Labels');
  await page.keyboard.type('#launch');
  await expect(dialog.getByRole('option')).toHaveText([/^Launch blocker/]);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\?label=l3$/);
});

test('keyboard only: find a cycle by name and open the list filtered to it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE,
    {
      kind: 'cycle',
      record: {
        id: 'c9',
        project_id: 'p1',
        name: 'Quokka sprint',
        starts_on: '2026-12-14',
        ends_on: '2026-12-27',
        version: 1,
      },
    },
  ]);
  await page.goto('/search');
  await page.getByRole('button', { name: 'Go to…' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await page.keyboard.type('quokka');
  const option = dialog.getByRole('option', { name: /^Quokka sprint/ });
  await expect(option).toContainText('Cycle in Website');
  await expectNoAxeViolations(page);
  while ((await option.getAttribute('aria-selected')) !== 'true')
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\?cycle=c9$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Quokka sprint' })).toBeVisible();
});

test("keyboard only: open the project's Releases page from the palette", async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'Go to…' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('releases');
  const option = dialog.getByRole('option', { name: /^Releases/ });
  await expect(option).toContainText('Page in Website');
  while ((await option.getAttribute('aria-selected')) !== 'true')
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/releases$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Releases' })).toBeVisible();
});

test('search all items from the palette', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.getByRole('button', { name: 'Go to…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await dialog.getByRole('combobox').fill('the');
  // "Show or hide the sidebar" matches too where the sidebar can be hidden.
  const wide = page.viewportSize()!.width >= 960;
  await expect(dialog.getByRole('status').filter({ hasText: 'results' })).toHaveText(
    wide ? '7 results' : '6 results',
  );
  await dialog.getByRole('option', { name: 'Search all items for “the”' }).click();
  await expect(page).toHaveURL(/\/search\?q=the$/);
});

test('keyboard only: narrow to commands with >, then create an item from what was typed', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  await page.keyboard.type('>');
  const wide = page.viewportSize()!.width >= 960;
  await expect(dialog.getByRole('option')).toHaveText([
    /^New item/,
    ...(wide ? [/^Show or hide the sidebar/] : []),
    /^Keyboard shortcuts/,
  ]);
  await expect(dialog.getByRole('option', { name: 'New item' })).toHaveAttribute(
    'aria-keyshortcuts',
    'C',
  );
  await page.keyboard.press('ArrowDown');
  if (wide) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Write the release notes');
  await expect(
    dialog.getByRole('group', { name: 'Nothing matches “Write the release notes”' }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  const newItem = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(newItem.getByRole('textbox', { name: 'Title' })).toHaveValue(
    'Write the release notes',
  );
});

test('keyboard only: set the status of the selected items from the palette, one step at a time', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  for (const name of ['WEB-2 Pick the hero illustration', 'WEB-3 Set up the contact form']) {
    await page.getByRole('checkbox', { name: `Select ${name}` }).focus();
    await page.keyboard.press('Space');
  }
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  const chips = dialog.getByRole('list', { name: 'Acting on' }).getByRole('listitem');
  await expect(chips).toHaveText(['2 items']);
  const actions = dialog.getByRole('group', { name: 'For the 2 selected items' });
  await expect(actions.getByRole('option').first()).toHaveText('Set status…');
  await expect(actions.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(chips).toHaveText(['2 items', 'Set status…']);
  const field = dialog.getByRole('combobox', { name: 'Status' });
  await expect(field).toBeFocused();
  await expectNoAxeViolations(page);
  // Backspace in the empty field goes back a step, and the command can be chosen again.
  await page.keyboard.press('Backspace');
  await expect(chips).toHaveText(['2 items']);
  await page.keyboard.press('Enter');
  await page.keyboard.type('done');
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Moved 2 items to Done.');
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toHaveCount(0);
});

test('keyboard only: Shift+Enter opens an item beside its list where there is room', async ({
  page,
  viewport,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('web-3');
  await page.keyboard.press('Shift+Enter');
  if ((viewport?.width ?? 0) >= 1024) {
    await expect(page).toHaveURL(/\/projects\/WEB\?peek=i3$/);
    await expect(page.getByRole('complementary', { name: 'Item WEB-3' })).toBeVisible();
  } else {
    // No room for the panel on a phone: the item opens as a page.
    await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
  }
});

for (const theme of THEMES) {
  test(`the palette has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.type('the');
    await expect(page.getByRole('option').first()).toHaveText(/^WEB-/);
    await expectNoAxeViolations(page);
  });
}
