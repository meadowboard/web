import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES, sidebar } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'admin',
};
const PROJECT = {
  id: '01938a00-0000-7000-8000-0000000000f1',
  key: 'WEB',
  name: 'Website',
  description: null,
  lead_actor_id: null,
  archived_at: null,
  created_at: '2026-10-01T08:00:00Z',
  updated_at: '2026-10-01T08:00:00Z',
  version: 1,
};
const SNAPSHOT = {
  seq: 1,
  projects: [PROJECT],
  statuses: [],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};

/** A fake server where Jana is an admin; jobs finish on their first poll. */
async function fakeServer(page: Page, importProblems: unknown[] = []) {
  const requests: string[] = [];
  let dryRun = true;
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  const importJob = (status: string) => ({
    id: 'i1',
    status,
    dry_run: dryRun,
    created_at: '2026-12-05T08:00:00Z',
    counts: { projects: 1, items: 3 },
    problems: status === 'failed' ? importProblems : [],
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'POST') requests.push(`${url.pathname}${url.search}`);
    switch (`${method} ${url.pathname}`) {
      case 'GET /v1/me':
        return route.fulfill(json(200, ME));
      case 'GET /v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case 'GET /v1/members':
        return route.fulfill(
          json(200, {
            members: [{ actor: ME.actor, role: 'admin', joined_at: '2026-10-01T08:00:00Z' }],
            next_cursor: null,
          }),
        );
      case 'POST /v1/exports':
        return route.fulfill(
          json(202, { id: 'e1', status: 'running', created_at: '2026-12-05T08:00:00Z' }),
        );
      case 'GET /v1/exports/e1':
        return route.fulfill(
          json(200, {
            id: 'e1',
            status: 'ready',
            created_at: '2026-12-05T08:00:00Z',
            counts: { projects: 1, items: 3 },
            download_url: 'http://localhost/v1/exports/e1/download?token=abc',
            expires_at: '2026-12-12T08:00:00Z',
          }),
        );
      case 'POST /v1/imports':
        dryRun = url.searchParams.get('dry_run') === 'true';
        return route.fulfill(json(202, importJob('validating')));
      case 'GET /v1/imports/i1':
        return route.fulfill(json(200, importJob(importProblems.length > 0 ? 'failed' : 'done')));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return requests;
}

const FILE = {
  name: 'export.json',
  mimeType: 'application/json',
  buffer: Buffer.from('{"format":"meadowboard.export","format_version":1}'),
};

const LINEAR = {
  name: 'issues.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    [
      'ID,Team,Title,Description,Status,Priority,Creator,Assignee,Labels,Created',
      'WEB-1,Website,Fix header,,Done,High,Jana,,bug,2026-01-02T10:00:00.000Z',
      'MOB-3,Mobile,Offline mode,,Todo,Low,Jana,,,2026-01-03T10:00:00.000Z',
    ].join('\n'),
  ),
};

const SPREADSHEET = {
  name: 'Roadmap.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    ['Title,Status,Tags', 'Pricing page,Doing,web', 'Press kit,Ideas,'].join('\n'),
  ),
};

