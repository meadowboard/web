import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  itemList,
  itemRow,
  openApp,
  pickProperty,
  propertyButton,
  SAMPLE_WORKSPACE,
  seedLocalData,
  showAllProperties,
  THEMES,
} from './fixtures.ts';

/** Opens the item's More menu and chooses an entry with the keyboard. */
async function chooseMore(page: Page, name: string) {
  const trigger = page.getByRole('button', { name: 'More item actions' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const entry = page.getByRole('menuitem', { name });
  await entry.focus();
  await page.keyboard.press('Enter');
  return trigger;
}

async function openItem(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
}

test('keyboard only: rename an item and change its status and priority', async ({ page }) => {
  await openItem(page);
  const edit = page.getByRole('heading', { level: 1 }).getByRole('button');
  await expect(edit).toHaveAccessibleName('Pick the hero illustration');
  await expect(edit).toHaveAccessibleDescription('Edit title');
  await edit.focus();
  await page.keyboard.press('Enter');
  const title = page.getByRole('textbox', { name: 'Title' });
  await expect(title).toBeFocused();
  await title.fill('Pick the hero photo');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pick the hero photo');
  await expect(page.getByRole('status')).toHaveText('Title saved.');
  // Focus goes back to the title, now as text again.
  await expect(edit).toBeFocused();

  await pickProperty(page, 'Status', 'In progress');
  await expect(page.getByRole('status')).toHaveText('Status set to In progress.');
  // Choosing returns focus to the value button, which now names the new value.
  await expect(propertyButton(page, 'Status')).toBeFocused();
  await expect(propertyButton(page, 'Status')).toHaveAccessibleName(/^Status\s+In progress$/);
  await pickProperty(page, 'Priority', 'Urgent');
  await expect(page.getByRole('status')).toHaveText('Priority set to Urgent.');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pick the hero photo');
  await expect(propertyButton(page, 'Status')).toHaveAccessibleName(/^Status\s+In progress$/);
  await expect(propertyButton(page, 'Priority')).toHaveAccessibleName(/^Priority\s+Urgent$/);
});

test('the title is edited where it is read, and long titles wrap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openItem(page);
  const heading = page.getByRole('heading', { level: 1 });
  const text = heading.getByRole('button');
  const atRest = (await text.boundingBox())!;
  await text.click();
  // The field takes the text's place without moving it.
  const title = heading.getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('Pick the hero illustration');
  const editing = (await title.boundingBox())!;
  expect(Math.abs(editing.x - atRest.x)).toBeLessThan(1);
  expect(Math.abs(editing.y - atRest.y)).toBeLessThan(1);
  const oneLine = editing.height;

  await title.fill(
    'Pick the hero illustration for the spring launch page, its social image and the printed flyer for the shop window',
  );
  expect((await title.boundingBox())!.height).toBeGreaterThan(oneLine * 1.5);
  // Enter saves; a title never gets a line break.
  await title.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Title saved.');
  await expect(title).toHaveCount(0);
  expect((await text.boundingBox())!.height).toBeGreaterThan(oneLine * 1.5);
  await expect(heading).toHaveText(
    'Pick the hero illustration for the spring launch page, its social image and the printed flyer for the shop window',
  );
});

test('keyboard only: add and remove labels, shown in the list', async ({ page }) => {
  await openItem(page);
  // L opens the label picker; Enter toggles the active label and the picker stays open.
  await page.keyboard.press('l');
  const filter = page.getByRole('combobox', { name: 'Labels' });
  await expect(filter).toBeFocused();
  // Only the picker's own options: the properties hold native selects with options too.
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(3);
  await filter.fill('Launch');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { name: 'Launch blocker' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // The picker has a status of its own (for "No matches"), so read the page's announcer.
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Added label Launch blocker.');
  await filter.fill('Design');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { name: 'Design' })).toHaveAttribute(
    'aria-selected',
    'false',
  );
  await page.keyboard.press('Escape');
  await expect(propertyButton(page, 'Labels')).toBeFocused();
  await expect(propertyButton(page, 'Labels')).toHaveAccessibleName(/Launch blocker/);

  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Website' })
    .click();
  const row = itemRow(page, 'Pick the hero illustration');
  // Labels are left out of rows on narrow screens, but stay in the row's text.
  await expect(row.locator('.labels li')).toHaveText(['Launch blocker']);
});

