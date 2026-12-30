import { expect, test, type Page } from '@playwright/test';
import {
  chooseMenuItem,
  expectNoAxeViolations,
  itemList,
  itemRow,
  itemTitles,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  selectItem,
  THEMES,
} from './fixtures.ts';

async function openBoard(page: Page) {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/board');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

const column = (page: Page, name: string) =>
  page.getByRole('region', { name: new RegExp(`^${name} `) });

test('shows a column per status with its cards', async ({ page }) => {
  await openBoard(page);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
    /^Backlog\s*1 item$/,
    /^To do\s*2 items$/,
    /^In progress\s*1 item$/,
    /^In review\s*No items$/,
    /^Done\s*1 item$/,
  ]);
  await expect(column(page, 'To do').getByRole('heading', { level: 3 })).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
});

test('keyboard only: move a card to another column and keep focus on it', async ({ page }) => {
  await openBoard(page);
  const move = page.getByRole('button', { name: 'Move Pick the hero illustration' });
  await move.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Move Pick the hero illustration' });
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Down one place',
    'To Backlog',
    'To In progress',
    'To In review',
    'To Done',
    // A touch screen shows no checkbox at rest, so the menu selects the card.
    ...(page.viewportSize()!.width < 640 ? ['Select'] : []),
  ]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  await expect(column(page, 'In review').getByRole('heading', { level: 3 })).toHaveText([
    'Pick the hero illustration',
  ]);
  await expect(page.getByRole('button', { name: 'Move Pick the hero illustration' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to In review.',
  );
});

test('keyboard only: reorder a card within its column, and the order survives a reload', async ({
  page,
}) => {
  await openBoard(page);
  const move = page.getByRole('button', { name: 'Move Pick the hero illustration' });
  await move.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Move Pick the hero illustration' });
  await expect(menu.getByRole('menuitem').first()).toHaveText('Down one place');
  await page.keyboard.press('Enter');

  const cards = column(page, 'To do').getByRole('heading', { level: 3 });
  await expect(cards).toHaveText(['Set up the contact form', 'Pick the hero illustration']);
  await expect(move).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to position 2 of 2.',
  );

  await move.focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('menuitem').first()).toHaveText('Up one place');
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(cards).toHaveText(['Set up the contact form', 'Pick the hero illustration']);
});

test('keyboard only: a column shows its item limit and a move past it is announced', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((r) =>
      r.kind === 'status' && r.record.id === 's3'
        ? { ...r, record: { ...r.record, wip_limit: 1 } }
        : r,
    ),
  );
  await page.goto('/projects/WEB/board');
  await expect(column(page, 'In progress').getByRole('heading', { level: 2 })).toHaveText(
    /^In progress\s*1 item, limit 1$/,
  );

  const title = page.getByRole('link', { name: 'Pick the hero illustration' });
  await title.focus();
  await page.keyboard.press('Alt+ArrowRight');
  await expect(title).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to In progress, which is now over its limit of 1.',
  );
  await expect(column(page, 'In progress').getByRole('heading', { level: 2 })).toHaveText(
    /^In progress\s*2 items, over the limit of 1$/,
  );
  await expectNoAxeViolations(page);
});

test('keyboard only: cards show for how long they have been in their column, and a move resets it', async ({
  page,
}) => {
  await openApp(page);
  const since = new Date(Date.now() - 4 * 86_400_000 - 60_000).toISOString();
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((r) =>
      r.kind === 'item' && r.record.id === 'i2'
        ? { ...r, record: { ...r.record, status_changed_at: since } }
        : r,
    ),
  );
  await page.goto('/projects/WEB/board');
  await page.getByRole('button', { name: 'Display' }).focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Time in status', 'menuitemcheckbox');
  const card = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { level: 3, name: 'Pick the hero illustration' }),
  });
  await expect(card).toContainText('4 days in To do');
  await expectNoAxeViolations(page);

  const title = page.getByRole('link', { name: 'Pick the hero illustration' });
  await title.focus();
  await page.keyboard.press('Alt+ArrowRight');
  await expect(card).toContainText('1 minute in In progress');
});

