import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const id = (n: string) => `01938a00-0000-7000-8000-0000000000${n}`;
const OLGA = { id: id('a1'), kind: 'human', display_name: 'Olga' };
const KAI = { id: id('a2'), kind: 'human', display_name: 'Kai' };
const BOT = { id: id('a3'), kind: 'agent', display_name: 'Triage bot' };
const project = (n: string, key: string, name: string) => ({
  id: id(n),
  key,
  name,
  archived_at: null,
  version: 1,
});
const WEB = project('b1', 'WEB', 'Website');
const LAW = project('b2', 'LAW', 'Dispute');
const SNAPSHOT = {
  seq: 1,
  projects: [WEB, LAW],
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
  actors: [OLGA],
};
const deleted = (n: string, fields: Record<string, unknown>) => ({
  kind: 'item',
  id: id(n),
  project_id: WEB.id,
  item_id: null,
  reference: 'WEB-7',
  title: 'Password in the wrong place' as string | null,
  author_id: KAI.id,
  deleted_at: '2026-12-20T10:00:00Z',
  deleted_by: OLGA.id,
  erased_at: null as string | null,
  erased_by: null as string | null,
  held: false,
  ...fields,
});

type Mutation = { name: string; args: Record<string, string | boolean> };

/** A fake server that applies erasures and holds, for a person with `role`. */
async function fakeServer(
  page: Page,
  options: { role?: string; reject?: string; extra?: ReturnType<typeof deleted>[] } = {},
) {
  const role = options.role ?? 'owner';
  const mutations: Mutation[] = [];
  const queries: string[] = [];
  const content = [
    deleted('c1', {}),
    deleted('c2', { kind: 'comment', item_id: id('c9'), reference: 'WEB-3', title: null }),
    deleted('c3', { project_id: LAW.id, reference: 'LAW-1', title: 'Evidence', held: true }),
    ...(options.extra ?? []),
  ];
  let holds = [{ project_id: LAW.id, held_by: OLGA.id, held_at: '2026-12-01T10:00:00Z' }];
  const json = (status: number, body: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: JSON.stringify(body),
  });
  const denied = json(403, { reason_key: 'permission.denied' });
  const admin = role === 'owner' || role === 'admin';
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, { actor: OLGA, scopes: [], role }));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/members':
        return route.fulfill(
          json(200, {
            members: [{ actor: OLGA, role, joined_at: '2026-09-01T08:00:00Z' }],
            next_cursor: null,
          }),
        );
      case '/v1/actors':
        return route.fulfill(
          json(200, {
            actors: [
              { ...KAI, status: 'disabled' },
              { ...OLGA, status: 'active' },
              { ...BOT, status: 'active' },
            ],
            next_cursor: null,
          }),
        );
      case '/v1/erasure-holds':
        return route.fulfill(admin ? json(200, { holds }) : denied);
      case '/v1/deleted-content': {
        if (!admin) return route.fulfill(denied);
        queries.push(url.search);
        const erased = url.searchParams.get('erased');
        const projectId = url.searchParams.get('project_id');
        return route.fulfill(
          json(200, {
            deleted_content: content.filter(
              (entry) =>
                (erased === null || String(entry.erased_at !== null) === erased) &&
                (projectId === null || entry.project_id === projectId),
            ),
            next_cursor: null,
          }),
        );
      }
      case '/v1/mutations': {
        const { name, args } = route.request().postDataJSON() as Mutation;
        mutations.push({ name, args });
        if (options.reject) return route.fulfill(json(422, { reason_key: options.reject }));
        const entry = content.find(
          (c) => c.id === (args.item_id ?? args.comment_id ?? args.document_id ?? args.update_id),
        );
        if (entry) {
          entry.title = null;
          entry.erased_at = '2026-12-29T10:00:00Z';
          entry.erased_by = OLGA.id;
        }
        if (name === 'setErasureHold') {
          holds = holds.filter((hold) => hold.project_id !== args.project_id);
          if (args.held)
            holds.push({
              project_id: String(args.project_id),
              held_by: OLGA.id,
              held_at: '2026-12-29T10:00:00Z',
            });
        }
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      }
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return { mutations, queries };
}

const list = (page: Page, name: string) => page.getByRole('list', { name });
const CONTENT = 'Deleted content';

async function openErasure(page: Page) {
  await page.goto('/erasure');
  await expect(page.getByRole('heading', { level: 1, name: 'Erase data' })).toBeVisible();
  await expect(list(page, CONTENT).getByRole('listitem')).toHaveCount(3);
}

test('the settings lead to the page', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/members');
  await (await settingsNav(page)).getByRole('link', { name: 'Erase data' }).click();
  await expect(page).toHaveURL(/\/erasure$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Erase data' })).toBeVisible();
});

