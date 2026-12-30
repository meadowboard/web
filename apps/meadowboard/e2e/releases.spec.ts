import { expect, test, type Page } from '@playwright/test';
import {
  pickBulk,
  expectNoAxeViolations,
  openApp,
  propertyButton,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
} from './fixtures.ts';

const release = (id: string, name: string, extra: Record<string, unknown> = {}): SeedRecord => ({
  kind: 'release',
  record: {
    id,
    project_id: 'p1',
    name,
    description_md: '',
    starts_on: null,
    target_on: null,
    released_at: null,
    version: 1,
    ...extra,
  },
});

/** Two releases; items i1 (in progress) and i4 (done) are in 1.0. */
const WORKSPACE: SeedRecord[] = [
  ...SAMPLE_WORKSPACE.map((r) =>
    r.kind === 'item' && (r.record.id === 'i1' || r.record.id === 'i4')
      ? { ...r, record: { ...r.record, release_id: 'r1' } }
      : r,
  ),
  release('r1', '1.0', { target_on: '2099-01-15' }),
  release('r2', '1.1', { target_on: '2099-03-01' }),
];

async function openReleases(page: Page) {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  await page.getByRole('button', { name: 'More project actions' }).click();
  await page.getByRole('menuitem', { name: 'Releases' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Releases' })).toBeVisible();
}

const unreleased = (page: Page) =>
  page.getByRole('region', { name: /Unreleased/ }).getByRole('heading', { level: 3 });
const released = (page: Page) =>
  page.getByRole('region', { name: /^Released/ }).getByRole('heading', { level: 3 });

test('keyboard only: create a release, then release 1.0 and move its unfinished item', async ({
  page,
}) => {
  await openReleases(page);
  await expect(unreleased(page)).toHaveText(['1.0', '1.1']);
  await expect(page.getByRole('progressbar', { name: 'Progress of 1.0' })).toBeVisible();

  await page.getByRole('button', { name: 'New release' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New release' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('2.0');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(unreleased(page)).toHaveText(['1.0', '1.1', '2.0']);
  await expect(page.getByRole('status')).toHaveText('Created release 2.0.');

  await page.getByRole('button', { name: 'Release 1.0' }).focus();
  await page.keyboard.press('Enter');
  const ship = page.getByRole('dialog', { name: 'Release “1.0”?' });
  await expect(ship).toContainText("1 item in it isn't finished yet.");
  await expect(ship.getByRole('radio', { name: 'Move to 1.1' })).toBeChecked();
  await page.getByRole('button', { name: 'Mark as released' }).focus();
  await page.keyboard.press('Enter');
  await expect(ship).toBeHidden();
  await expect(released(page)).toHaveText(['1.0']);
  await expect(unreleased(page)).toHaveText(['1.1', '2.0']);
  await expect(page.getByRole('heading', { level: 3, name: '1.0' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Marked 1.0 as released.');

  // The unfinished item moved to 1.1; the done one stayed with 1.0.
  await expect(
    page.locator('[data-release]').filter({ hasText: '1.1' }).locator('.progress-text'),
  ).toHaveText('1 open item, none done');

  await page.reload();
  await expect(released(page)).toHaveText(['1.0']);
});

test('mark a release as unreleased again and delete one, from its menu', async ({ page }) => {
  await openReleases(page);
  await page.getByRole('button', { name: 'Release 1.1' }).click();
  await page.getByRole('button', { name: 'Mark as released' }).click();
  await expect(released(page)).toHaveText(['1.1']);

  await page.getByRole('button', { name: 'More actions for 1.1' }).click();
  await page.getByRole('menuitem', { name: 'Mark as unreleased' }).click();
  await expect(unreleased(page)).toHaveText(['1.0', '1.1']);

  await page.getByRole('button', { name: 'More actions for 1.0' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete release “1.0”?' });
  await expect(confirm.getByRole('button', { name: 'Keep release' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete release' }).click();
  await expect(unreleased(page)).toHaveText(['1.1']);
  await expect(page.getByRole('button', { name: 'New release' })).toBeFocused();
});

test('keyboard only: draft release notes from finished items and read them on the release', async ({
  page,
}) => {
  await openReleases(page);
  await page.getByRole('button', { name: 'More actions for 1.0' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Edit' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit release “1.0”' });
  await dialog.getByRole('button', { name: 'Draft from finished items' }).focus();
  await page.keyboard.press('Enter');
  const notes = dialog.getByRole('textbox', { name: 'Release notes' });
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue('- Register the domain (WEB-4)');
  await page.keyboard.press('End');
  await page.keyboard.type(' for good');
  await dialog.getByRole('button', { name: 'Save release' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  const summary = page.getByText('Release notes', { exact: true });
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Register the domain (WEB-4) for good' }),
  ).toBeVisible();
});

for (const theme of THEMES) {
  test(`releases have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openReleases(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Release 1.0' }).click();
    await expect(page.getByRole('dialog', { name: 'Release “1.0”?' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    // The edit dialog with its notes field, and a release with notes open.
    await page.getByRole('button', { name: 'More actions for 1.1' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit release “1.1”' });
    await dialog.getByRole('textbox', { name: 'Release notes' }).fill('### New\n\n- Offline mode');
    await expectNoAxeViolations(page);
    await dialog.getByRole('button', { name: 'Save release' }).click();
    await expect(dialog).toBeHidden();
    await page.locator('[data-release-notes] summary').click();
    await expect(page.getByRole('heading', { name: 'New', exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: put an item in a release from the item page', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB/items/i2');
  await propertyButton(page, 'Release').focus();
  await page.keyboard.press('Enter');
  // Unreleased first, soonest first.
  await expect(page.getByRole('group', { name: 'Unreleased' }).getByRole('option')).toHaveText([
    /^1\.0/,
    /^1\.1/,
  ]);
  await page.getByRole('combobox', { name: 'Release' }).fill('1.0');
  await page.keyboard.press('Enter');
  await expect(propertyButton(page, 'Release')).toHaveAccessibleName(/^Release\s+1\.0$/);
  await expect(page.getByRole('status')).toHaveText('Release set to 1.0.');
  await page.goto('/projects/WEB/releases');
  await expect(
    page.locator('[data-release]').filter({ hasText: '1.0' }).locator('.progress-text'),
  ).toHaveText('2 open items, 1 done');
});

test('keyboard only: add several items to a release and a cycle at once', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...WORKSPACE,
    {
      kind: 'cycle',
      record: {
        id: 'c1',
        project_id: 'p1',
        name: 'Sprint 9',
        starts_on: '2099-01-05',
        ends_on: '2099-01-16',
        version: 1,
      },
    },
  ]);
  await page.goto('/projects/WEB');
  const bulk = page.getByRole('toolbar', { name: 'Change several items' });
  await page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }).focus();
  await page.keyboard.press('Space');
  await expectNoAxeViolations(page);
  await pickBulk(page, 'Release', '1.1');
  await expect(page.getByRole('status')).toHaveText('Added 2 items to 1.1.');
  await expect(bulk).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: 'Select WEB-3 Set up the contact form' }),
  ).toBeFocused();

  await page.getByRole('checkbox', { name: 'Select WEB-2 Pick the hero illustration' }).focus();
  await page.keyboard.press('Space');
  await pickBulk(page, 'Cycle', 'Sprint 9');
  await expect(page.getByRole('status')).toHaveText('Moved 1 item to Sprint 9.');

  // Both changes outlive a reload, as the item page shows.
  await page.reload();
  await page.getByRole('link', { name: 'Pick the hero illustration' }).click();
  await expect(propertyButton(page, 'Release')).toHaveAccessibleName(/^Release\s+1\.1$/);
  await expect(propertyButton(page, 'Cycle')).toHaveAccessibleName(/^Cycle\s+Sprint 9$/);
});

test('keyboard only: favourite a release and come back to it from the sidebar', async ({
  page,
}) => {
  await openReleases(page);
  const star = page.getByRole('button', { name: 'Favourite 1.1' });
  await star.focus();
  await page.keyboard.press('Enter');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status')).toHaveText('Added 1.1 to favourites.');
  await expectNoAxeViolations(page);

  // The sidebar is a drawer on phones; open the page wide enough to show it.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/projects/WEB');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const link = nav
    .getByRole('region', { name: 'Favourites' })
    .getByRole('link', { name: 'WEB 1.1' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/releases\?release=r2$/);
  await expect(page.getByRole('heading', { level: 3, name: '1.1' })).toBeFocused();
});

test('keyboard only: show more of a long list of releases', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, [
    ...SAMPLE_WORKSPACE,
    ...Array.from({ length: 13 }, (_, n) =>
      release(`old${n}`, `0.${n}`, {
        released_at: `2026-0${n < 9 ? 1 : 2}-1${n % 9}T10:00:00Z`,
      }),
    ),
  ]);
  await page.goto('/projects/WEB/releases');
  await expect(released(page)).toHaveCount(10);
  const more = page.getByRole('button', { name: 'Show 3 more' });
  await expectNoAxeViolations(page);
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(released(page)).toHaveCount(13);
  await expect(more).toBeHidden();
  await expect(released(page).nth(10)).toBeFocused();

  // A link to a release past the cap still finds it.
  const last = (await released(page).last().textContent())!;
  const n = last.split('.')[1];
  await page.goto(`/projects/WEB/releases?release=old${n}`);
  await expect(page.getByRole('heading', { level: 3, name: last, exact: true })).toBeFocused();
});
