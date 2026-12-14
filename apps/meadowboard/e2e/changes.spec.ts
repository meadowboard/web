import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES, sidebar } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const AGENT = {
  id: '01938a00-0000-7000-8000-0000000000b1',
  kind: 'agent',
  display_name: 'Setup agent',
};
const PETR = { id: '01938a00-0000-7000-8000-0000000000a2', kind: 'human', display_name: 'Petr' };
const PROJECT = { id: '01938a00-0000-7000-8000-000000000201', key: 'WEB', name: 'Website' };
const ME = { actor: JANA, scopes: [], role: 'admin' };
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
  actors: [JANA, PETR, AGENT],
};
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const SUPPORT = {
  id: '01938a00-0000-7000-8000-000000000c01',
  title: 'Set up a support desk',
  rationale_md: 'Support wants **one place** for customer tickets.',
  author_actor_id: AGENT.id,
  on_behalf_of_actor_id: PETR.id,
  status: 'open',
  steps: [
    {
      name: 'createLabel',
      version: 1,
      args: { label_id: 'l1', project_id: PROJECT.id, name: 'Billing' },
    },
    {
      name: 'updateWorkspaceSettings',
      version: 1,
      args: { fields: { timezone: 'Europe/Prague' } },
    },
  ],
  aliases: {},
  applied_by_actor_id: null,
  applied_at: null,
  applied_config_version: null,
  reverts_change_set_id: null,
  inverse_steps: null,
  created_at: minutesAgo(5),
  updated_at: minutesAgo(5),
  version: 1,
};
const PRIORITY = {
  ...SUPPORT,
  id: '01938a00-0000-7000-8000-000000000c02',
  title: 'Add a priority field',
  rationale_md: null,
  status: 'applied',
  applied_by_actor_id: JANA.id,
  applied_at: minutesAgo(60),
  applied_config_version: 6,
  // What applying it did: an applied set can no longer be previewed.
  applied_steps: [
    { index: 0, name: 'createLabel', irreversible: false, items_affected: 0, effects: [] },
    {
      index: 1,
      name: 'updateWorkspaceSettings',
      irreversible: false,
      items_affected: 0,
      effects: [
        {
          type: 'settings.updated',
          subject: { kind: 'settings', id: 'w' },
          payload: { settings: {}, changes: { timezone: { from: 'UTC', to: 'Europe/Prague' } } },
        },
      ],
    },
  ],
};
const SCHEMA = {
  kinds: [
    { kind: 'label', mutations: [{ name: 'createLabel', reasons: [] }] },
    { kind: 'settings', mutations: [{ name: 'updateWorkspaceSettings', reasons: [] }] },
  ],
};

const PREVIEW = {
  change_set_id: SUPPORT.id,
  config_version: 7,
  ok: false,
  steps: [
    {
      index: 0,
      name: 'createLabel',
      status: 'rejected',
      reason_key: 'label.name_taken',
      detail: null,
      irreversible: false,
      items_affected: 0,
      effects: [],
    },
    {
      index: 1,
      name: 'updateWorkspaceSettings',
      status: 'ok',
      reason_key: null,
      detail: null,
      irreversible: false,
      items_affected: 0,
      effects: [
        {
          type: 'settings.updated',
          subject: { kind: 'settings', id: 'w' },
          payload: { settings: {}, changes: { timezone: { from: 'UTC', to: 'Europe/Prague' } } },
        },
      ],
    },
  ],
};

