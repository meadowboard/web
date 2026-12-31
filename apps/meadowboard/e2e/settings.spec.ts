import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  itemRow,
  itemTitles,
  openApp,
  pickProperty,
  propertyButton,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

async function openSettings(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/settings');
  await expect(page.getByRole('heading', { level: 2, name: 'Labels' })).toBeVisible();
}

/** Back to the project's list, through the breadcrumb. */
async function backToProject(page: Page, name = 'Website') {
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name }).click();
}

/** Settings live in the top bar's More menu. */
async function openSettingsFromMenu(page: Page) {
  await page.getByRole('button', { name: 'More project actions' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
}

const labelList = (page: Page) =>
  page.getByRole('region', { name: 'Labels' }).getByRole('listitem');

test('keyboard only: create a label, then rename it, and it survives a reload', async ({
  page,
}) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'New label' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New label' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Research');
  // Tab past the optional description to the colour group, then pick Green with the arrow keys.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: 'Description' })).toBeFocused();
  // Past the group, which stays at No group.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('combobox', { name: 'Group' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('radio', { name: 'Grey' })).toBeFocused();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('radio', { name: 'Green' })).toBeChecked();
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(labelList(page)).toHaveText([
    /Copy\s*Blue/,
    /Design\s*Purple/,
    /Launch blocker\s*Red/,
    /Research\s*Green/,
  ]);
  await expect(page.getByRole('status')).toHaveText('Created the label Research.');

  await page.getByRole('button', { name: 'Actions for Research' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('dialog', { name: 'Edit the label Research' });
  await expect(edit.getByRole('textbox', { name: 'Name' })).toHaveValue('Research');
  await edit.getByRole('textbox', { name: 'Name' }).fill('User research');
  await page.keyboard.press('Enter');
  await expect(edit).toBeHidden();
  await expect(page.getByRole('button', { name: 'Actions for User research' })).toBeFocused();

  await page.reload();
  await expect(labelList(page).last()).toHaveText(/User research\s*Green/);
});

test('keyboard only: put a new label in a group, and the list nests it', async ({ page }) => {
  await openSettings(page);
  for (const [name, group] of [
    ['Platform', ''],
    ['iOS', 'Platform'],
  ] as const) {
    await page.getByRole('button', { name: 'New label' }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'New label' });
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.type(name);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const select = dialog.getByRole('combobox', { name: 'Group' });
    await expect(select).toBeFocused();
    if (group) {
      await page.keyboard.type(group.slice(0, 3));
      await expect(select).toHaveValue(/.+/);
      await expect(select.locator('option:checked')).toHaveText(group);
    }
    await dialog.getByRole('textbox', { name: 'Name' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  }
  const children = page.getByRole('list', { name: 'Labels in Platform' });
  await expect(children.getByRole('listitem')).toHaveText([/iOS\s*Grey/]);
  await expectNoAxeViolations(page);

  // A group with labels in it can't go into another group.
  await page.getByRole('button', { name: 'Actions for Platform' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit the label Platform' });
  await expect(edit.getByRole('combobox', { name: 'Group' })).toBeDisabled();
  await expectNoAxeViolations(page);
});

test('delete a label after confirming, and items lose it', async ({ page }) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'Actions for Design' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete the label Design?' });
  await expect(confirm.getByRole('button', { name: 'Keep label' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete label' }).click();
  await expect(labelList(page)).toHaveText([/Copy/, /Launch blocker/]);
  await expect(page.getByRole('button', { name: 'Actions for Launch blocker' })).toBeFocused();

  await backToProject(page);
  await expect(itemRow(page, 'Pick the hero illustration')).not.toContainText('Design');
});

test('keyboard only: rename the project, and the new name shows everywhere', async ({ page }) => {
  await openSettings(page);
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.focus();
  await name.fill('Marketing site');
  await page.keyboard.press('Enter');
  await expect(
    page
      .getByRole('navigation', { name: 'Breadcrumb' })
      .getByRole('link', { name: 'Marketing site' }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Saved the project name Marketing site.');
  await expect(page).toHaveTitle('Settings · Marketing site · Meadowboard');
  // A phone shows the last two crumbs, so the project's own page comes first.
  await backToProject(page, 'Marketing site');
  await backToProject(page, 'Projects');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  await expect(page.getByRole('main').getByRole('link', { name: /Marketing site/ })).toBeVisible();
});

test('keyboard only: archive and restore the project', async ({ page }) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'Archive project' }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Archive Website?' });
  await expect(confirm.getByRole('button', { name: 'Keep active' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');

  await expect(confirm).toBeHidden();
  await expect(page.getByRole('button', { name: 'Restore project' })).toBeFocused();
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  // The project offers no New item (on a phone the bar's New item asks for another project).
  await expect(page.getByRole('main').getByRole('button', { name: 'New item' })).toHaveCount(0);

  await page.goto('/projects');
  await expect(page.getByRole('link', { name: /Website/ })).toBeHidden();
  await page.getByText('Archived projects (1)').click();
  await page.getByRole('link', { name: /Website/ }).click();
  await openSettingsFromMenu(page);
  await page.getByRole('button', { name: 'Restore project' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Archive project' })).toBeFocused();
  await expect(page.getByText('Archived', { exact: true })).toBeHidden();
  await backToProject(page);
  await expect(page.getByRole('button', { name: 'New item' })).toBeVisible();
});

test('no horizontal page scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openSettings(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const theme of THEMES) {
  test(`settings have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openSettings(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Actions for Copy' }).click();
    await expect(page.getByRole('menu', { name: 'Actions for Copy' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('an archived project offers no changes on the board or item page', async ({ page }) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page
    .getByRole('dialog', { name: 'Archive Website?' })
    .getByRole('button', { name: 'Archive project' })
    .click();
  await expect(page.getByRole('button', { name: 'Restore project' })).toBeVisible();

  await backToProject(page);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3, name: 'Register the domain' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Move / })).toHaveCount(0);

  await page.getByRole('link', { name: 'Register the domain' }).click();
  await expect(page.getByText("This item's project is archived")).toBeVisible();
  await expect(propertyButton(page, 'Status')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save description' })).toHaveCount(0);
  await page.getByRole('button', { name: 'More item actions' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Copy reference',
    'Copy branch name',
    'Copy link',
  ]);
  await page.keyboard.press('Escape');
  await expectNoAxeViolations(page);
});

test('keyboard only: set and clear the item limit of a status', async ({ page }) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'Actions for In review' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit the status In review' });
  const limit = dialog.getByRole('textbox', { name: 'Item limit' });
  await limit.focus();
  await page.keyboard.type('1000');
  await page.keyboard.press('Enter');
  await expect(limit).toBeFocused();
  await expect(dialog).toContainText('Enter a whole number from 1 to 999, or leave it empty.');
  await expectNoAxeViolations(page);

  await limit.fill('3');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Saved the status In review.');
  const row = page.getByRole('listitem').filter({ hasText: 'In review' });
  await expect(row).toContainText('Limit 3 items');

  await page.getByRole('button', { name: 'Actions for In review' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(limit).toHaveValue('3');
  await limit.fill('');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(row).not.toContainText('Limit');
});

test('keyboard only: reorder and delete statuses, and the board follows', async ({ page }) => {
  await openSettings(page);
  const actions = page.getByRole('button', { name: 'Actions for In review' });
  await actions.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Actions for In review' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Edit', 'Move up', 'Move down', 'Delete']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(actions).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Moved In review to position 3 of 5.');

  await backToProject(page);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
    /^Backlog/,
    /^To do/,
    /^In review/,
    /^In progress/,
    /^Done/,
  ]);

  await openSettingsFromMenu(page);
  await page.getByRole('button', { name: 'Actions for In progress' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete the status In progress?' });
  const replacement = confirm.getByRole('combobox', { name: 'Move its items to' });
  await expect(replacement).toBeFocused();
  await expect(replacement).toHaveValue(/.+/);
  await replacement.selectOption({ label: 'Done' });
  await confirm.getByRole('button', { name: 'Delete status' }).click();

  await backToProject(page);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
    /^Backlog/,
    /^To do/,
    /^In review/,
    /^Done\s*2 items/,
  ]);
});

test('keyboard only: create a cycle, put an item in it, then delete the cycle', async ({
  page,
}) => {
  await openSettings(page);
  const cycles = page.getByRole('region', { name: 'Cycles' });
  await expect(cycles.getByText('This project has no cycles yet.')).toBeVisible();
  await cycles.getByRole('button', { name: 'New cycle' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New cycle' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Launch sprint');
  await dialog.getByLabel('Starts on').fill('2026-12-07');
  await dialog.getByLabel('Ends on').fill('2026-12-06');
  await dialog.getByLabel('Ends on').press('Enter');
  await expect(dialog.getByLabel('Ends on')).toBeFocused();
  await expect(dialog.getByLabel('Ends on')).toHaveAccessibleDescription(
    "The cycle includes this day. The end date can't be before the start date.",
  );
  await dialog.getByLabel('Ends on').fill('2026-12-20');
  await dialog.getByLabel('Ends on').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Created cycle Launch sprint.');
  await expect(cycles.getByRole('listitem')).toHaveText([/Launch sprint\s+Dec 7 – 20, 2026/]);

  await page.goto('/projects/WEB');
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click();
  // The list has a Cycle filter too, so wait for the item page.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
  await pickProperty(page, 'Cycle', 'Launch sprint');
  await expect(page.getByRole('status')).toHaveText('Cycle set to Launch sprint.');
  await page.reload();
  await expect(propertyButton(page, 'Cycle')).toHaveAccessibleName(/^Cycle\s+Launch sprint$/);

  await page.goto('/projects/WEB/settings');
  const cycleLink = cycles.getByRole('link', { name: 'Launch sprint' });
  await expect(cycleLink).toHaveAccessibleDescription('Dec 7 – 20, 2026 1 open item, none done');
  await cycleLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\?cycle=/);
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);

  await page.goto('/projects/WEB/settings');
  await cycles.getByRole('button', { name: 'Actions for Launch sprint' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Delete cycle “Launch sprint”?' });
  await expect(confirm.getByRole('button', { name: 'Keep cycle' })).toBeFocused();
  await expectNoAxeViolations(page);
  await confirm.getByRole('button', { name: 'Delete cycle' }).focus();
  await page.keyboard.press('Enter');
  await expect(cycles.getByText('This project has no cycles yet.')).toBeVisible();
  await expect(cycles.getByRole('button', { name: 'New cycle' })).toBeFocused();

  await page.goto('/projects/WEB');
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click();
  await expect(propertyButton(page, 'Cycle')).toHaveAccessibleName(/^Cycle\s+No cycle$/);
});

test('the new cycle dialog has no axe violations', async ({ page }) => {
  await openSettings(page);
  await page.getByRole('button', { name: 'New cycle' }).click();
  await expect(page.getByRole('dialog', { name: 'New cycle' })).toBeVisible();
  await expectNoAxeViolations(page);
});

test('keyboard only: move the project into a team, and it survives a reload', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE,
    { kind: 'team', record: { id: 't1', key: 'WEB', name: 'Web', member_actor_ids: [] } },
  ]);
  await page.goto('/projects/WEB/settings');
  const team = page.getByRole('combobox', { name: 'Team' });
  await expect(team).toHaveValue('');
  await team.focus();
  await team.selectOption({ label: 'Web' });
  await expect(page.getByRole('status')).toHaveText('Moved Website to the team Web.');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Team' })).toHaveValue('t1');
});

test('keyboard only: make the project private, and it survives a reload', async ({ page }) => {
  await openSettings(page);
  const visibility = page.getByRole('group', { name: 'Who can see this project' });
  await visibility.getByRole('radio', { name: 'Everyone in the workspace' }).focus();
  await page.keyboard.press('ArrowDown');
  const membersOnly = visibility.getByRole('radio', { name: 'Members only' });
  await expect(membersOnly).toBeChecked();
  await expect(page.getByRole('status')).toHaveText('Only members can now see Website.');
  await expectNoAxeViolations(page);
  await page.reload();
  await expect(
    page.getByRole('group', { name: 'Who can see this project' }).getByRole('radio', {
      name: 'Members only',
    }),
  ).toBeChecked();
});

test('each visibility option is at least 24 by 24 pixels', async ({ page }) => {
  await openSettings(page);
  const radios = page.getByRole('group', { name: 'Who can see this project' }).getByRole('radio');
  await expect(radios).toHaveCount(3);
  for (const radio of await radios.all()) {
    const box = (await radio.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(24);
  }
});

test('keyboard only: jump to a section from the settings navigation', async ({ page }) => {
  await openSettings(page);
  const nav = page.getByRole('navigation', { name: 'Settings sections' });
  await expect(nav.getByRole('link')).toHaveText([
    'Project details',
    'Access',
    'Statuses',
    'Labels',
    'Templates',
    'Fields',
    'Cycles',
    'Automations',
    'Import items',
    'Archive',
  ]);
  await expect(nav.getByRole('link', { name: 'Project details' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  await nav.getByRole('link', { name: 'Statuses' }).focus();
  await page.keyboard.press('Enter');
  await expect(nav.getByRole('link', { name: 'Statuses' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  await expect(page.getByRole('heading', { level: 2, name: 'Statuses' })).toBeInViewport();
  // Focus moved to the section, so Tab goes on inside it.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'New status' })).toBeFocused();
  await expectNoAxeViolations(page);
});
