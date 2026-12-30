import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

/** WCAG 2.0, 2.1 and 2.2 at levels A and AA. */
const WCAG_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export const THEMES = [
  { name: 'light', media: { colorScheme: 'light' } },
  { name: 'dark', media: { colorScheme: 'dark' } },
  { name: 'high-contrast light', media: { colorScheme: 'light', contrast: 'more' } },
  { name: 'high-contrast dark', media: { colorScheme: 'dark', contrast: 'more' } },
  { name: 'forced colours', media: { forcedColors: 'active' } },
] as const;
export const LOCALES = ['en', 'en-XA'] as const;

/**
 * The app's full navigation: the sidebar, or on a phone the menu drawer, which this opens from
 * the keyboard first.
 */
export async function sidebar(page: Page): Promise<Locator> {
  // Every layout has a main navigation (on a phone, the bar at the bottom); wait for it.
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) {
    await menu.focus();
    await page.keyboard.press('Enter');
    return page.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Menu' });
  }
  return page.getByRole('navigation', { name: 'Main' });
}

/** Opens the app on the projects page (`path` changes where). */
export async function openApp(
  page: Page,
  locale: string = 'en',
  path = '/projects',
): Promise<void> {
  await page.goto(`${path}?locale=${locale}`);
  await expect(page.getByRole('main')).toBeVisible();
}

export async function expectNoAxeViolations(page: Page): Promise<void> {
  // Check the settled page: a colour transition caught halfway (for example a button changing
  // variant after a navigation) mixes two colour pairs that are each fine on their own.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
  const summary = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    targets: violation.nodes.map((node) => node.target.join(' ')),
  }));
  expect(summary).toEqual([]);
}

export interface SeedRecord {
  kind: string;
  record: { id: string; [field: string]: unknown };
}

/**
 * Writes records into the app's local database, as if they had been synced, and reloads.
 * Call after the app has opened once, so the database and its stores exist.
 */
export async function seedLocalData(page: Page, records: SeedRecord[]): Promise<void> {
  await page.evaluate(async (rows) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('meadowboard');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    for (const row of rows) tx.objectStore('records').put(row, [row.kind, row.record.id]);
    tx.objectStore('meta').put(1, 'cursor');
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, records);
  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
}

export const SAMPLE_PROJECTS: SeedRecord[] = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API gateway', archived_at: null } },
];

/** A default status (translated from its key), or one with a custom `name`. */
const status = (
  id: string,
  category: string,
  position: number,
  name: string | null = null,
): SeedRecord => ({
  kind: 'status',
  record: {
    id,
    project_id: 'p1',
    name_key: name ? null : `status.${category}`,
    name,
    category,
    position,
  },
});
const item = (
  id: string,
  number: number | null,
  title: string,
  status_id: string,
  rank: string,
  priority = 0,
  label_ids: string[] = [],
): SeedRecord => ({
  kind: 'item',
  record: { id, project_id: 'p1', number, title, status_id, rank, priority, label_ids, version: 1 },
});
const label = (id: string, name: string, color: string): SeedRecord => ({
  kind: 'label',
  record: { id, project_id: 'p1', name, color, version: 1 },
});