/** A fake server; with `checked`, every step of the open set can be applied, and one moves items. */
async function fakeServer(page: Page, options: { checked?: boolean } = {}) {
  const mutations: { name: string; args: Record<string, unknown> }[] = [];
  type SetRecord = Omit<typeof SUPPORT, 'applied_by_actor_id' | 'applied_at'> & {
    applied_by_actor_id: string | null;
    applied_at: string | null;
  };
  let support: SetRecord = { ...SUPPORT };
  type RevertRecord = Omit<
    SetRecord,
    'rationale_md' | 'on_behalf_of_actor_id' | 'reverts_change_set_id'
  > & {
    rationale_md: string | null;
    on_behalf_of_actor_id: string | null;
    reverts_change_set_id: string | null;
  };
  let revert: RevertRecord | undefined;
  const checked = {
    ...PREVIEW,
    ok: true,
    steps: PREVIEW.steps.map((step) => ({
      ...step,
      status: 'ok',
      reason_key: null,
      items_affected: step.index === 0 ? 3 : 0,
    })),
  };
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v1/change-sets') {
      const status = url.searchParams.get('status');
      const sets = [support, PRIORITY].filter((set) => set.status === status);
      return route.fulfill(json(200, { change_sets: sets, next_cursor: null }));
    }
    if (url.pathname === `/v1/change-sets/${SUPPORT.id}/preview`) {
      // The preview follows the set's steps, so a removed step leaves it too.
      const base = options.checked ? checked : PREVIEW;
      const steps = support.steps.map((step, index) => ({
        ...base.steps.find((s) => s.name === step.name)!,
        index,
      }));
      return route.fulfill(
        json(200, { ...base, ok: steps.every((s) => s.status === 'ok'), steps }),
      );
    }
    if (url.pathname === '/v1/mutations') {
      const body = route.request().postDataJSON() as (typeof mutations)[number];
      mutations.push(body);
      if (body.name === 'revertChangeSet') {
        revert = {
          ...SUPPORT,
          id: body.args.revert_change_set_id as string,
          title: body.args.title as string,
          rationale_md: null,
          author_actor_id: JANA.id,
          on_behalf_of_actor_id: null,
          reverts_change_set_id: SUPPORT.id,
        };
        return route.fulfill(json(200, { status: 'applied', seq: 3 }));
      }
      if (body.name === 'updateChangeSet') {
        const fields = body.args.fields as Pick<SetRecord, 'steps'>;
        support = { ...support, steps: fields.steps, version: support.version + 1 };
        return route.fulfill(json(200, { status: 'applied', seq: 2 }));
      }
      support =
        body.name === 'applyChangeSet'
          ? {
              ...support,
              status: 'applied',
              applied_by_actor_id: JANA.id,
              applied_at: minutesAgo(0),
            }
          : { ...support, status: 'discarded', updated_at: minutesAgo(0) };
      return route.fulfill(json(200, { status: 'applied', seq: 2 }));
    }
    if (revert && url.pathname === `/v1/change-sets/${revert.id}`)
      return route.fulfill(json(200, revert));
    if (revert && url.pathname === `/v1/change-sets/${revert.id}/preview`)
      return route.fulfill(json(200, { ...checked, change_set_id: revert.id }));
    for (const set of [support, PRIORITY])
      if (url.pathname === `/v1/change-sets/${set.id}`) return route.fulfill(json(200, set));
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/config/schema':
        return route.fulfill(json(200, SCHEMA));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

async function openChanges(page: Page, path = '/changes') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
  await expect(page.getByRole('tab', { selected: true })).toBeVisible();
}

test('without a server, says changes are kept there instead of failing to load', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/v1/change-sets') requests.push(request.url());
  });
  await page.goto('/changes');
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
  await expect(
    page.getByText('Change sets are kept on the server.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText(/couldn’t be loaded/)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('the sidebar leads to changes and counts what waits for review', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/');
  const link = (await sidebar(page)).getByRole('link', { name: /Changes/ });
  await expect(link).toHaveAccessibleName('Changes 1 waiting for review');
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
});