test('fields tell on-screen keyboards how to capitalise and what Enter does', async ({ page }) => {
  await openItem(page);
  await page.keyboard.press('e');
  const title = page.getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveAttribute('autocapitalize', 'sentences');
  await expect(title).toHaveAttribute('enterkeyhint', 'done');
  await page.keyboard.press('Escape');
  const comment = page
    .getByRole('region', { name: 'Comments' })
    .getByRole('textbox', { name: 'Add a comment' });
  await expect(comment).toHaveAttribute('autocapitalize', 'sentences');

  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'New item' }).click();
  const newTitle = page
    .getByRole('dialog', { name: 'New item in Website' })
    .getByRole('textbox', { name: 'Title' });
  await expect(newTitle).toHaveAttribute('autocapitalize', 'sentences');
  await expect(newTitle).toHaveAttribute('enterkeyhint', 'done');
  await page.keyboard.press('Escape');

  await page.goto('/search');
  await expect(page.getByRole('searchbox', { name: 'Search everything' })).toHaveAttribute(
    'enterkeyhint',
    'search',
  );
});

test('keyboard only: copy the branch name of an item', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openItem(page);
  const more = page.getByRole('button', { name: 'More item actions' });
  await more.focus();
  await page.keyboard.press('Enter');
  const entry = page.getByRole('menuitem', { name: 'Copy branch name' });
  await expect(entry).toBeVisible();
  await expectNoAxeViolations(page);
  while (!(await entry.evaluate((el) => el === document.activeElement)))
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText(
    /^Copied web-\d+-pick-the-hero-illustration\.$/,
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^web-\d+-pick-the-hero-illustration$/,
  );
});

test('keyboard only: read and add comments', async ({ page }) => {
  await openItem(page);
  const comments = page.getByRole('region', { name: 'Comments' });
  await expect(comments.getByRole('article')).toHaveCount(2);
  await expect(comments.getByRole('article').nth(1)).toContainText('Triage bot');
  await expect(comments.getByRole('article').nth(1)).toContainText('Agent');

  const field = comments.getByRole('textbox', { name: 'Add a comment' });
  await field.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription('Write a comment first. Ctrl+Enter to send');

  await field.fill('Going with the second one.');
  await comments.getByRole('button', { name: 'Add comment' }).focus();
  await page.keyboard.press('Enter');
  await expect(comments.getByRole('article')).toHaveCount(3);
  await expect(comments.getByRole('article').last()).toContainText('Going with the second one.');
  await expect(page.getByRole('status')).toHaveText('Comment added.');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Comments' }).getByRole('article')).toHaveCount(3);
});

test('an unsent comment is still there after a reload, and gone once sent', async ({ page }) => {
  await openItem(page);
  const field = () =>
    page.getByRole('region', { name: 'Comments' }).getByRole('textbox', { name: 'Add a comment' });
  await field().fill('Half a thought');
  await page.reload();
  await expect(field()).toHaveValue('Half a thought');
  await field().focus();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('status')).toHaveText('Comment added.');
  await page.reload();
  await expect(field()).toHaveValue('');
});

