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