test('keyboard only: erase a deleted item after confirming', async ({ page }) => {
  const { mutations } = await fakeServer(page);
  await openErasure(page);
  await expect(list(page, CONTENT)).toContainText('Written by Kai');
  // A hold keeps the third one, so it has no button.
  await expect(list(page, CONTENT)).toContainText('Kept by a hold');
  await expect(list(page, CONTENT).getByRole('button')).toHaveCount(2);

  await page.getByRole('button', { name: 'Erase WEB-7 Password in the wrong place' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Erase WEB-7 Password in the wrong place?' });
  await expect(dialog).toContainText("can't be undone");
  // Cancel has focus first, so Enter alone never erases anything.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(mutations).toEqual([]);

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Erase for good' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list(page, CONTENT).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: CONTENT })).toBeFocused();
  expect(mutations).toEqual([{ name: 'eraseItem', args: { item_id: id('c1') } }]);

  await page.getByLabel('Show', { exact: true }).selectOption('erased');
  await expect(list(page, CONTENT).getByRole('listitem')).toHaveCount(1);
  await expect(list(page, CONTENT)).toContainText(/Erased .* by Olga/);
  await expect(list(page, CONTENT).getByRole('button')).toHaveCount(0);
});

test('deleted content is filtered by project and author', async ({ page }) => {
  const { queries } = await fakeServer(page);
  await openErasure(page);
  await page.getByLabel('Project', { exact: true }).selectOption({ label: 'Dispute' });
  await expect(list(page, CONTENT).getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Written by').selectOption({ label: 'Kai' });
  await expect
    .poll(() => queries.at(-1))
    .toBe(`?limit=50&project_id=${LAW.id}&author_id=${KAI.id}&erased=false`);
});

test('keyboard only: erase the personal data of someone who left', async ({ page }) => {
  const { mutations } = await fakeServer(page);
  await openErasure(page);
  // Members and agents aren't offered.
  await expect(list(page, 'People who left').getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Erase Kai' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Erase Kai?' })).toContainText('What they wrote');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'People who left' })).toBeFocused();
  await expect(page.getByText("Nobody's data is waiting to be erased.")).toBeVisible();
  await expect(list(page, CONTENT)).toContainText('Written by Erased person');
  expect(mutations).toEqual([{ name: 'erasePerson', args: { actor_id: KAI.id } }]);
});

test('keyboard only: an owner releases a hold and sets one', async ({ page }) => {
  const { mutations } = await fakeServer(page);
  await openErasure(page);
  await page.getByRole('button', { name: 'Release the hold on Dispute' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No project is on hold.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Projects on hold' })).toBeFocused();
  await page.getByLabel('Project to keep').selectOption({ label: 'Website' });
  await page.getByRole('button', { name: 'Put on hold' }).focus();
  await page.keyboard.press('Enter');
  await expect(list(page, 'Projects on hold')).toContainText('Website');
  expect(mutations).toEqual([
    { name: 'setErasureHold', args: { project_id: LAW.id, held: false } },
    { name: 'setErasureHold', args: { project_id: WEB.id, held: true } },
  ]);
});

test('an admin sees the holds but only owners change them', async ({ page }) => {
  await fakeServer(page, { role: 'admin' });
  await openErasure(page);
  await expect(list(page, 'Projects on hold')).toContainText('Dispute');
  await expect(page.getByRole('button', { name: /hold/ })).toHaveCount(0);
});

test('a member is told who can erase data', async ({ page }) => {
  await fakeServer(page, { role: 'member' });
  await page.goto('/erasure');
  await expect(page.getByText('Only owners and admins can erase data.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('a refused erasure says why', async ({ page }) => {
  await fakeServer(page, { reject: 'erasure.held' });
  await openErasure(page);
  await page.getByRole('button', { name: 'Erase Kai' }).click();
  await page.getByRole('button', { name: 'Erase for good' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('A project on hold');
  await expect(page.getByRole('button', { name: 'Erase Kai' })).toBeFocused();
});

test('offline, the buttons stay reachable and say why they do nothing', async ({
  page,
  context,
}) => {
  await fakeServer(page);
  await openErasure(page);
  await context.setOffline(true);
  const erase = page.getByRole('button', { name: 'Erase Kai' });
  await expect(erase).toHaveAttribute('aria-disabled', 'true');
  await expect(erase).toHaveAccessibleDescription("Available when you're online.");
  await erase.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`erasing has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openErasure(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Erase Kai' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('erasing is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/erasure?locale=en-XA');
  await expect(page.getByText('Kai', { exact: true }).last()).toBeVisible();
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

test('keyboard only: erase a deleted document and a deleted project update', async ({ page }) => {
  const { mutations } = await fakeServer(page, {
    extra: [
      deleted('c4', { kind: 'document', reference: 'WEB', title: 'Launch plan' }),
      deleted('c5', { kind: 'project_update', reference: 'WEB', title: null }),
    ],
  });
  await page.goto('/erasure');
  await expect(list(page, CONTENT).getByRole('listitem')).toHaveCount(5);

  const erase = async (name: string, body: RegExp) => {
    await page.getByRole('button', { name: `Erase ${name}` }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Erase ${name}?` });
    await expect(dialog).toContainText(body);
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Erase for good' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  };
  await erase('Document “Launch plan” in Website', /Every version of the document/);
  await erase('Project update in Website', /Its health stays/);
  await expect(list(page, CONTENT).getByRole('listitem')).toHaveCount(3);
  expect(mutations).toEqual([
    { name: 'eraseDocument', args: { document_id: id('c4') } },
    { name: 'eraseProjectUpdate', args: { update_id: id('c5') } },
  ]);
});
