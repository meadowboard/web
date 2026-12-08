import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

/** A calendar date `days` from today, as the device sees it (YYYY-MM-DD). */
function day(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const cycle = (id: string, name: string, from: number, to: number) => ({
  kind: 'cycle',
  record: { id, project_id: 'p1', name, starts_on: day(from), ends_on: day(to), version: 1 },
});

/** The sample workspace with a current and a next cycle; the hero illustration is in the first. */
const WORKSPACE = [
  ...SAMPLE_WORKSPACE.map((row) =>
    row.kind === 'item' && row.record.id === 'i2'
      ? { ...row, record: { ...row.record, cycle_id: 'c1' } }
      : row,
  ),
  cycle('c0', 'Last sprint', -20, -6),
  cycle('c1', 'This sprint', -5, 8),
  cycle('c2', 'Next sprint', 9, 22),
];

const backlog = (page: Page) => page.getByRole('region', { name: /^Backlog of Website/ });
const section = (page: Page, name: string) => backlog(page).getByRole('region', { name });
const titles = (page: Page, name: string) => section(page, name).locator('a.title');

async function openBacklog(page: Page) {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Backlog' })
    .click();
  await expect(backlog(page)).toBeVisible();
}

test('the backlog plans unstarted work by cycle', async ({ page }) => {
  await openBacklog(page);
  await expect(page).toHaveURL(/\/projects\/WEB\/backlog$/);
  await expect(backlog(page).locator('.group-name')).toHaveText([
    'This sprint',
    'Next sprint',
    'No cycle',
  ]);
  await expect(titles(page, 'This sprint')).toHaveText(['Pick the hero illustration']);
  await expect(section(page, 'Next sprint')).toContainText('Nothing planned yet.');
  await expect(titles(page, 'No cycle')).toHaveText([
    'Set up the contact form',
    'Draft the privacy notice',
  ]);
});

test('keyboard only: move an item into the next cycle and undo it', async ({ page }) => {
  await openBacklog(page);
  await titles(page, 'No cycle').first().focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(titles(page, 'Next sprint')).toHaveText(['Set up the contact form']);
  await expect(titles(page, 'Next sprint').first()).toBeFocused();
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    'Moved WEB-3 to the top of Next sprint.',
  );
  await page.keyboard.press('ControlOrMeta+z');
  await expect(titles(page, 'No cycle')).toHaveText([
    'Set up the contact form',
    'Draft the privacy notice',
  ]);
  await expect(section(page, 'Next sprint')).toContainText('Nothing planned yet.');
});

test('drag an item into an empty cycle', async ({ page }) => {
  await openBacklog(page);
  const row = backlog(page).locator('li.row', { hasText: 'Draft the privacy notice' });
  // Start away from the window's edges, where a drag scrolls the page under the pointer.
  await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const box = (await row.boundingBox())!;
  const target = (await section(page, 'Next sprint').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 6, { steps: 2 });
  await page.mouse.move(target.x + 200, target.y + target.height - 6, { steps: 8 });
  await expect(section(page, 'Next sprint')).toHaveClass(/drop-into/);
  await page.mouse.up();
  await expect(titles(page, 'Next sprint')).toHaveText(['Draft the privacy notice']);
  await expect(page).toHaveURL(/\/projects\/WEB\/backlog$/);
});

for (const theme of THEMES) {
  test(`the backlog has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openBacklog(page);
    await expectNoAxeViolations(page);
  });
}
