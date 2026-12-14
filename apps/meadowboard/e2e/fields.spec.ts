import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const field = (id: string, key: string, name: string, position: number) => ({
  id,
  project_id: null,
  key,
  name,
  type: 'text',
  options: [],
  position,
  archived_at: null,
  version: 1,
});
const PROJECT = {
  id: '01938a00-0000-7000-8000-000000000201',
  key: 'WEB',
  name: 'Website',
  visibility: 'workspace',
  archived_at: null,
};
const CUSTOMER = field('01938a00-0000-7000-8000-000000000f01', 'customer', 'Customer', 0);
const BUDGET = {
  ...field('01938a00-0000-7000-8000-000000000f02', 'budget', 'Budget', 10),
  type: 'number',
};

/**
 * A fake server that answers field mutations like the real one: applied, then the event on the
 * stream. `role` decides whether Jana may change fields.
 */
async function fakeServer(page: Page, role: 'owner' | 'member' = 'owner') {
  const mutations: { name: string; args: Record<string, unknown> }[] = [];
  const fields = new Map([CUSTOMER, BUDGET].map((f) => [f.id, { ...f }]));
  let socket: WebSocketRoute | undefined;
  let seq = 1;
  const emit = (type: string, id: string, payload: Record<string, unknown>) =>
    socket?.send(
      JSON.stringify({
        type: 'event',
        event: {
          seq: ++seq,
          id: `e${seq}`,
          type,
          schema_version: 1,
          workspace_id: 'w',
          occurred_at: new Date().toISOString(),
          actor: { id: JANA.id, kind: 'human' },
          subject: { kind: 'field', id },
          payload,
        },
      }),
    );
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v1/mutations') {
      const body = route.request().postDataJSON() as (typeof mutations)[number];
      mutations.push(body);
      const id = body.args.field_id as string;
      if (body.name === 'createField') {
        const created: Record<string, unknown> = {
          options: [],
          ...body.args,
          id,
          position: 20,
          archived_at: null,
          version: 1,
        };
        delete created.field_id;
        fields.set(id, created as unknown as typeof CUSTOMER);
        await route.fulfill(json(200, { status: 'applied', seq: seq + 1 }));
        emit('field.created', id, { field: created });
        return;
      }
      if (body.name === 'reorderFields') {
        // Listed fields first, the rest after in their current order; positions from 0.
        const listed = body.args.field_ids as string[];
        const current = [...fields.values()].sort((a, b) => a.position - b.position);
        const order = [...listed, ...current.map((f) => f.id).filter((f) => !listed.includes(f))];
        await route.fulfill(json(200, { status: 'applied', seq: seq + 1 }));
        order.forEach((fieldId, position) => {
          const before = fields.get(fieldId)!;
          if (before.position === position) return;
          fields.set(fieldId, { ...before, position, version: before.version + 1 });
          emit('field.updated', fieldId, {
            changes: { position: { from: before.position, to: position } },
            version: before.version + 1,
          });
        });
        return;
      }
      if (body.name === 'updateField') {
        const before = fields.get(id)!;
        const changes = Object.fromEntries(
          Object.entries(body.args.fields as Record<string, unknown>).map(([k, v]) => [
            k,
            { from: (before as Record<string, unknown>)[k], to: v },
          ]),
        );
        fields.set(id, { ...before, ...(body.args.fields as object) });
        await route.fulfill(json(200, { status: 'applied', seq: seq + 1 }));
        emit('field.updated', id, { changes, version: before.version + 1 });
        return;
      }
      await route.fulfill(json(200, { status: 'applied', seq: seq + 1 }));
      emit(body.name === 'archiveField' ? 'field.archived' : 'field.unarchived', id, {});
      return;
    }
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, { actor: JANA, scopes: [], role }));
      case '/v1/sync/snapshot':
        return route.fulfill(
          json(200, {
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
            actors: [JANA],
            fields: [...fields.values()],
          }),
        );
      case '/v1/change-sets':
        return route.fulfill(json(200, { change_sets: [], next_cursor: null }));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (ws) => {
    socket = ws;
    ws.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

const projectRows = (page: Page) =>
  page.getByRole('list', { name: 'Project fields' }).getByRole('listitem');

const rows = (page: Page) => page.getByRole('list', { name: 'Fields' }).getByRole('listitem');

async function openFields(page: Page) {
  await page.goto('/fields');
  await expect(page.getByRole('heading', { level: 1, name: 'Fields' })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
}

test('the settings navigation leads to fields', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/members');
  const nav = await settingsNav(page);
  await nav.getByRole('link', { name: 'Fields' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fields' })).toBeVisible();
});

test('keyboard only: create a single-choice field with two options', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openFields(page);
  await page.getByRole('button', { name: 'New field' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New field' });
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await page.keyboard.type('Severity level');
  await expect(dialog.getByLabel('Key')).toHaveValue('severity_level');
  await dialog.getByRole('radio', { name: /Single choice/ }).check();
  const first = dialog.getByRole('textbox', { name: 'Option 1' });
  await first.focus();
  await page.keyboard.type('Low');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Option 2' })).toBeFocused();
  await page.keyboard.type('High');
  await dialog.getByRole('button', { name: 'Create field' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(2)).toContainText('Severity level');
  await expect(rows(page).nth(2)).toContainText('Single choice · 2 options');
  expect(mutations[0]).toMatchObject({
    name: 'createField',
    args: {
      project_id: null,
      key: 'severity_level',
      name: 'Severity level',
      type: 'select',
      options: [{ name: 'Low' }, { name: 'High' }],
    },
  });
});

test('a key another field has is refused before saving', async ({ page }) => {
  await fakeServer(page);
  await openFields(page);
  await page.getByRole('button', { name: 'New field' }).click();
  const dialog = page.getByRole('dialog', { name: 'New field' });
  await dialog.getByLabel('Name').fill('Customer');
  await expect(dialog.getByText('Another field already uses the key customer.')).toBeVisible();
});

test('drag a field above another with the mouse', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openFields(page);
  const budget = await rows(page).nth(1).boundingBox();
  const customer = await rows(page).first().boundingBox();
  await page.mouse.move(budget!.x + 40, budget!.y + budget!.height / 2);
  await page.mouse.down();
  await page.mouse.move(budget!.x + 40, budget!.y + 4, { steps: 3 });
  await page.mouse.move(customer!.x + 40, customer!.y + 4, { steps: 5 });
  await page.mouse.up();
  await expect(rows(page).first()).toContainText('Budget');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Budget moved to position 1 of 2.',
  );
  expect(mutations.map((m) => [m.name, m.args])).toEqual([
    ['reorderFields', { project_id: null, field_ids: [BUDGET.id, CUSTOMER.id] }],
  ]);
});

test('keyboard only: reorder with Alt+Down, then archive and undo', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openFields(page);
  await rows(page).first().focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(rows(page).first()).toContainText('Budget');
  await expect(rows(page).nth(1)).toBeFocused();
  expect(mutations).toEqual([
    expect.objectContaining({
      name: 'reorderFields',
      args: { project_id: null, field_ids: [BUDGET.id, CUSTOMER.id] },
    }),
  ]);

  await page.getByRole('button', { name: 'More for Customer' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Archive' }).focus();
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByText('Archived fields (1)')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(2);
});

test("keyboard only: add a field to a project's settings", async ({ page }) => {
  const mutations = await fakeServer(page, 'member');
  await page.goto('/projects/WEB/settings');
  const section = page.getByRole('region', { name: 'Fields' });
  await expect(
    section.getByRole('list', { name: 'From the workspace' }).getByRole('listitem'),
  ).toHaveCount(2);
  await expect(section.getByText('No fields yet')).toBeVisible();
  await section.getByRole('button', { name: 'New field' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New field' });
  await page.keyboard.type('Customer');
  await expect(dialog.getByText('Another field already uses the key customer.')).toBeVisible();
  await dialog.getByLabel('Name').fill('Contract');
  await dialog.getByRole('button', { name: 'Create field' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(projectRows(page)).toHaveCount(1);
  expect(mutations[0]).toMatchObject({
    name: 'createField',
    args: { project_id: PROJECT.id, key: 'contract', name: 'Contract', type: 'text' },
  });
  await expectNoAxeViolations(page);
});

test('without a server, says fields are changed there instead of naming a role', async ({
  page,
}) => {
  await page.goto('/fields');
  await expect(page.getByRole('heading', { level: 1, name: 'Fields' })).toBeVisible();
  await expect(page.getByText('Fields are kept on the server.', { exact: false })).toBeVisible();
  await expect(page.getByText('Only owners and admins can change workspace fields.')).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: 'New field' })).toHaveCount(0);
  // Without a server nothing is known about the fields, so there is no "No fields yet" either.
  await expect(page.getByText('No fields yet')).toHaveCount(0);
  await expect(page.getByText(/^Add one for/)).toHaveCount(0);
});

test('members see the fields without changing them', async ({ page }) => {
  await fakeServer(page, 'member');
  await openFields(page);
  await expect(page.getByText('Only owners and admins can change workspace fields.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New field' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^More for/ })).toHaveCount(0);
});

for (const theme of THEMES) {
  test(`fields have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openFields(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'New field' }).click();
    const dialog = page.getByRole('dialog', { name: 'New field' });
    await dialog.getByRole('radio', { name: /Multiple choice/ }).check();
    await expect(dialog.getByRole('textbox', { name: 'Option 1' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('fields are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/fields?locale=en-XA');
  await expect(page.locator('main ul.rows > li')).toHaveCount(2);
  const untranslated = await page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], .name')) continue;
      if (!/^⟦.*⟧$/su.test(text) && text !== '·') found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