/** Two projects; the Website project has statuses and items. */
export const SAMPLE_WORKSPACE: SeedRecord[] = [
  ...SAMPLE_PROJECTS,
  status('s1', 'backlog', 0),
  status('s2', 'todo', 1),
  status('s3', 'in_progress', 2),
  status('s5', 'in_progress', 3, 'In review'),
  status('s4', 'done', 4),
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Alex Novak' } },
  { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Triage bot' } },
  {
    kind: 'comment',
    record: {
      id: 'c1',
      item_id: 'i2',
      author_actor_id: 'a1',
      body_md: 'The second option works better on dark backgrounds.',
      created_at: '2026-11-30T09:15:00Z',
      edited_at: null,
    },
  },
  {
    kind: 'comment',
    record: {
      id: 'c2',
      item_id: 'i2',
      author_actor_id: 'a2',
      body_md: 'Linked the brand guidelines for colour use.',
      created_at: '2026-11-30T10:02:00Z',
      edited_at: null,
    },
  },
  label('l1', 'Design', 'purple'),
  label('l2', 'Copy', 'blue'),
  label('l3', 'Launch blocker', 'red'),
  item('i1', 1, 'Write the landing page copy', 's3', 'a0', 2, ['l2', 'l3']),
  item('i2', 2, 'Pick the hero illustration', 's2', 'a1', 3, ['l1']),
  item('i3', 3, 'Set up the contact form', 's2', 'a2', 1),
  item('i4', 4, 'Register the domain', 's4', 'a3'),
  item('i5', null, 'Draft the privacy notice', 's1', 'a4', 4),
];

/** A project's item list: a region named "Items in …" holding one section per status. */
export const itemList = (page: Page) => page.getByRole('region', { name: /^Items in / });

/** The titles of the rows that are shown, in order (rows in folded groups are left out). */
export const itemTitles = (page: Page) => itemList(page).locator('a.title:visible');

/** The row of the item with this title. */
export const itemRow = (page: Page, title: string | RegExp) =>
  itemList(page)
    .locator('li.row')
    .filter({ has: page.getByRole('link', { name: title, exact: typeof title === 'string' }) });

/** Unfolds every folded status group, such as Done, so all rows show. */
export async function openAllGroups(page: Page): Promise<void> {
  await expect(itemList(page)).toBeVisible();
  const folded = itemList(page).locator('h2 button[aria-expanded="false"]');
  while ((await folded.count()) > 0) await folded.first().click();
}

/**
 * Selects an item from its checkbox with the keyboard. On a touch screen the checkbox shows only
 * while it has focus or something is selected, so it can't be tapped at rest.
 */
export async function selectItem(page: Page, name: string): Promise<void> {
  const checkbox = page.getByRole('checkbox', { name: `Select ${name}` });
  await checkbox.focus();
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked();
}

/**
 * With a menu open, moves the highlight with the arrow keys to an item and activates it. `role`
 * picks between items of different kinds with the same name, such as an order and a property.
 */
export async function chooseMenuItem(
  page: Page,
  name: string,
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox',
): Promise<void> {
  const item = page
    .getByRole('menu')
    .locator(role ? `[role="${role}"]` : '[role^="menuitem"]')
    .filter({ has: page.locator('.mb-menu-button__label', { hasText: new RegExp(`^${name}$`) }) });
  await expect(item).toBeVisible();
  for (let step = 0; step < 24; step++) {
    if (await item.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('ArrowDown');
  }
  await expect(item).toBeFocused();
  await page.keyboard.press('Enter');
}

/**
 * Keyboard only: opens the Filter menu with `F`, adds a filter on `field` and picks `values`
 * by typing each and pressing Enter, then closes the picker with Escape. Focus must not be in a
 * text field when this starts.
 */
export async function addFilter(page: Page, field: string, values: string[]): Promise<void> {
  await page.keyboard.press('f');
  await chooseMenuItem(page, field);
  const filter = page.getByRole('combobox', { name: field });
  await expect(filter).toBeFocused();
  for (const value of values) {
    await filter.fill(value);
    await expect(page.getByRole('option', { name: value, exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Escape');
}

/** The filter chip of a field in the view bar: its picker button. */
export const filterChip = (page: Page, field: string) =>
  page
    .getByRole('group', { name: 'Filters' })
    .getByRole('button', { name: new RegExp(`^${field} `) });

/**
 * The workspace settings navigation. On narrow screens its links sit in a picker, which this
 * opens from the keyboard first.
 */
export async function settingsNav(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Settings', exact: true });
  const picker = nav.locator('details');
  await expect(nav).toBeVisible();
  if (
    (await picker.isVisible()) &&
    !(await picker.evaluate((d) => (d as HTMLDetailsElement).open))
  ) {
    await picker.locator('summary').focus();
    await page.keyboard.press('Enter');
  }
  return nav;
}

/** The value button of a property on the item page, such as Status; its name ends with the value. */
export function propertyButton(page: Page, name: string): Locator {
  return page
    .getByRole('region', { name: 'Properties' })
    .getByRole('button', { name: new RegExp(`^${name}\\b`) });
}

/** Sets a property on the item page with the keyboard: opens its picker, filters and chooses. */
export async function pickProperty(page: Page, name: string, option: string) {
  const trigger = propertyButton(page, name);
  await trigger.focus();
  await page.keyboard.press('Enter');
  const filter = page.getByRole('combobox', { name });
  await expect(filter).toBeFocused();
  await filter.fill(option);
  // The top match becomes the active option; Enter chooses it (or toggles it, for labels).
  await expect(page.getByRole('option').first()).toContainText(option);
  await page.keyboard.press('Enter');
}

/** Picks a value for the selected items in the list's bulk bar, by keyboard. */
export async function pickBulk(page: Page, name: string, option: string) {
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await bulk.getByRole('button', { name, exact: true }).focus();
  await page.keyboard.press('Enter');
  const filter = page.getByRole('combobox', { name });
  await expect(filter).toBeFocused();
  await filter.fill(option);
  await expect(page.getByRole('option').first()).toContainText(option);
  await page.keyboard.press('Enter');
}

/**
 * On a narrow screen the item page keeps its less used properties (dates, estimate, fields,
 * history) behind "Show all properties". Opens them from the keyboard when the button shows.
 */
export async function showAllProperties(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Show all properties', includeHidden: true });
  await button.waitFor({ state: 'attached' });
  if (!(await button.isVisible())) return;
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Show fewer properties' })).toBeVisible();
}