test('keyboard only: edit and delete your own comment', async ({ page }) => {
  await openItem(page);
  const comments = page.getByRole('region', { name: 'Comments' });
  await expect(comments.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await comments.getByRole('textbox', { name: 'Add a comment' }).fill('First tkae');
  await comments.getByRole('button', { name: 'Add comment' }).click();
  const mine = comments.getByRole('article').last();

  const edit = mine.getByRole('button', { name: 'Edit' });
  await edit.focus();
  await page.keyboard.press('Enter');
  const field = mine.getByRole('textbox', { name: 'Edit comment' });
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();

  await page.keyboard.press('Enter');
  await field.fill('First take');
  await expectNoAxeViolations(page);
  await mine.getByRole('button', { name: 'Save comment' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Comment updated.');
  await expect(mine).toContainText('First take');
  await expect(mine).toContainText('Edited');
  await expect(edit).toBeFocused();

  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete this comment?' });
  await expect(dialog.getByRole('button', { name: 'Keep comment' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Comment deleted.');
  await expect(comments.getByRole('article')).toHaveCount(2);
  await expect(comments.getByRole('textbox', { name: 'Add a comment' })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Comments' }).getByRole('article')).toHaveCount(2);
});

test('keyboard only: plan start and due days and an estimate', async ({ page }) => {
  await openItem(page);
  await showAllProperties(page);
  const start = page.getByLabel('Start', { exact: true });
  const due = page.getByLabel('Due', { exact: true });
  await start.focus();
  await page.keyboard.type('12072026');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Starts Dec 7, 2026.');
  await due.focus();
  await page.keyboard.type('12012026');
  await page.keyboard.press('Enter');
  await expect(page.getByText("The due date can't be before the start date.")).toBeVisible();
  await expect(due).toHaveAttribute('aria-invalid', 'true');
  // Back from the year to the month part of the date, then type it again.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('12182026');
  // Without Enter, the day is saved once typing pauses.
  await expect(page.getByRole('status')).toHaveText('Due Dec 18, 2026.');
  await expect(due).not.toHaveAttribute('aria-invalid');
  const estimate = page.getByRole('spinbutton', { name: 'Estimate' });
  await estimate.focus();
  await page.keyboard.type('5');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('status')).toHaveText('Estimate set to 5.');

  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
  await showAllProperties(page);
  await expect(start).toHaveValue('2026-12-07');
  await expect(due).toHaveValue('2026-12-18');
  await expect(estimate).toHaveValue('5');
});

test('keyboard only: quick dates set today, tomorrow or next week, or clear the day', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T10:00:00'));
  await openItem(page);
  await showAllProperties(page);
  const due = page.getByLabel('Due', { exact: true });
  const quick = page.getByRole('button', { name: 'Quick dates for Due' });
  await quick.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Tomorrow' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Due Dec 12, 2026.');
  await expect(due).toHaveValue('2026-12-12');
  await expect(quick).toBeFocused();

  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Next week' }).focus();
  await page.keyboard.press('Enter');
  await expect(due).toHaveValue('2026-12-18');

  const start = page.getByRole('button', { name: 'Quick dates for Start' });
  await start.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Today' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Start', { exact: true })).toHaveValue('2026-12-11');

  await quick.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'No date' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Due date removed.');
  await expect(due).toHaveValue('');
});

test('keyboard only: make an item repeat once it has a due date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-11T10:00:00'));
  await openItem(page);
  await showAllProperties(page);
  const repeat = page.getByRole('combobox', { name: 'Repeat' });
  await expect(repeat).toBeDisabled();
  await expect(repeat).toHaveAccessibleDescription(
    'Set a due date first: the item repeats from it.',
  );

  const quick = page.getByRole('button', { name: 'Quick dates for Due' });
  await quick.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Next week' }).focus();
  await page.keyboard.press('Enter');
  await expect(repeat).toBeEnabled();

  await repeat.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(repeat).toHaveValue('weekly');
  await expect(page.getByRole('status')).toHaveText('Repeats every week.');
  const interval = page.getByRole('spinbutton', { name: 'Weeks between repeats' });
  await page.keyboard.press('Tab');
  await expect(interval).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('2');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('status')).toHaveText('Repeats every 2 weeks.');
  await expectNoAxeViolations(page);

  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
  await showAllProperties(page);
  await expect(repeat).toHaveValue('weekly');
  await expect(interval).toHaveValue('2');

  // Clearing the due date stops the schedule.
  await quick.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'No date' }).focus();
  await page.keyboard.press('Enter');
  await expect(repeat).toHaveValue('');
  await expect(repeat).toBeDisabled();
  await expect(interval).toBeHidden();
});

