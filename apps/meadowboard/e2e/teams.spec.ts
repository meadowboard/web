import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
} from './fixtures.ts';

/** One team, Web, that owns the Website project and has Alex Novak as a member. */
const WORKSPACE: SeedRecord[] = [
  ...SAMPLE_WORKSPACE.map((r) =>
    r.kind === 'project' && r.record.id === 'p1'
      ? { ...r, record: { ...r.record, team_id: 't1' } }
      : r,
  ),
  {
    kind: 'team',
    record: { id: 't1', key: 'WEB', name: 'Web', color_token: 'green', member_actor_ids: ['a1'] },
  },
];

async function openTeams(page: Page) {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/teams');
  await expect(page.getByRole('heading', { level: 1, name: 'Teams' })).toBeVisible();
}

const members = (page: Page) =>
  page.getByRole('main').getByRole('region', { name: 'Members' }).getByRole('listitem');

test('keyboard only: create a team, add a member and remove them', async ({ page }) => {
  await openTeams(page);
  await page.getByRole('button', { name: 'New team' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New team' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Support desk');
  await expect(dialog.getByRole('textbox', { name: 'Key' })).toHaveValue('SD');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/teams\/SD$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Support desk' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Created team Support desk.');

  const picker = page.getByRole('combobox', { name: 'Add a member' });
  await picker.focus();
  await picker.selectOption({ label: 'Triage bot' });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Add member', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(members(page)).toHaveText([/Triage bot/]);
  await expect(page.getByRole('status')).toHaveText('Added Triage bot to Support desk.');

  await page.getByRole('button', { name: 'Remove Triage bot' }).focus();
  await page.keyboard.press('Enter');
  await expect(members(page)).toHaveCount(0);
  await expect(picker).toBeFocused();

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Support desk' })).toBeVisible();
  await page.goto('/teams');
  await expect(page.locator('[data-team]')).toHaveText([/Support desk/, /Web/]);
});

test("a team with projects can't be deleted; an empty one can", async ({ page }) => {
  await openTeams(page);
  await page.getByRole('link', { name: 'Web', exact: true }).click();
  await expect(
    page.getByRole('main').getByRole('region', { name: 'Projects' }).getByRole('link'),
  ).toHaveText(['Website']);
  await page.getByRole('button', { name: 'More actions for Web' }).click();
  await page.getByRole('menuitem', { name: 'Delete team' }).click();
  const blocked = page.getByRole('dialog', { name: '“Web” still has projects' });
  await expect(blocked).toContainText('Move its project out of the team first.');
  await blocked.getByRole('button', { name: 'OK' }).click();
  await expect(blocked).toBeHidden();

  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Teams', exact: true })
    .click();
  await page.getByRole('button', { name: 'New team' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Temp');
  await page.getByRole('button', { name: 'Create team' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Temp' })).toBeVisible();
  await page.getByRole('button', { name: 'More actions for Temp' }).click();
  await page.getByRole('menuitem', { name: 'Delete team' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete team “Temp”?' });
  await expect(confirm.getByRole('button', { name: 'Keep team' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete team' }).click();
  await expect(page).toHaveURL(/\/teams$/);
  await expect(page.locator('[data-team]')).toHaveText([/Web/]);
});

for (const theme of THEMES) {
  test(`teams have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openTeams(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'New team' }).click();
    await expect(page.getByRole('dialog', { name: 'New team' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto('/teams/WEB');
    await expect(page.getByRole('heading', { level: 1, name: 'Web' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test("keyboard only: open an item from a team's active work", async ({ page }) => {
  await openTeams(page);
  await page.goto('/teams/WEB');
  const active = page.getByRole('main').getByRole('region', { name: 'Active work' });
  await expect(active.getByRole('link')).toHaveText([
    'Write the landing page copy',
    'Set up the contact form',
    'Pick the hero illustration',
  ]);
  await active.getByRole('link', { name: 'Set up the contact form' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
});

test('the whole team row opens the team', async ({ page }) => {
  await openTeams(page);
  const row = page.locator('main li', {
    has: page.getByRole('link', { name: 'Web', exact: true }),
  });
  const box = (await row.boundingBox())!;
  // Near the end of the row, on the chevron rather than the name.
  await row.click({ position: { x: box.width - 12, y: box.height / 2 } });
  await expect(page).toHaveURL(/\/teams\/WEB$/);
});