test('on a phone the menu button says when changes wait for review', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await fakeServer(page);
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Open menu, 1 change waiting for review' });
  await expect(menu).toBeVisible();
  await expectNoAxeViolations(page);
  await menu.click();
  await page
    .getByRole('dialog', { name: 'Menu' })
    .getByRole('link', { name: 'Changes 1 waiting for review' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
});

test('keyboard only: switch tabs and open a change set', async ({ page }) => {
  await fakeServer(page);
  await openChanges(page);
  await expect(page.getByRole('tab', { name: 'Waiting (1)' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Waiting (1)' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Applied' })).toBeFocused();
  await expect(page).toHaveURL(/status=applied/);
  await expect(page.getByText('Applied by Jana')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Nothing discarded')).toBeVisible();
  await page.keyboard.press('Home');
  const row = page.getByRole('link', { name: /Set up a support desk/ });
  await expect(row).toContainText('Setup agent for Petr · 2 changes · 5 minutes ago');
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up a support desk' }),
  ).toBeVisible();
  await expect(page.getByText('Waiting for review', { exact: true })).toBeVisible();
  await expect(page.getByText('Adds 1 label. Changes 1 workspace setting.')).toBeVisible();
  await expect(page.locator('del', { hasText: 'UTC' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Labels, 1 change' })).toBeVisible();
  await page.getByRole('link', { name: 'Changes', exact: true }).last().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Changes' })).toBeVisible();
});

test('an applied change set shows what it changed, with the values before', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/changes/${PRIORITY.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Add a priority field' })).toBeVisible();
  await expect(page.getByText('Applied by Jana')).toBeVisible();
  await expect(page.locator('del', { hasText: 'UTC' })).toBeVisible();
  await expect(page.locator('ins', { hasText: 'Europe/Prague' })).toBeVisible();
});

test('keyboard only: jump to a step that cannot be applied', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/changes/${SUPPORT.id}`);
  const problems = page.getByRole('group', { name: '1 step can’t be applied' });
  await expect(problems).toContainText('The project already has a label with this name.');
  await expect(page.locator('.decision').getByRole('status')).toHaveText(
    '1 step can’t be applied. Remove it or discard the change set.',
  );
  await problems.getByRole('link', { name: 'Billing' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.mb-diff__subject :focus')).toHaveText('Billing');
});

test('keyboard only: apply a change set after confirming, then revert it', async ({ page }) => {
  const mutations = await fakeServer(page, { checked: true });
  await page.goto(`/changes/${SUPPORT.id}`);
  const state = page.locator('.decision').getByRole('status');
  await expect(state).toHaveText('Checked against the workspace as it is now.');
  await page.getByRole('button', { name: 'Apply 2 changes' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Apply 2 changes?' });
  await expect(dialog).toContainText('Billing: moves 3 items');
  await expect(dialog.getByRole('button', { name: 'Keep reviewing' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(state).toHaveText(/^Applied by Jana · /);
  await expect(state).toBeFocused();
  await expect(page.getByRole('button', { name: /^Apply/ })).toHaveCount(0);
  expect(mutations).toMatchObject([
    { name: 'applyChangeSet', args: { change_set_id: SUPPORT.id, expected_config_version: 7 } },
  ]);

  await page.locator('.decision').getByRole('button', { name: 'Revert' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Revert: Set up a support desk' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Undoes “Set up a support desk”' })).toBeVisible();
  expect(mutations.at(-1)).toMatchObject({
    name: 'revertChangeSet',
    args: { change_set_id: SUPPORT.id, title: 'Revert: Set up a support desk' },
  });
});

test('keyboard only: single-key shortcuts move between changes and apply after asking', async ({
  page,
}) => {
  const mutations = await fakeServer(page, { checked: true });
  await page.goto(`/changes/${SUPPORT.id}`);
  await expect(page.locator('.decision').getByRole('status')).toHaveText(
    'Checked against the workspace as it is now.',
  );
  const subjects = page.locator('.subject');
  await page.keyboard.press('j');
  await expect(subjects.first()).toBeFocused();
  await page.keyboard.press('j');
  await expect(subjects.nth(1)).toBeFocused();
  await page.keyboard.press('a');
  const dialog = page.getByRole('dialog', { name: 'Apply 2 changes?' });
  await expect(dialog.getByRole('button', { name: 'Keep reviewing' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(mutations).toEqual([]);
});

test('keyboard only: discard a change set', async ({ page }) => {
  const mutations = await fakeServer(page, { checked: true });
  await page.goto(`/changes/${SUPPORT.id}`);
  await page.getByRole('button', { name: 'Discard' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Discard “Set up a support desk”?' });
  await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.decision').getByRole('status')).toHaveText(/^Discarded /);
  expect(mutations.map((m) => m.name)).toEqual(['discardChangeSet']);
});

test('keyboard only: remove a step that cannot be applied', async ({ page }) => {
  const mutations = await fakeServer(page);
  await page.goto(`/changes/${SUPPORT.id}`);
  await expect(page.getByRole('heading', { name: '1 step can’t be applied' })).toBeVisible();
  await page.getByRole('button', { name: 'More for Billing' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Remove this step' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Removed “Billing”. 1 change left.',
  );
  await expect(page.getByRole('heading', { name: '1 step can’t be applied' })).toHaveCount(0);
  await expect(page.locator('.decision').getByRole('status')).toBeFocused();
  expect(mutations.map((m) => m.name)).toEqual(['updateChangeSet']);
  // The last step stays; discarding the set removes it.
  await expect(page.getByRole('button', { name: /^More for / })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('apply waits for steps that cannot be applied', async ({ page }) => {
  await fakeServer(page);
  await page.goto(`/changes/${SUPPORT.id}`);
  const apply = page.getByRole('button', { name: 'Apply 2 changes' });
  await expect(apply).toHaveAttribute('aria-disabled', 'true');
  await expect(apply).toHaveAccessibleDescription(
    '1 step can’t be applied. Remove it or discard the change set.',
  );
});

for (const theme of THEMES) {
  test(`changes have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openChanges(page);
    await expect(page.getByText('Set up a support desk')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto(`/changes/${SUPPORT.id}`);
    await expect(page.getByRole('heading', { name: 'Labels, 1 change' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto(`/changes/${PRIORITY.id}`);
    await expect(page.locator('.decision').getByRole('button', { name: 'Revert' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test(`the apply confirmation has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page, { checked: true });
    await page.goto(`/changes/${SUPPORT.id}`);
    await page.getByRole('button', { name: 'Apply 2 changes' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

async function untranslated(page: Page): Promise<string[]> {
  return page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || parent?.closest('[translate="no"], script, style')) continue;
      // Entry names and values are workspace data.
      if (parent?.matches('.mb-diff__subject, .mb-diff__changes ins, .mb-diff__changes del'))
        continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
}

test('changes are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/changes?locale=en-XA');
  await expect(page.getByText('Set up a support desk')).toBeVisible();
  expect(await untranslated(page)).toEqual([]);
  await page.goto(`/changes/${SUPPORT.id}?locale=en-XA`);
  await expect(page.locator('.mb-diff')).toBeVisible();
  expect(await untranslated(page)).toEqual([]);
});

test('on a phone the decision bar stays above the bottom bar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await fakeServer(page);
  await openChanges(page);
  await page.getByRole('link', { name: /Set up a support desk/ }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up a support desk' }),
  ).toBeVisible();
  const apply = page.getByRole('button', { name: /^Apply/ });
  await expect(apply).toBeInViewport();
  // The button is what a tap at its centre reaches, not the bar of destinations over it.
  const box = (await apply.boundingBox())!;
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim() ?? '',
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(hit).toMatch(/^Apply/);
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
});

test('the decision bar never hides the focused control', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 });
  await fakeServer(page);
  await openChanges(page);
  await page.getByRole('link', { name: /Set up a support desk/ }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up a support desk' }),
  ).toBeVisible();
  const covered: string[] = [];
  for (let step = 0; step < 60; step++) {
    await page.keyboard.press('Tab');
    const hidden = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const bars = [...document.querySelectorAll('.decision, .bottom-bar')];
      if (!active || bars.some((bar) => bar.contains(active))) return undefined;
      const box = active.getBoundingClientRect();
      if (box.height === 0) return undefined;
      // Hidden when it lies wholly below the top of a bar that spans it.
      const under = bars.some((bar) => {
        const b = bar.getBoundingClientRect();
        return box.top >= b.top - 1 && box.left >= b.left - 1 && box.right <= b.right + 1;
      });
      return under ? active.outerHTML.slice(0, 120) : undefined;
    });
    if (hidden) covered.push(hidden);
  }
  expect(covered).toEqual([]);
});