async function openPage(page: Page) {
  await page.goto('/export');
  await expect(page.getByRole('heading', { level: 1, name: 'Export and import' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Import', exact: true })).toBeVisible();
}

test('the sidebar leads to export and import', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects');
  await (await sidebar(page)).getByRole('link', { name: 'Settings', exact: true }).click();
  await (await settingsNav(page)).getByRole('link', { name: 'Export and import' }).click();
  await expect(page).toHaveURL(/\/export$/);
});

test('keyboard only: export one project and get the download link', async ({ page }) => {
  const requests = await fakeServer(page);
  await openPage(page);
  await page.getByRole('radio', { name: 'Only some projects' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Website' }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Export data' }).focus();
  await page.keyboard.press('Enter');
  const link = page.getByRole('link', { name: 'Download the export' });
  await expect(link).toBeVisible();
  // The result takes focus, so a screen reader reads it next.
  await expect(page.locator('.result')).toBeFocused();
  await expect(page.locator('.result')).toContainText('Ready: 1 project and 3 items.');
  await expect(link).toHaveAttribute('href', /\/v1\/exports\/e1\/download\?token=abc$/);
  expect(requests).toEqual(['/v1/exports']);
});

test('keyboard only: check a file, then import it', async ({ page }) => {
  const requests = await fakeServer(page);
  await openPage(page);
  await page.getByLabel('File to import').setInputFiles(FILE);
  await page.getByRole('button', { name: 'Check file' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('The file is fine. Importing adds: 1 project and 3 items.'),
  ).toBeVisible();
  const start = page.getByRole('button', { name: 'Import file', exact: true });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Imported: 1 project and 3 items.')).toBeVisible();
  expect(requests).toEqual([
    '/v1/imports?dry_run=true&id_conflict=reject',
    '/v1/imports?dry_run=false&id_conflict=reject',
  ]);
});

test('keyboard only: import a Linear CSV after changing a taken project key', async ({ page }) => {
  const requests = await fakeServer(page);
  await openPage(page);
  await page.getByLabel('File to import').setInputFiles(LINEAR);
  await expect(page.getByText('2 issues in 2 teams.', { exact: false })).toBeVisible();
  const key = page.getByLabel('Project key for Website');
  await expect(key).toHaveAccessibleDescription('A project here already has this key.');
  await key.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('site');
  await expect(key).toHaveValue('SITE');
  await expect(key).not.toHaveAttribute('aria-invalid');
  await page.getByRole('button', { name: 'Check file' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('The file is fine. Importing adds: 1 project and 3 items.'),
  ).toBeVisible();
  expect(requests).toEqual(['/v1/imports?dry_run=true&id_conflict=reject']);
});

test('keyboard only: import a spreadsheet saved as CSV', async ({ page }) => {
  const requests = await fakeServer(page);
  await openPage(page);
  await page.getByLabel('File to import').setInputFiles(SPREADSHEET);
  await expect(page.getByRole('group', { name: 'Rows from a spreadsheet' })).toBeVisible();
  await expect(page.getByText('2 rows in the file.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Project key for Roadmap')).toHaveValue('ROADMAP');
  await page.getByRole('button', { name: 'Check file' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('The file is fine. Importing adds: 1 project and 3 items.'),
  ).toBeVisible();
  expect(requests).toEqual(['/v1/imports?dry_run=true&id_conflict=reject']);
});

test('an import that fails lists its problems', async ({ page }) => {
  await fakeServer(page, [{ reason_key: 'import.team_key_taken', pointer: '/teams/0/key' }]);
  await openPage(page);
  await page.getByLabel('File to import').setInputFiles(FILE);
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText('1 problem stops the import:')).toBeVisible();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'A team here already uses this key.' }),
  ).toContainText('/teams/0/key');
});

for (const theme of THEMES) {
  test(`export and import have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page, [{ reason_key: 'import.invalid', pointer: '/items/0' }]);
    await openPage(page);
    await page.getByRole('radio', { name: 'Only some projects' }).check();
    await page.getByRole('checkbox', { name: 'Website' }).check();
    await page.getByRole('button', { name: 'Export data' }).click();
    await expect(page.getByRole('link', { name: 'Download the export' })).toBeVisible();
    await page.getByLabel('File to import').setInputFiles(FILE);
    await page.getByRole('button', { name: 'Check file' }).click();
    await expect(page.getByText('1 problem stops the import:')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test(`a Linear import has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openPage(page);
    await page.getByLabel('File to import').setInputFiles(LINEAR);
    await expect(page.getByLabel('Project key for Website')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expectNoAxeViolations(page);
  });
}

test('export and import are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page, [{ reason_key: 'import.invalid', pointer: '/items/0' }]);
  await page.goto('/export?locale=en-XA');
  await expect(page.locator('input[type="file"]')).toBeVisible();
  await page.locator('input[value="some"]').check();
  await page.locator(`input[value="${PROJECT.id}"]`).check();
  await page.locator('main form').first().locator('button[type="submit"]').click();
  await expect(page.locator('a[download]')).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(FILE);
  await page.locator('main form').nth(1).locator('button[type="submit"]').click();
  await expect(page.locator('.problems code')).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(LINEAR);
  await expect(page.locator('fieldset.keys .field-problem')).toBeVisible();
  const untranslated = await page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], script, style')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