test('keyboard only: move a card with Alt and the arrow keys from its title', async ({ page }) => {
  await openBoard(page);
  const title = page.getByRole('link', { name: 'Pick the hero illustration' });
  await title.focus();

  await page.keyboard.press('Alt+ArrowDown');
  await expect(column(page, 'To do').getByRole('heading', { level: 3 })).toHaveText([
    'Set up the contact form',
    'Pick the hero illustration',
  ]);
  await expect(title).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to position 2 of 2.',
  );

  await page.keyboard.press('Alt+ArrowRight');
  await expect(column(page, 'In progress').getByRole('heading', { level: 3 })).toContainText([
    'Pick the hero illustration',
  ]);
  await expect(title).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to In progress.',
  );
  // Still on the board: Alt+Left did not go back in history.
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(column(page, 'To do').getByRole('heading', { level: 3 })).toContainText([
    'Pick the hero illustration',
  ]);
  await expect(page).toHaveURL(/\/projects\/WEB\/board/);
  await expect(title).toBeFocused();
});

test('keyboard only: J, K and the arrow keys move between cards and columns', async ({ page }) => {
  await openBoard(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('j');
  const link = (name: string) => page.getByRole('link', { name });
  const first = await page.locator('li.card .card-title a').first().textContent();
  await expect(link(first!)).toBeFocused();

  await link('Pick the hero illustration').focus();
  await page.keyboard.press('j');
  await expect(link('Set up the contact form')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(link('Pick the hero illustration')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const inProgress = await column(page, 'In progress')
    .getByRole('heading', { level: 3 })
    .first()
    .textContent();
  await expect(link(inProgress!)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(link('Pick the hero illustration')).toBeFocused();
});

test('keyboard only: Backspace archives a card, E renames one, D dates one, and Undo works', async ({
  page,
}) => {
  await openBoard(page);
  const link = (name: string) => page.getByRole('link', { name });
  await link('Pick the hero illustration').focus();
  await page.keyboard.press('Backspace');
  await expect(link('Pick the hero illustration')).toHaveCount(0);
  await expect(link('Set up the contact form')).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Archived 1 item.' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(link('Pick the hero illustration')).toBeVisible();

  await link('Set up the contact form').focus();
  await page.keyboard.press('e');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.type('Set up the contact page');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(link('Set up the contact page')).toBeVisible();

  await link('Set up the contact page').focus();
  await page.keyboard.press('d');
  await expect(dialog.getByLabel('Due date')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(link('Set up the contact page')).toBeFocused();
});

test('pointer: move a card with two clicks, and the change survives a reload', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Move Register the domain' }).click();
  await page.getByRole('menuitem', { name: 'To Backlog' }).click();
  await expect(column(page, 'Backlog').getByRole('heading', { level: 3 })).toContainText([
    'Register the domain',
  ]);
  await page.reload();
  await expect(column(page, 'Backlog').getByRole('heading', { level: 3 })).toContainText([
    'Register the domain',
  ]);
});

test('switch between list and board views', async ({ page }) => {
  await openBoard(page);
  const views = page.getByRole('navigation', { name: 'Views' });
  await expect(views.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page');
  await views.getByRole('link', { name: 'List' }).click();
  await expect(itemList(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('no horizontal page scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openBoard(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('on a phone the board shows one column at a time, with a row of column names', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openBoard(page);
  const pager = page.getByRole('navigation', { name: 'Columns' });
  const names = pager.getByRole('link');
  await expect(names).toHaveText([
    /^Backlog\s*1$/,
    /^To do\s*2$/,
    /^In progress\s*1$/,
    /^In review\s*0$/,
    /^Done\s*1$/,
  ]);
  await expect(names.first()).toHaveAttribute('aria-current', 'true');
  // One column fills most of the screen; the next one peeks in at the edge.
  const first = (await column(page, 'Backlog').boundingBox())!;
  expect(first.width).toBeGreaterThan(375 * 0.75);
  await expect(column(page, 'In progress')).not.toBeInViewport();

  // A name brings its column into view, takes focus there, and becomes the current one.
  await names.filter({ hasText: 'In progress' }).click();
  await expect(column(page, 'In progress')).toBeInViewport({ ratio: 0.9 });
  await expect(column(page, 'In progress').getByRole('heading', { level: 2 })).toBeFocused();
  await expect(names.filter({ hasText: 'In progress' })).toHaveAttribute('aria-current', 'true');
  await expect(names.first()).not.toHaveAttribute('aria-current');

  // Scrolling the board moves the current name along.
  await page.evaluate(() => {
    const board = document.querySelector('.board')!;
    board.scrollTo({ left: board.scrollWidth, behavior: 'instant' });
  });
  await expect(names.filter({ hasText: 'Done' })).toHaveAttribute('aria-current', 'true');
  await expect(names.filter({ hasText: 'Done' })).toBeInViewport();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('keyboard only: on a phone a card moves to another column from its menu', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Move Register the domain' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await chooseMenuItem(page, 'To In progress');
  await expect(
    column(page, 'In progress').getByRole('heading', { name: 'Register the domain' }),
  ).toBeVisible();
  // Focus stays on the card's menu button, now in its new column, which scrolls into view.
  await expect(page.getByRole('button', { name: 'Move Register the domain' })).toBeFocused();
  await expect(column(page, 'In progress')).toBeInViewport({ ratio: 0.9 });
  await expect(
    page.getByRole('navigation', { name: 'Columns' }).getByRole('link', { name: /In progress/ }),
  ).toHaveAttribute('aria-current', 'true');
});

test('a wide window shows the columns side by side in one row, and no column names row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  await openBoard(page);
  await expect(page.getByRole('navigation', { name: 'Columns' })).toHaveCount(0);
  await expect(column(page, 'Done')).toBeInViewport();
  const tops = await page
    .locator('.column')
    .evaluateAll((columns) => columns.map((element) => element.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
});

test('keyboard only: a narrower window scrolls the row of columns sideways, and a card menu at the far end is not cut off', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openBoard(page);
  const tops = await page
    .locator('.column')
    .evaluateAll((columns) => columns.map((element) => element.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

  const move = page.getByRole('button', { name: 'Move Register the domain' });
  await move.focus();
  await expect(column(page, 'Done')).toBeInViewport();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Move Register the domain' });
  await expect(menu).toBeInViewport({ ratio: 1 });
  const last = menu.getByRole('menuitem').last();
  const box = (await last.boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('[role="menuitem"]')?.textContent,
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(hit?.trim()).toBe((await last.textContent())?.trim());
});

for (const theme of THEMES) {
  test(`the board has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openBoard(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Move Register the domain' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: search the board, and the filter carries over to the list', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/board');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.keyboard.press('f');
  await chooseMenuItem(page, 'Title contains');
  const search = page.getByRole('searchbox', { name: 'Title contains' });
  await expect(search).toBeFocused();
  await page.keyboard.type('domain');
  await expect(search).toBeFocused();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Register the domain']);
  await expect(page.getByRole('status')).toHaveText('1 item matches.');
  await page.getByRole('link', { name: 'List' }).click();
  await expect(page).toHaveURL(/\/projects\/WEB\?q=domain$/);
  await expect(itemTitles(page)).toHaveText(['Register the domain']);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Register the domain']);
  await expectNoAxeViolations(page);
});

test('a card and a list row say which open items block it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/items/i2');
  const links = page.locator('section.links');
  await links.getByRole('button', { name: 'Add link' }).click();
  await links.getByRole('combobox', { name: 'Relation' }).selectOption({ label: 'Blocked by' });
  await links.getByRole('combobox', { name: 'Item' }).fill('WEB-3');
  await links.getByRole('button', { name: 'Add link' }).click();
  await expect(links.getByRole('listitem')).toContainText(['WEB-3']);
  await expect(page.getByText('Blocked by WEB-3')).toBeVisible();
  // Navigate inside the app, so the check doesn't depend on the local write finishing first.
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Website' })
    .click();
  await page.getByRole('link', { name: 'Board' }).click();
  const card = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { level: 3, name: 'Pick the hero illustration' }),
  });
  await expect(card).toContainText('Blocked by WEB-3');
  await expectNoAxeViolations(page);
  await page.getByRole('link', { name: 'List' }).click();
  await expect(itemRow(page, 'Pick the hero illustration')).toContainText('Blocked by WEB-3');
  await expectNoAxeViolations(page);
});

test('keyboard only: split the board into swimlanes by priority, and save it as a view', async ({
  page,
}) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Display' }).focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'By priority');
  await expect(page).toHaveURL(/lanes=priority/);
  const lanes = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(lanes).toHaveText([
    /^Urgent 1 item/,
    /^High 1 item/,
    /^Medium 1 item/,
    /^Low 1 item/,
    /^No priority 1 item/,
  ]);
  const urgent = page.getByRole('region', { name: /^Urgent/ });
  await expect(urgent.getByRole('heading', { level: 4 })).toHaveText(['Set up the contact form']);
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('By priority');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB/board');
  await expect(lanes).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'By priority' })
    .click();
  await expect(page).toHaveURL(/lanes=priority/);
  await expect(lanes).toHaveCount(5);
});

test('swimlanes scroll sideways together, so their columns stay lined up', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'phone', 'Phones show one column of each lane at a time.');
  await page.setViewportSize({ width: 1024, height: 800 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Display' }).click();
  await chooseMenuItem(page, 'By priority');
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveCount(5);

  const lefts = (status: string) =>
    page
      .locator(`.column[data-status="${status}"]`)
      .evaluateAll((columns) => columns.map((element) => element.getBoundingClientRect().left));
  const done = await page.locator('.column').last().getAttribute('data-status');
  const before = await lefts(done!);
  expect(new Set(before).size).toBe(1);

  // Bringing a card in the last column of one lane into view moves every lane with it.
  await page.getByRole('button', { name: 'Move Register the domain' }).focus();
  await expect(page.getByRole('button', { name: 'Move Register the domain' })).toBeInViewport();
  const after = await lefts(done!);
  expect(after[0]).toBeLessThan(before[0]!);
  expect(new Set(after).size).toBe(1);
  // The card's lane keeps its name in view at the start edge.
  await expect(page.getByRole('heading', { level: 2, name: /^No priority/ })).toBeInViewport();
});

test('keyboard only: show due dates and estimates on cards, and save it as a view', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(
    page,
    SAMPLE_WORKSPACE.map((row) =>
      row.record.id === 'i2'
        ? { ...row, record: { ...row.record, due_on: '2020-01-10', estimate: 5 } }
        : row,
    ),
  );
  await page.goto('/projects/WEB/board');
  const card = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { level: 3, name: 'Pick the hero illustration' }),
  });
  await expect(card).toContainText('WEB-2');
  await expect(card).not.toContainText('Estimate 5');

  for (const property of ['Due', 'Estimate', 'ID']) {
    await page.getByRole('button', { name: 'Display' }).focus();
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, property, 'menuitemcheckbox');
  }
  await expect(page).toHaveURL(
    /show=priority%2Clabels%2Cdue_on%2Cestimate%2Cassignee|show=priority,labels,due_on,estimate,assignee/,
  );
  await expect(card).toContainText('Overdue, due Jan 10, 2020');
  await expect(card).toContainText('Estimate 5');
  await expect(card).not.toContainText('WEB-2');
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Deadlines');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page).toHaveURL(/view=/);
  await page.goto('/projects/WEB/board');
  await expect(card).not.toContainText('Estimate 5');
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Deadlines' })
    .click();
  await expect(card).toContainText('Estimate 5');
  await expect(card).not.toContainText('WEB-2');
});

/** Picks a card up with the mouse and moves it to a point, without letting go. */
async function dragCard(page: Page, title: string, to: { x: number; y: number }) {
  const card = page.locator('li.card', { hasText: title });
  const box = (await card.boundingBox())!;
  const start = { x: box.x + 24, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 6, start.y + 6, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
}

test('drag a card into an empty column, then above another card, and it survives a reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openBoard(page);
  // At rest an empty column shows nothing; while a card is dragged it shows where it lands.
  await expect(column(page, 'In review').locator('.drop-area')).toHaveCount(0);
  const review = (await column(page, 'In review').boundingBox())!;
  await dragCard(page, 'Pick the hero illustration', {
    x: review.x + review.width / 2,
    y: review.y + 60,
  });
  await expect(column(page, 'In review').locator('.drop-area.active')).toBeVisible();
  await page.mouse.up();
  await expect(column(page, 'In review').getByRole('heading', { level: 3 })).toHaveText([
    'Pick the hero illustration',
  ]);
  await expect(page.locator('[data-mb-live="polite"]')).toContainText('Pick the hero illustration');
  // The click that ends a drag doesn't open the card.
  await expect(page).toHaveURL(/\/projects\/WEB\/board$/);

  // Back into To do, above the card already there.
  const target = (await page
    .locator('li.card', { hasText: 'Set up the contact form' })
    .boundingBox())!;
  await dragCard(page, 'Pick the hero illustration', { x: target.x + 40, y: target.y + 4 });
  await page.mouse.up();
  await expect(column(page, 'To do').getByRole('heading', { level: 3 })).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
  await page.reload();
  await expect(column(page, 'To do').getByRole('heading', { level: 3 })).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
  await expect(column(page, 'In review').getByRole('heading', { level: 3 })).toHaveCount(0);
});

test('Escape cancels a card drag', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openBoard(page);
  const done = (await column(page, 'Done').boundingBox())!;
  await dragCard(page, 'Set up the contact form', { x: done.x + done.width / 2, y: done.y + 80 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(column(page, 'To do').getByRole('heading', { level: 3 })).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
});

test('keyboard only: Ctrl+C copies the reference of a card, Ctrl+Shift+C its link', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openBoard(page);
  const title = page.getByRole('link', { name: 'Write the landing page copy' });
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

test('keyboard only: S on a card opens its Move menu on the first other status', async ({
  page,
}) => {
  await openBoard(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('s');
  const menu = page.getByRole('menu', { name: 'Move Pick the hero illustration' });
  await expect(menu.getByRole('menuitem', { name: 'To Backlog' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(column(page, 'In progress').getByRole('heading', { level: 3 })).toContainText([
    'Pick the hero illustration',
  ]);
  await expect(page.getByRole('status')).toHaveText(
    'Moved Pick the hero illustration to In progress.',
  );
  await expect(
    page.getByRole('button', { name: 'Move Pick the hero illustration' }),
  ).toHaveAttribute('aria-keyshortcuts', 'S');
});

test('keyboard only: select cards with X and set their priority from the bulk bar', async ({
  page,
}) => {
  await openBoard(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('x');
  await expect(page.getByRole('status')).toHaveText('1 item selected. Press F6 for bulk actions.');
  await page.keyboard.press('j');
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeFocused();
  await page.keyboard.press('x');
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar).toContainText('2 selected');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeChecked();
  await page.keyboard.press('p');
  const picker = page.getByRole('combobox', { name: 'Priority' });
  await expect(picker).toBeFocused();
  await page.keyboard.type('High');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Set 2 items to priority High.');
  await expect(bar).toBeHidden();
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeFocused();
});

test('keyboard only: F6 moves from a selected card to the bulk bar and back, and Escape there clears the selection', async ({
  page,
}) => {
  await openBoard(page);
  await page.getByRole('link', { name: 'Register the domain' }).focus();
  await page.keyboard.press('x');
  await page.keyboard.press('F6');
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar.getByRole('checkbox', { name: 'Select all' })).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(page.getByRole('link', { name: 'Register the domain' })).toBeFocused();
  await page.keyboard.press('F6');
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(page.getByRole('link', { name: 'Register the domain' })).toBeFocused();
});

for (const theme of THEMES) {
  test(`a board with selected cards and the bulk bar has no axe violations (${theme.name})`, async ({
    page,
  }) => {
    await page.emulateMedia(theme.media);
    await openBoard(page);
    await selectItem(page, 'WEB-4 Register the domain');
    await expect(page.getByRole('toolbar', { name: 'Change several items' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: a card reached with Shift+Tab on a board scrolled sideways is in view at once', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'phone', 'Phones show one column at a time.');
  await page.setViewportSize({ width: 1280, height: 420 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Move Register the domain' }).focus();
  const board = page.locator('.board');
  await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const target = page.getByRole('checkbox', { name: /^Select Not yet numbered / });
  for (let step = 0; step < 40; step++) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('Shift+Tab');
  }
  await expect(target).toBeFocused();
  // Read straight away, with no time for a smooth scroll to catch up.
  const inView = await target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const frame = el.closest('.board')!.getBoundingClientRect();
    return box.left >= frame.left && box.right <= frame.right;
  });
  expect(inView).toBe(true);
});

test('pointer: Ctrl+click selects a card without opening it, and Shift+click selects a range', async ({
  page,
}) => {
  await openBoard(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click({
    modifiers: ['ControlOrMeta'],
  });
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar).toContainText('1 selected');
  await expect(page).toHaveURL(/\/projects\/WEB\/board$/);
  await page.getByRole('link', { name: 'Set up the contact form' }).click({ modifiers: ['Shift'] });
  await expect(bar).toContainText('2 selected');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeChecked();
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click({
    modifiers: ['ControlOrMeta'],
  });
  await expect(bar).toContainText('1 selected');
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }),
  ).not.toBeChecked();
  await expect(page).toHaveURL(/\/projects\/WEB\/board$/);
  expect(page.context().pages()).toHaveLength(1);
});

test('keyboard only: a column adds an item in its own status', async ({ page }) => {
  await openBoard(page);
  const add = page.getByRole('button', { name: 'Add an item to In review' });
  await add.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(dialog.getByRole('combobox', { name: 'Status' })).toHaveValue(/.+/);
  await expect(
    dialog.getByRole('combobox', { name: 'Status' }).locator('option:checked'),
  ).toHaveText('In review');
  await page.keyboard.type('Proofread the copy');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(
    column(page, 'In review').getByRole('link', { name: 'Proofread the copy' }),
  ).toBeVisible();
  await expect(add).toBeFocused();
});

test('keyboard only: a column menu selects all its cards', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'More for To do' }).focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Select all cards');
  const bar = page.getByRole('toolbar', { name: 'Change several items' });
  await expect(bar).toContainText('2 selected');
});

test('keyboard only: collapse a column to a narrow strip, and it stays collapsed after a reload', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'phone', 'Phones show one column at a time.');
  await openBoard(page);
  const inProgress = column(page, 'In progress');
  const before = (await inProgress.boundingBox())!;
  await page.getByRole('button', { name: 'More for In progress' }).focus();
  await page.keyboard.press('Enter');
  await chooseMenuItem(page, 'Collapse column');
  const expand = page.getByRole('button', { name: 'Expand In progress, 1 item' });
  await expect(expand).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('In progress collapsed.');
  await expect(page.getByRole('link', { name: 'Write the landing page copy' })).toHaveCount(0);
  const after = (await inProgress.boundingBox())!;
  expect(after.width).toBeLessThan(before.width / 3);
  // The column keeps its name for assistive technology, as a heading.
  await expect(inProgress.getByRole('heading', { level: 2, name: /^In progress/ })).toBeAttached();
  await expectNoAxeViolations(page);

  await page.reload();
  await expect(expand).toBeVisible();
  await expect(page.getByRole('link', { name: 'Write the landing page copy' })).toHaveCount(0);
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Write the landing page copy' })).toBeVisible();
  await expect(inProgress.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('In progress expanded.');
});

test('keyboard only: Shift+Down selects the card and the one below it', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByRole('link', { name: 'Set up the contact form' })).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toContainText(
    '2 selected',
  );
  await page.keyboard.press('Shift+ArrowUp');
  await expect(page.getByRole('link', { name: 'Pick the hero illustration' })).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toContainText(
    '2 selected',
  );
});

test('keyboard only: Ctrl+A on a card selects every card shown', async ({ page }) => {
  await openBoard(page);
  await page.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.getByRole('toolbar', { name: 'Change several items' })).toContainText(
    '5 selected',
  );
});

test('a right-click or Shift+F10 on a card opens its menu', async ({ page }) => {
  await openBoard(page);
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
});