test('keyboard only: assign an agent, then unassign', async ({ page }) => {
  await openItem(page);
  await expect(propertyButton(page, 'Assignee')).toHaveAccessibleName(/^Assignee\s+Unassigned$/);
  await pickProperty(page, 'Assignee', 'Triage bot');
  await expect(page.getByRole('status')).toHaveText('Assigned to Triage bot.');
  await page.reload();
  await expect(propertyButton(page, 'Assignee')).toHaveAccessibleName(/^Assignee\s+Triage bot$/);
  await pickProperty(page, 'Assignee', 'Unassigned');
  await expect(page.getByRole('status')).toHaveText('Unassigned.');
});

test('keyboard only: delete an item after confirming', async ({ page }) => {
  await openItem(page);
  const more = await chooseMore(page, 'Delete item');
  const dialog = page.getByRole('dialog', { name: 'Delete “Pick the hero illustration”?' });
  await expect(dialog.getByRole('button', { name: 'Keep item' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();

  await chooseMore(page, 'Delete item');
  await dialog.getByRole('button', { name: 'Delete item' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Deleted Pick the hero illustration.');
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveCount(0);
  await page.reload();
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveCount(0);
});

test('the delete confirmation has no axe violations', async ({ page }) => {
  await openItem(page);
  await chooseMore(page, 'Delete item');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectNoAxeViolations(page);
});

test('an empty title is refused with an error on the field', async ({ page }) => {
  await openItem(page);
  await page.keyboard.press('e');
  await page.getByRole('textbox', { name: 'Title' }).fill('');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveAccessibleDescription(
    'Enter a title.',
  );
});

test('the board links to items, and the breadcrumb leads back', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/board');
  await page.getByRole('link', { name: 'Register the domain' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Register the domain' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Website' })
    .click();
  await expect(itemList(page)).toBeVisible();
});

test('no horizontal page scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openItem(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const theme of THEMES) {
  test(`the item page has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openItem(page);
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: link items, follow the link, and remove it', async ({ page }) => {
  await openItem(page);
  // With no links the section is only its Add link button: no heading, no region.
  const links = page.locator('section.links');
  await expect(links.getByRole('heading')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Links' })).toHaveCount(0);
  await expect(links.getByRole('combobox', { name: 'Relation' })).toHaveCount(0);

  // The form is folded behind Add link, which opens it and moves focus into it.
  await links.getByRole('button', { name: 'Add link' }).focus();
  await page.keyboard.press('Enter');
  const relation = links.getByRole('combobox', { name: 'Relation' });
  await expect(relation).toBeFocused();
  await relation.selectOption('blocked_by');
  await page.keyboard.press('Tab');
  await expect(links.getByRole('combobox', { name: 'Item' })).toBeFocused();
  await page.keyboard.type('web-4');
  await page.keyboard.press('Enter');

  await expect(links.getByRole('heading', { level: 3 })).toHaveText(['Blocked by']);
  await expect(page.getByRole('status')).toHaveText('Linked: Blocked by Register the domain.');

  await links.getByRole('link', { name: 'Register the domain' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Register the domain' })).toBeFocused();
  const otherLinks = page.locator('section.links');
  await expect(otherLinks.getByRole('heading', { level: 3 })).toHaveText(['Blocks']);
  await expect(otherLinks.getByRole('link', { name: 'Pick the hero illustration' })).toBeVisible();

  const remove = otherLinks.getByRole('button', { name: 'Remove link Pick the hero illustration' });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(otherLinks.getByText('No linked items.')).toBeVisible();
  await expect(otherLinks.getByRole('combobox', { name: 'Item' })).toBeFocused();
  await expectNoAxeViolations(page);
});

test('keyboard only: find the item to link by its title', async ({ page }) => {
  await openItem(page);
  const links = page.locator('section.links');
  await links.getByRole('button', { name: 'Add link' }).focus();
  await page.keyboard.press('Enter');
  const field = links.getByRole('combobox', { name: 'Item' });
  await field.focus();
  await page.keyboard.type('domain');
  await expect(links.getByRole('listbox').getByRole('option')).toHaveText([
    'WEB-4 Register the domain',
  ]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('WEB-4');
  await expect(field).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(links.getByRole('link', { name: 'Register the domain' })).toBeVisible();
  await expect(field).toHaveValue('');
});

test('keyboard only: attach a link to a file, then remove it', async ({ page }) => {
  await openItem(page);
  const attachments = page.locator('section.attachments');
  await expect(attachments.getByRole('heading')).toHaveCount(0);

  const start = attachments.getByRole('button', { name: 'Add attachment' });
  await start.focus();
  await page.keyboard.press('Enter');
  const url = attachments.getByRole('textbox', { name: 'Link to the file' });
  await expect(url).toBeFocused();
  await page.keyboard.type('http://files.example/hero.png');
  await page.keyboard.press('Enter');
  await expect(url).toBeFocused();
  await expect(url).toHaveAccessibleDescription(/Enter a full address that starts with https/);

  await url.fill('');
  await page.keyboard.type('https://files.example/art/hero-v2.png');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Hero, second draft');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Attached Hero, second draft.');
  const link = attachments.getByRole('link', { name: 'Hero, second draft' });
  await expect(link).toHaveAttribute('href', 'https://files.example/art/hero-v2.png');
  await expect(url).toHaveValue('');

  const remove = attachments.getByRole('button', { name: 'Remove attachment Hero, second draft' });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(attachments.getByText('No attachments.')).toBeVisible();
  await expect(url).toBeFocused();
  await expectNoAxeViolations(page);

  await attachments.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(url).toBeHidden();
  await expect(start).toBeFocused();
});

test('keyboard only: write, preview and save a Markdown description; comments render Markdown', async ({
  page,
}) => {
  await openItem(page);
  const region = page.getByRole('region', { name: 'Description' });
  await page.keyboard.press('Control+Shift+E');
  const description = page.getByRole('textbox', { name: 'Description' });
  await expect(description).toBeFocused();
  await description.fill(
    '# Goals\n\n- [x] Pick a style\n- [ ] Draw it\n\n| Size | Use |\n| - | - |\n| 2x | Retina |\n\n<script>alert(1)</script> [bad](javascript:alert(1))',
  );
  const tabs = page.getByRole('tablist', { name: 'Description' });
  await tabs.getByRole('tab', { name: 'Write' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
  const preview = page.getByRole('tabpanel', { name: 'Preview' });
  await expect(preview.getByRole('heading', { level: 3, name: 'Goals' })).toBeVisible();
  await expect(preview.getByRole('checkbox', { name: 'Pick a style' })).toBeChecked();
  await expect(preview.getByRole('checkbox', { name: 'Draw it' })).not.toBeChecked();
  await expect(preview.getByRole('cell', { name: 'Retina' })).toBeVisible();
  await expect(preview).toContainText('<script>alert(1)</script>');
  await expect(preview.getByRole('link')).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.keyboard.press('ArrowLeft');
  await expect(description).toBeVisible();
  await description.focus();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('status')).toHaveText('Description saved.');
  await expect(description).toHaveCount(0);
  // Saved, the description is read as rendered Markdown, and focus is on its Edit button.
  await expect(region.getByRole('heading', { level: 3, name: 'Goals' })).toBeVisible();
  await expect(region.getByRole('button', { name: 'Edit description' })).toBeFocused();

  const comments = page.getByRole('region', { name: 'Comments' });
  await comments
    .getByRole('textbox', { name: 'Add a comment' })
    .fill('See **the guide** at https://example.com/guide');
  await comments.getByRole('button', { name: 'Add comment' }).click();
  await expect(comments.locator('strong', { hasText: 'the guide' })).toBeVisible();
  await expect(comments.getByRole('link', { name: 'https://example.com/guide' })).toHaveAttribute(
    'href',
    'https://example.com/guide',
  );
});

test('keyboard only: duplicate an item', async ({ page }) => {
  await openItem(page);
  await chooseMore(page, 'Duplicate…');
  const dialog = page.getByRole('dialog', { name: 'Copy of Pick the hero illustration' });
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Pick the hero illustration');
  await page.keyboard.press('End');
  await page.keyboard.type(' (dark theme)');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText(
    'Created Pick the hero illustration (dark theme).',
  );
  await page.goto('/projects/WEB');
  await expect(itemRow(page, 'Pick the hero illustration (dark theme)')).toHaveCount(1);
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveCount(1);
});

test('keyboard only: move an item to another project', async ({ page }) => {
  await openItem(page);
  await chooseMore(page, 'Move to project');
  const dialog = page.getByRole('dialog', {
    name: 'Move “Pick the hero illustration” to another project',
  });
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);
  const project = dialog.getByRole('combobox', { name: 'Project' });
  await project.focus();
  await expect(project.locator('option:checked')).toHaveText('API gateway');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Move item' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/API\/items\//);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to API gateway.',
  );
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'API gateway' }),
  ).toBeVisible();
  await page.goto('/projects/WEB');
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveCount(0);
});

test('keyboard only: set a parent, see the sub-item there, and remove the parent', async ({
  page,
}) => {
  await openItem(page);
  const hierarchy = page.locator('section.hierarchy');
  await expect(hierarchy.getByRole('textbox', { name: 'Parent item' })).toHaveCount(0);
  // The form is folded behind Set parent, which opens it and moves focus into it.
  await hierarchy.getByRole('button', { name: 'Set parent' }).focus();
  await page.keyboard.press('Enter');
  const field = hierarchy.getByRole('textbox', { name: 'Parent item' });
  await expect(field).toBeFocused();
  await page.keyboard.type('WEB-2');
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(
    "An item of this project, such as WEB-12. An item can't be its own parent or sit under one of its sub-items.",
  );
  await field.fill('web-4');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Parent set to Register the domain.');
  const remove = hierarchy.getByRole('button', { name: 'Remove parent Register the domain' });
  await expect(remove).toBeFocused();

  await hierarchy.getByRole('link', { name: 'Register the domain' }).click();
  const parentPage = page.locator('section.hierarchy');
  await expect(parentPage.getByRole('listitem')).toHaveText([/WEB-2\s+Pick the hero illustration/]);
  await parentPage.getByRole('link', { name: 'Pick the hero illustration' }).click();
  await page.reload();
  const again = page.locator('section.hierarchy');
  await again.getByRole('button', { name: 'Remove parent Register the domain' }).focus();
  await page.keyboard.press('Enter');
  await expect(again.getByRole('button', { name: 'Set parent' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Removed parent Register the domain.');
  await expectNoAxeViolations(page);
});

test('the item page says when the item was created and last changed', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE.map((row) =>
      row.kind === 'item' && row.record.id === 'i2'
        ? {
            ...row,
            record: {
              ...row.record,
              created_at: '2026-11-30T09:00:00Z',
              updated_at: '2026-12-01T15:30:00Z',
            },
          }
        : row,
    ),
  ]);
  await page.goto('/projects/WEB');
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click();
  await showAllProperties(page);
  const history = page.locator('.history');
  await expect(history.getByRole('term')).toHaveText(['Created', 'Last changed']);
  await expect(history.getByRole('definition').first()).toContainText('Nov 30, 2026');
  await expect(page.locator('.byline')).toContainText(/Created .+ ago/);
  await expectNoAxeViolations(page);
});

test('keyboard only: step to the next and previous item', async ({ page }) => {
  await openItem(page);
  const pager = page.getByRole('navigation', { name: 'Previous and next item' });
  await expect(pager.locator('.position')).toHaveText(/^\d+ of \d+$/);
  const next = pager.getByRole('link', { name: /^Next item: / });
  const nextTitle = (await next.getAttribute('aria-label'))!.replace(/^Next item: \S+ /, '');
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: nextTitle })).toBeFocused();
  await expectNoAxeViolations(page);
  await pager.getByRole('link', { name: /^Previous item: / }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
});

test('keyboard only: E edits the title', async ({ page }) => {
  await openItem(page);
  await page.keyboard.press('e');
  const title = page.getByRole('textbox', { name: 'Title' });
  await expect(title).toBeFocused();
  await page.keyboard.type(' now');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration now' }),
  ).toBeAttached();
});

test('keyboard only: D goes to the due date, on a phone too', async ({ page }) => {
  await openItem(page);
  await page.keyboard.press('d');
  await expect(page.getByLabel('Due', { exact: true })).toBeFocused();
});

test('keyboard only: Shift+C opens the cycle picker and Shift+M the move', async ({ page }) => {
  await openItem(page);
  await page.keyboard.press('Shift+C');
  const cycle = page.getByRole('combobox', { name: 'Cycle' });
  await expect(cycle).toBeFocused();
  await expect(page.getByRole('option', { name: 'No cycle' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(propertyButton(page, 'Cycle')).toBeFocused();
  // No new item: Shift+C is not C.
  await expect(page.getByRole('dialog', { name: /^New item/ })).toHaveCount(0);

  await page.getByRole('heading', { level: 1 }).focus();
  await page.keyboard.press('Shift+M');
  const dialog = page.getByRole('dialog', {
    name: 'Move “Pick the hero illustration” to another project',
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('keyboard only: M moves to the new comment field', async ({ page }) => {
  await openItem(page);
  await page.keyboard.press('m');
  await expect(page.getByRole('textbox', { name: 'Add a comment' })).toBeFocused();
});

test('keyboard only: Ctrl+Enter sends a comment from a field that grows', async ({ page }) => {
  await openItem(page);
  const field = page.getByRole('textbox', { name: 'Add a comment' });
  await expect(field).toHaveAccessibleDescription(/\+Enter to send/);
  const oneLine = (await field.boundingBox())!.height;
  await field.focus();
  await page.keyboard.type('First line');
  for (const line of ['Second line', 'Third line', 'Fourth line']) {
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type(line);
  }
  await expect.poll(async () => (await field.boundingBox())!.height).toBeGreaterThan(oneLine * 1.5);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByRole('status')).toHaveText('Comment added.');
  await expect(field).toHaveValue('');
  await expect(page.getByText('Fourth line')).toBeVisible();
  await expectNoAxeViolations(page);
});

test('keyboard only: J and K step through the items', async ({ page }) => {
  await openItem(page);
  const pager = page.getByRole('navigation', { name: 'Previous and next item' });
  const nextTitle = (await pager
    .getByRole('link', { name: /^Next item: / })
    .getAttribute('aria-label'))!.replace(/^Next item: \S+ /, '');
  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { level: 1, name: nextTitle })).toBeFocused();
  await page.keyboard.press('k');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeFocused();
});

test('keyboard only: create a sub-item from the item page', async ({ page }) => {
  await openItem(page);
  const hierarchy = page.locator('section.hierarchy');
  const trigger = hierarchy.getByRole('button', { name: 'New sub-item' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New sub-item of Pick the hero illustration' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.type('Shortlist three illustrators');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Created Shortlist three illustrators.');
  await expect(hierarchy.getByRole('link', { name: 'Shortlist three illustrators' })).toBeVisible();
  await page.reload();
  await expect(
    page.locator('section.hierarchy').getByRole('link', { name: 'Shortlist three illustrators' }),
  ).toBeVisible();
});

test('the sub-items show how many are done', async ({ page }) => {
  await openItem(page);
  const hierarchy = page.locator('section.hierarchy');
  await hierarchy.getByRole('button', { name: 'New sub-item' }).click();
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Title' })
    .fill('Brief the illustrator');
  await page.getByRole('dialog').getByRole('combobox', { name: 'Status' }).selectOption({
    label: 'Done',
  });
  await page.getByRole('button', { name: 'Create item' }).click();
  await hierarchy.getByRole('button', { name: 'New sub-item' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Title' }).fill('Review sketches');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(hierarchy).toContainText('1 of 2 done');
  await expectNoAxeViolations(page);
});

test('keyboard only: make an item confidential and put it under embargo', async ({ page }) => {
  await openItem(page);
  await pickProperty(page, 'Visibility', 'Confidential');
  await expect(page.getByRole('status')).toHaveText('The item is now confidential.');
  await expect(page.getByText('This item is confidential.')).toBeVisible();
  await expect(propertyButton(page, 'Visibility')).toBeFocused();
  await expect(propertyButton(page, 'Visibility')).toContainText('Confidential');
  await expectNoAxeViolations(page);

  await pickProperty(page, 'Visibility', 'Everyone in the project');
  await expect(page.getByRole('status')).toHaveText('The item is no longer confidential.');

  const open = page.getByRole('button', { name: 'Embargo: No embargo' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  const embargo = page.getByLabel('Embargo until');
  await expect(embargo).toBeFocused();
  await embargo.fill('2099-03-01T09:30');
  await embargo.press('Tab');
  await expect(page.getByRole('status')).toHaveText(/^The item is under embargo until /);
  await expect(page.getByText(/This item is under embargo until/)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: 'Done' }).focus();
  await page.keyboard.press('Enter');
  await expect(embargo).toBeHidden();
  const set = page.getByRole('button', { name: /^Embargo: Mar 1, 2099/ });
  await expect(set).toBeFocused();

  await page.reload();
  await page.getByRole('button', { name: /^Embargo: Mar 1, 2099/ }).click();
  await expect(page.getByLabel('Embargo until')).toHaveValue('2099-03-01T09:30');
  await expect(propertyButton(page, 'Visibility')).toContainText('Everyone in the project');
});

test('on a phone the properties follow the description and the top bar fits', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await openItem(page);
  const properties = page.getByRole('region', { name: 'Properties' });
  const links = page.getByRole('button', { name: 'Add link' });
  const save = page
    .getByRole('region', { name: 'Description' })
    .getByRole('button', { name: /description/ });
  const [saveBox, propertiesBox, linksBox] = await Promise.all([
    save.boundingBox(),
    properties.boundingBox(),
    links.boundingBox(),
  ]);
  expect(propertiesBox!.y).toBeGreaterThan(saveBox!.y);
  expect(linksBox!.y).toBeGreaterThan(propertiesBox!.y + propertiesBox!.height);
  // Keyboard order matches: Status comes before Add link, which opens the link form.
  const order = await page.evaluate(() => {
    const status = document.querySelector('.properties .mb-picker__trigger')!;
    const addLink = document.querySelector('[data-link-start]')!;
    return status.compareDocumentPosition(addLink) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  expect(order).toBeTruthy();

  // The pickers wrap as chips: Status and Priority share a line, and keep their names.
  const [statusBox, priorityBox] = await Promise.all([
    propertyButton(page, 'Status').boundingBox(),
    propertyButton(page, 'Priority').boundingBox(),
  ]);
  expect(Math.abs(statusBox!.y - priorityBox!.y)).toBeLessThan(2);
  expect(priorityBox!.x).toBeGreaterThan(statusBox!.x + statusBox!.width);
  await expect(propertyButton(page, 'Status')).toHaveAccessibleName(/^Status\s+\S/);
  await expectNoAxeViolations(page);

  const pager = page.getByRole('navigation', { name: 'Previous and next item' });
  const box = await pager.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  const [previous, next, more] = await Promise.all([
    pager.getByRole('link', { name: /Previous/ }).boundingBox(),
    pager.getByRole('link', { name: /Next/ }).boundingBox(),
    page.getByRole('button', { name: 'More item actions' }).boundingBox(),
  ]);
  // The arrows and More side by side in one row, each at least a 24px target.
  expect(Math.abs(previous!.y - next!.y)).toBeLessThan(2);
  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
  expect(Math.abs(middle(next!) - middle(more!))).toBeLessThan(2);
  expect(next!.height).toBeGreaterThanOrEqual(24);
});

test('on a phone, dates, fields and history wait behind "Show all properties"', async ({
  page,
}, testInfo) => {
  await openItem(page);
  const start = page.getByLabel('Start', { exact: true });
  const button = page.getByRole('button', { name: 'Show all properties' });
  if (testInfo.project.name !== 'phone') {
    // The rail beside the description has room for everything.
    await expect(start).toBeVisible();
    await expect(button).toBeHidden();
    return;
  }
  await expect(start).toBeHidden();
  await expect(propertyButton(page, 'Status')).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.focus();
  await page.keyboard.press('Enter');
  const fewer = page.getByRole('button', { name: 'Show fewer properties' });
  await expect(fewer).toBeFocused();
  await expect(fewer).toHaveAttribute('aria-expanded', 'true');
  await expect(start).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Enter');
  await expect(start).toBeHidden();
});
