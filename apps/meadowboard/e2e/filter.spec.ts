import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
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
  const search = page
    .getByRole('search', { name: 'Filter items' })
    .getByRole('searchbox', { name: 'Search titles' });
  await search.focus();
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
  await page.keyboard.press('Tab');
  const status = page.getByRole('combobox', { name: 'Status' });
  await expect(status).toBeFocused();
  await status.selectOption({ label: 'To do' });
  await expect(itemTitles(page)).toHaveText([
    'Pick the hero illustration',
    'Set up the contact form',
  ]);
  await expect(page).toHaveURL(/status=s2/);
});

test('filters come from the URL and say when nothing matches', async ({ page }) => {
  await openList(page, '?q=nothing-like-this');
  await expect(itemList(page)).toHaveCount(0);
  await expect(page.getByText('No items match these filters.')).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search titles' })).toHaveValue(
    'nothing-like-this',
  );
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
  const cycle = page.getByRole('search').getByRole('combobox', { name: 'Cycle' });
  await cycle.focus();
  await cycle.selectOption({ label: 'Launch sprint (Dec 7 – 20, 2026)' });
  await expect(cycle).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await expect(page.getByRole('status')).toHaveText('1 item matches.');
  await expect(page).toHaveURL(/cycle=c1/);
  await page.reload();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await page.getByRole('combobox', { name: 'Cycle' }).selectOption({ label: 'No cycle' });
  await expect(itemRow(page, 'Pick the hero illustration')).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('keyboard only: filter by label on the list and the board', async ({ page }) => {
  await openList(page);
  const label = page.getByRole('search').getByRole('combobox', { name: 'Label' });
  await label.focus();
  await label.selectOption({ label: 'Design' });
  await expect(label).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Pick the hero illustration']);
  await expect(page).toHaveURL(/label=l1/);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Pick the hero illustration']);
  await expect(page.getByRole('search').getByRole('combobox', { name: 'Label' })).toHaveValue('l1');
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
  const assignee = page.getByRole('search').getByRole('combobox', { name: 'Assignee' });
  await assignee.focus();
  await assignee.selectOption({ label: 'Triage bot' });
  await expect(assignee).toBeFocused();
  await expect(itemTitles(page)).toHaveText(['Register the domain']);
  await expect(page).toHaveURL(/assignee=a2/);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Register the domain']);
  await expect(page.getByRole('search').getByRole('combobox', { name: 'Assignee' })).toHaveValue(
    'a2',
  );
  await expectNoAxeViolations(page);
});

test('keyboard only: clear all filters and land back in the search field', async ({ page }) => {
  await openList(page, '?q=contact&label=l1&sort=-title');
  await expect(itemTitles(page)).toHaveCount(0);
  const clear = page.getByRole('button', { name: 'Clear filters' });
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('searchbox', { name: 'Search titles' })).toBeFocused();
  await expect(page).toHaveURL(/\/projects\/WEB\?sort=-title$/);
  // Done work is folded again once no filter is set.
  await expect(itemTitles(page)).toHaveCount(4);
  await expect(clear).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Filters cleared. 5 items.');
  await expectNoAxeViolations(page);
});

test('keyboard only: filter by priority on the list and the board', async ({ page }) => {
  await openList(page);
  const priority = page.getByRole('search').getByRole('combobox', { name: 'Priority' });
  await priority.focus();
  await priority.selectOption({ label: 'High' });
  await expect(priority).toBeFocused();
  await expect(page).toHaveURL(/priority=2/);
  await expect(itemTitles(page)).toHaveText(['Write the landing page copy']);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Write the landing page copy']);
  await expect(page.getByRole('search').getByRole('combobox', { name: 'Priority' })).toHaveValue(
    '2',
  );
  await expectNoAxeViolations(page);
});
