import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
} from './fixtures.ts';

/** The sample workspace with the website in a team, and the API gateway on its own. */
const WORKSPACE: SeedRecord[] = [
  ...SAMPLE_WORKSPACE.map((row) =>
    row.kind === 'project' && row.record.id === 'p1'
      ? { kind: 'project', record: { ...row.record, team_id: 't1' } }
      : row,
  ),
  { kind: 'team', record: { id: 't1', name: 'Marketing', version: 1 } },
];

async function open(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

test('projects are grouped by team; a team opens and closes from the keyboard', async ({
  page,
}) => {
  await open(page);
  await expect(nav(page).getByRole('heading', { level: 2 })).toHaveText([
    'Teams',
    'Other projects',
    'Workspace',
  ]);
  const team = nav(page).getByRole('button', { name: 'Marketing' });
  await expect(team).toHaveAttribute('aria-expanded', 'true');
  await expect(nav(page).getByRole('link', { name: 'WEB Website' })).toBeVisible();
  await team.focus();
  await page.keyboard.press('Enter');
  await expect(team).toHaveAttribute('aria-expanded', 'false');
  await expect(nav(page).getByRole('link', { name: 'WEB Website' })).toBeHidden();
  await page.keyboard.press('Space');
  await expect(nav(page).getByRole('link', { name: 'WEB Website' })).toBeVisible();
});

test('a starred project appears under Favourites and is marked when open', async ({ page }) => {
  await open(page);
  await nav(page).getByRole('link', { name: 'API API gateway' }).click();
  await page.getByRole('button', { name: 'Add to favourites' }).click();
  const favorites = nav(page).getByRole('region', { name: 'Favourites' });
  const link = favorites.getByRole('link', { name: 'API API gateway' });
  await expect(link).toBeVisible();
  await expect(link).toHaveClass(/is-current/);
});

for (const theme of THEMES) {
  test(`the sidebar has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await open(page);
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: [ hides the sidebar and the bar keeps the button that shows it', async ({
  page,
}) => {
  await open(page);
  await nav(page).getByRole('link', { name: 'WEB Website' }).click();
  const heading = page.getByRole('heading', { level: 1, name: 'Website' });
  await expect(heading).toBeFocused();
  const toggle = page.getByRole('button', { name: 'Sidebar' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('[');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(nav(page)).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Sidebar hidden');
  // The page takes the whole width under a slim bar with search and New item.
  const main = (await page.getByRole('main').boundingBox())!;
  expect(main.x).toBe(0);
  expect(main.width).toBe(1280);
  const bar = (await page.getByRole('banner').boundingBox())!;
  expect(bar.height).toBeLessThan(80);
  await expect(page.getByRole('banner').getByRole('button', { name: 'New item' })).toBeVisible();
  await expect(heading).toBeFocused();
  await expectNoAxeViolations(page);

  // It stays hidden on this device until shown again.
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(nav(page)).toBeVisible();
  await expect(toggle).toBeFocused();
});

test('[ does nothing while typing in a field', async ({ page }) => {
  await open(page);
  await page.goto('/search');
  const field = page.getByRole('main').getByRole('searchbox').first();
  await field.focus();
  await page.keyboard.type('[');
  await expect(field).toHaveValue('[');
  await expect(nav(page)).toBeVisible();
});

test('keyboard only: reorder favourites from their menus', async ({ page }) => {
  await open(page);
  for (const key of ['WEB', 'API']) {
    await page.goto(`/projects/${key}`);
    const star = page.getByRole('button', { name: 'Add to favourites' });
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('status')).toHaveText(/to favourites/);
  }
  const favorites = nav(page).getByRole('region', { name: 'Favourites' });
  await expect(favorites.getByRole('link')).toHaveText([/Website/, /API gateway/]);

  await favorites.getByRole('button', { name: 'Options for API gateway' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(favorites.getByRole('link')).toHaveText([/API gateway/, /Website/]);
  await expect(page.getByRole('status')).toHaveText('Moved API gateway up.');
  await expect(favorites.getByRole('button', { name: 'Options for API gateway' })).toBeFocused();
  await expectNoAxeViolations(page);
});

async function openOnPhone(page: Page) {
  await page.setViewportSize({ width: 375, height: 740 });
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
}

test('on a phone the main destinations sit in a bar at the bottom', async ({ page }) => {
  await openOnPhone(page);
  const bar = nav(page);
  await expect(bar.getByRole('link')).toHaveText(['Inbox', 'For you', 'Search']);
  await expect(bar.getByRole('button', { name: 'New item' })).toBeVisible();
  const box = (await bar.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(740, 0);
  await bar.getByRole('link', { name: 'Inbox' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeFocused();
  await expect(bar.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('keyboard only: New item in the phone bar adds to the project on screen', async ({ page }) => {
  await openOnPhone(page);
  const newItem = nav(page).getByRole('button', { name: 'New item' });
  expect((await newItem.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The header's New item steps aside, so the bar holds the one main action.
  await expect(page.getByRole('main').getByRole('button', { name: 'New item' })).toBeHidden();
  await newItem.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New item in Website' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Project' })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(newItem).toBeFocused();
});

test('keyboard only: outside a project, New item asks which project', async ({ page }) => {
  await openOnPhone(page);
  await nav(page).getByRole('link', { name: 'For you' }).click();
  await nav(page).getByRole('button', { name: 'New item' }).click();
  const dialog = page.getByRole('dialog', { name: 'New item' });
  const project = dialog.getByRole('combobox', { name: 'Project' });
  await expect(project).toHaveValue('p2');
  await expectNoAxeViolations(page);
  await project.selectOption({ label: 'Website' });
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Rate limits per app');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await page.goto('/projects/WEB');
  await expect(page.getByRole('link', { name: 'Rate limits per app' }).first()).toBeVisible();
});

test('keyboard only: on a phone the menu opens as a drawer and closes with Escape', async ({
  page,
}) => {
  await openOnPhone(page);
  // The rest of the navigation is in the drawer, closed until asked for.
  await expect(page.getByRole('navigation', { name: 'Menu' })).toBeHidden();
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('navigation', { name: 'Menu' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Close menu' })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();

  // Following a link closes the drawer, and the new page's heading takes focus.
  await page.keyboard.press('Enter');
  const marketing = drawer.getByRole('button', { name: 'Marketing' });
  await expect(marketing).toHaveAttribute('aria-expanded', 'true');
  await drawer.getByRole('link', { name: 'Preferences' }).focus();
  await page.keyboard.press('Enter');
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Preferences' })).toBeFocused();
});

test('a drawer opened while the app is still loading its first page stays open', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  // Hold back the first page's code, so the first navigation finishes after the drawer opens.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/assets\/ProjectsView-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/projects');
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  await expect(drawer).toBeVisible();
  release();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeAttached();
  await expect(drawer).toBeVisible();
});

/** Drags one finger from (x, y) by dx and dy, in steps, as a touch screen would report it. */
async function touchDrag(page: Page, x: number, y: number, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const at = (step: number) => [{ x: x + (dx * step) / 8, y: y + (dy * step) / 8 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= 8; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test('on a phone, swiping in from the inline-start edge opens the drawer', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch screen');
  await openOnPhone(page);
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  // A swipe that starts away from the edge, or runs mostly down, leaves it closed.
  await touchDrag(page, 120, 400, 120, 10);
  await touchDrag(page, 4, 300, 30, 160);
  await expect(drawer).toBeHidden();
  await touchDrag(page, 4, 400, 120, 10);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Close menu' })).toBeFocused();
});

test('single pointer: on a phone a tap beside the drawer closes it', async ({ page }) => {
  await openOnPhone(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  await expect(drawer).toBeVisible();
  await page.mouse.click(360, 400);
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await drawer.getByRole('button', { name: 'Close menu' }).click();
  await expect(drawer).toBeHidden();
});

for (const theme of THEMES) {
  test(`the phone shell has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openOnPhone(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: F6 moves between the sidebar and the main content', async ({ page }) => {
  await open(page);
  await page.goto('/projects');
  await expect(nav(page).getByRole('link', { name: 'Projects' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const main = page.getByRole('main');
  await main.focus();
  await page.keyboard.press('F6');
  await expect(nav(page).getByRole('link', { name: 'Projects' })).toBeFocused();
  await page.keyboard.press('F6');
  await expect(main).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(nav(page).getByRole('link', { name: 'Projects' })).toBeFocused();
});

test('keyboard only: on a phone F6 also reaches the bottom bar', async ({ page }) => {
  await openOnPhone(page);
  const main = page.getByRole('main');
  await main.focus();
  await page.keyboard.press('F6');
  await expect(nav(page).getByRole('link').first()).toBeFocused();
  await page.keyboard.press('F6');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(nav(page).getByRole('link').first()).toBeFocused();
});

test.describe('with a touch screen', () => {
  test.use({ hasTouch: true });

  test('the phone bar steps aside while a text field has the on-screen keyboard', async ({
    page,
  }) => {
    await openOnPhone(page);
    const bar = nav(page);
    await bar.getByRole('link', { name: 'Search' }).click();
    const field = page.getByRole('searchbox', { name: 'Search everything' });
    await field.focus();
    await expect(bar).toBeHidden();
    await page.getByRole('heading', { level: 1 }).focus();
    await expect(bar).toBeVisible();
  });
});

test.describe('without a touch screen', () => {
  test.use({ hasTouch: false });

  test('a narrow window keeps the phone bar while typing', async ({ page }) => {
    await openOnPhone(page);
    const bar = nav(page);
    await bar.getByRole('link', { name: 'Search' }).click();
    await page.getByRole('searchbox', { name: 'Search everything' }).focus();
    await expect(bar).toBeVisible();
  });
});

for (const width of [320, 360, 390, 430]) {
  test(`on a ${width}px phone nothing in the top bar overlaps`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await openApp(page);
    await seedLocalData(page, WORKSPACE);
    const header = page.getByRole('banner');
    const parts = [
      header.getByRole('button', { name: /^Open menu/ }),
      header.locator('.brand svg'),
      header.getByRole('button', { name: /^Go to/ }),
    ];
    const boxes: { x: number; width: number }[] = [];
    for (const part of parts) {
      await expect(part).toBeVisible();
      boxes.push((await part.boundingBox())!);
    }
    const [menu, mark, goTo] = boxes as [
      { x: number; width: number },
      { x: number; width: number },
      { x: number; width: number },
    ];
    // In order along the line, each ends before the next begins, and all stay on screen.
    expect(menu.x + menu.width).toBeLessThanOrEqual(mark.x);
    expect(mark.x + mark.width).toBeLessThanOrEqual(goTo.x);
    const wordmark = header.locator('.brand > span');
    if (await wordmark.isVisible()) {
      const box = (await wordmark.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(goTo.x);
    }
    expect(goTo.x + goTo.width).toBeLessThanOrEqual(width);
  });
}

test('on a phone the bottom bar never hides the focused control', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  await page.goto('/projects/WEB/items/i2');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const covered: string[] = [];
  for (let step = 0; step < 60; step++) {
    await page.keyboard.press('Tab');
    const hidden = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const bar = document.querySelector('.bottom-bar');
      if (!active || !bar || bar.contains(active)) return undefined;
      const box = active.getBoundingClientRect();
      if (box.height === 0) return undefined;
      const barTop = bar.getBoundingClientRect().top;
      return box.top >= barTop - 1 ? active.outerHTML.slice(0, 80) : undefined;
    });
    if (hidden) covered.push(hidden);
  }
  expect(covered).toEqual([]);
});
