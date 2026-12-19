import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass,
// and the worker's "ready to work offline" announcement would race the ones checked here.
test.use({ serviceWorkers: 'block' });

const ME = { actor: { id: 'me', kind: 'human', display_name: 'Jana' }, scopes: [], role: 'member' };
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const SNAPSHOT = {
  seq: 3,
  projects: [{ id: 'p1', key: 'WEB', name: 'Website', visibility: 'workspace', archived_at: null }],
  statuses: [
    {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
    {
      id: 's2',
      project_id: 'p1',
      name_key: 'status.done',
      name: null,
      category: 'done',
      position: 1,
    },
  ],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [
    { id: 'i1', project_id: 'p1', number: 1, title: 'Fix login', status_id: 's1', version: 1 },
    { id: 'i2', project_id: 'p1', number: 2, title: 'Dark mode', status_id: 's1', version: 1 },
  ],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor, { id: 'bot', kind: 'agent', display_name: 'Triage bot' }],
};
/** A reason longer than six lines, with a link at its end. */
const LONG_REASON = [
  ...Array.from({ length: 8 }, (_, i) => `Step ${i + 1} of the plan needs tests.`),
  'See [the test plan](https://example.test/plan).',
].join('\n\n');
const PROPOSALS = [
  {
    id: 'pr1',
    item_id: 'i1',
    proposer_actor_id: 'bot',
    on_behalf_of_actor_id: 'me',
    mutation: { name: 'setStatus', version: 1, args: { item_id: 'i1', status_id: 's2' } },
    rationale_md: 'The fix is merged.',
    status: 'open',
    created_at: ago(12),
  },
  {
    id: 'pr2',
    item_id: null,
    proposer_actor_id: 'bot',
    mutation: { name: 'createItem', version: 1, args: { project_id: 'p1', title: 'Add tests' } },
    rationale_md: LONG_REASON,
    status: 'open',
    created_at: ago(9),
  },
  {
    id: 'pr3',
    item_id: 'i2',
    proposer_actor_id: 'bot',
    mutation: { name: 'setStatus', version: 1, args: { item_id: 'i2', status_id: 's2' } },
    status: 'open',
    created_at: ago(5),
  },
];
const NOTIFICATIONS = [
  {
    id: 'n1',
    reason: 'review_requested',
    event: {
      type: 'proposal.created',
      actor: { id: 'bot', kind: 'agent' },
      subject: { kind: 'proposal', id: 'pr1' },
      occurred_at: ago(5),
    },
    item_id: 'i1',
    created_at: ago(5),
    read_at: null,
  },
  {
    id: 'n2',
    reason: 'change_set_decided',
    event: {
      type: 'change_set.applied',
      actor: { id: 'bot', kind: 'agent' },
      subject: { kind: 'change_set', id: 'cs1' },
      occurred_at: ago(7),
    },
    item_id: null,
    created_at: ago(7),
    read_at: null,
  },
  // A read notification, so the checks below cover how read rows look too.
  {
    id: 'n3',
    reason: 'commented',
    event: {
      type: 'comment.added',
      actor: { id: 'bot', kind: 'agent' },
      subject: { kind: 'item', id: 'i2' },
      occurred_at: ago(60),
    },
    item_id: 'i2',
    created_at: ago(60),
    read_at: ago(30),
  },
];
const CHANGE_SET = {
  id: 'cs1',
  title: 'Support labels',
  rationale_md: null,
  author_actor_id: 'me',
  on_behalf_of_actor_id: null,
  status: 'applied',
  steps: [{ name: 'createLabel', version: 1, args: { label_id: 'l1', name: 'Billing' } }],
  aliases: {},
  applied_by_actor_id: 'bot',
  applied_at: ago(7),
  applied_config_version: 2,
  reverts_change_set_id: null,
  inverse_steps: null,
  created_at: ago(20),
  updated_at: ago(7),
  version: 2,
};

async function signedIn(page: Page) {
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill(json(ME));
    if (path === '/v1/projects')
      return route.fulfill(json({ projects: SNAPSHOT.projects, next_cursor: null }));
    if (path === '/v1/sync/snapshot') return route.fulfill(json(SNAPSHOT));
    if (path === '/v1/notifications')
      return route.fulfill(json({ notifications: NOTIFICATIONS, next_cursor: null }));
    if (path === '/v1/change-sets/cs1') return route.fulfill(json(CHANGE_SET));
    if (path === '/v1/proposals')
      return route.fulfill(json({ proposals: PROPOSALS, next_cursor: null }));
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{}' });
  });
  const sent: unknown[] = [];
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 3, heartbeat_seconds: 30 }));
    socket.onMessage((message) => sent.push(JSON.parse(String(message))));
  });
  await page.goto('/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  await expect(page.getByText('The fix is merged.')).toBeVisible();
  return sent;
}

test('keyboard only: approve a proposed change, then mark notifications read', async ({ page }) => {
  const sent = await signedIn(page);
  const approve = page.getByRole('button', {
    name: 'Approve Change the status of Fix login',
    exact: true,
  });
  await approve.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Approved: Change the status of Fix login.');
  await expect(
    page.getByRole('button', { name: 'Approve Create the item “Add tests”', exact: true }),
  ).toBeFocused();
  await expect
    .poll(() => sent.map((m) => (m as { mutation?: { name: string } }).mutation?.name))
    .toContain('approveProposal');

  await page.getByRole('button', { name: 'Mark all as read' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Marked all notifications as read.');
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeHidden();
});

test('a proposal shows the value now and the proposed one', async ({ page }) => {
  await signedIn(page);
  const changes = page
    .getByRole('listitem')
    .filter({ hasText: 'Change the status of Fix login' })
    .getByRole('list');
  // Screen readers get one sentence; the struck-through and proposed values are hidden from them.
  await expect(changes.getByRole('listitem')).toHaveCount(1);
  await expect(changes.getByRole('listitem')).toContainText('Status: To do to Done');
  await expect(changes.locator('del')).toHaveText('To do');
  await expect(changes.locator('ins')).toHaveText('Done');
});

test('keyboard only: E edits a proposed status change, then approves it', async ({ page }) => {
  const sent = await signedIn(page);
  await page
    .getByRole('button', { name: 'Approve Change the status of Fix login', exact: true })
    .focus();
  await page.keyboard.press('e');
  const dialog = page.getByRole('dialog', { name: 'Edit and approve' });
  await expect(dialog.getByRole('radio', { name: 'Done' })).toBeFocused();
  await expect(dialog.getByRole('radio', { name: 'Done' })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(dialog.getByRole('radio', { name: 'To do' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Approve', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Approved: Change the status of Fix login.');
  await expect
    .poll(() =>
      sent
        .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
        .filter((m) => m?.name === 'approveProposal')
        .map((m) => m!.args),
    )
    .toEqual([{ proposal_id: 'pr1', args: { item_id: 'i1', status_id: 's1' } }]);
});

test('keyboard only: N rejects a proposed change, saying why', async ({ page }) => {
  const sent = await signedIn(page);
  await page
    .getByRole('button', { name: 'Approve Change the status of Fix login', exact: true })
    .focus();
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Reject the proposal' });
  const reason = dialog.getByRole('textbox', { name: 'Tell the proposer why (optional)' });
  await expect(reason).toBeFocused();
  await page.keyboard.type('It is not done yet.');
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Rejected: Change the status of Fix login.');
  await expect(
    page.getByRole('button', { name: 'Approve Create the item “Add tests”', exact: true }),
  ).toBeFocused();
  await expect
    .poll(() =>
      sent
        .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
        .filter((m) => m?.name === 'rejectProposal')
        .map((m) => m!.args),
    )
    .toEqual([{ proposal_id: 'pr1', reason_md: 'It is not done yet.' }]);
});

test('keyboard only: Z takes back a rejection', async ({ page }) => {
  const sent = await signedIn(page);
  const approve = page.getByRole('button', {
    name: 'Approve Change the status of Fix login',
    exact: true,
  });
  await approve.focus();
  await page.keyboard.press('n');
  await page.keyboard.press('Control+Enter');
  await expect(approve).toBeHidden();
  await page.keyboard.press('z');
  await expect(approve).toBeFocused();
  await expect
    .poll(() =>
      sent
        .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
        .filter((m) => m?.name === 'reopenProposal')
        .map((m) => m!.args),
    )
    .toEqual([{ proposal_id: 'pr1' }]);
});

test('keyboard only: X selects two proposals, then approve them both at once', async ({ page }) => {
  const sent = await signedIn(page);
  await page
    .getByRole('button', { name: 'Approve Change the status of Fix login', exact: true })
    .focus();
  await page.keyboard.press('x');
  await page.keyboard.press('j');
  await page.keyboard.press('x');
  const bar = page.getByRole('group', { name: 'Decide on the selected proposals' });
  await expect(bar).toContainText('2 proposals selected');
  await bar.getByRole('button', { name: 'Approve all 2' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Approved 2 proposals.');
  await expect(bar).toBeHidden();
  await expect
    .poll(() =>
      sent
        .map((m) => (m as { mutation?: { name: string; args: { proposal_id: string } } }).mutation)
        .filter((m) => m?.name === 'approveProposal')
        .map((m) => m!.args.proposal_id),
    )
    .toEqual(['pr1', 'pr2']);
});

test('keyboard only: select every proposal shown, then reject them all at once', async ({
  page,
}) => {
  await signedIn(page);
  await page.goto('/inbox');
  await page.getByRole('button', { name: 'Select all 3 proposals' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('3 proposals selected.');
  const bar = page.getByRole('group', { name: 'Decide on the selected proposals' });
  await expect(bar).toContainText('3 proposals selected');
  await expect(page.getByRole('button', { name: 'Select all 3 proposals' })).toBeHidden();
  await expectNoAxeViolations(page);
  await bar.getByRole('button', { name: 'Reject all 3' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('keyboard only: a long reason shows six lines, then all of it', async ({ page }) => {
  await signedIn(page);
  const proposal = page.locator('[data-proposal="pr2"]');
  const more = proposal.getByRole('button', { name: 'Show more' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(proposal.getByText('Step 8 of the plan needs tests.')).not.toBeInViewport();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(proposal.getByRole('button', { name: 'Show less' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(proposal.getByRole('link', { name: 'the test plan' })).toBeVisible();
});

test('focus on a link in a clamped reason shows the whole reason', async ({ page }) => {
  await signedIn(page);
  const proposal = page.locator('[data-proposal="pr2"]');
  await proposal.getByRole('link', { name: 'the test plan' }).focus();
  await expect(proposal.getByRole('button', { name: 'Show less' })).toBeVisible();
  await expect(proposal.getByRole('link', { name: 'the test plan' })).toBeInViewport();
});

test('keyboard only: approve two status changes from one agent together', async ({ page }) => {
  const sent = await signedIn(page);
  const proposal = page.locator('[data-proposal="pr1"]');
  await expect(proposal).toContainText('1 more like this from Triage bot');
  await expect(page.locator('[data-proposal="pr2"]')).not.toContainText('more like this');
  await proposal.getByRole('button', { name: 'Approve all 2' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Approved 2 proposals.');
  await expect
    .poll(() =>
      sent
        .map((m) => (m as { mutation?: { name: string; args: { proposal_id: string } } }).mutation)
        .filter((m) => m?.name === 'approveProposal')
        .map((m) => m!.args.proposal_id),
    )
    .toEqual(['pr1', 'pr3']);
});

test('keyboard only: a link opens the queue filtered to one agent, and Clear filters', async ({
  page,
}) => {
  await signedIn(page);
  await page.goto('/inbox?agent=bot');
  const filters = page.getByRole('group', { name: 'Filter proposals' });
  await expect(filters.getByRole('button', { name: 'Agent' })).toContainText('Agent: Triage bot');
  await expect(page.getByText('3 of 3 proposals shown')).toBeVisible();
  await expectNoAxeViolations(page);
  await filters.getByRole('button', { name: 'Clear filters' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByText('3 proposals waiting, oldest first')).toBeVisible();
  // With one agent and one project there is nothing to filter by.
  await expect(filters).toBeHidden();
});

test('keyboard only: open the recent activity of the item a proposal changes', async ({ page }) => {
  await signedIn(page);
  await page.route('**/v1/items/i1/events?*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        events: [
          {
            seq: 1,
            id: 'e1',
            type: 'item.created',
            schema_version: 1,
            workspace_id: 'w1',
            occurred_at: ago(60),
            actor: { id: 'me', kind: 'human' },
            subject: { kind: 'item', id: 'i1' },
            payload: { item: SNAPSHOT.items[0] },
          },
        ],
        next_cursor: 'older',
      }),
    }),
  );
  const context = page.locator('[data-proposal="pr1"] details.context');
  await context.getByText('Recent activity on this item').focus();
  await page.keyboard.press('Enter');
  await expect(context.getByText('created the item')).toBeVisible();
  // An excerpt: no heading of its own and no way to page back.
  await expect(context.getByRole('heading')).toHaveCount(0);
  await expect(context.getByRole('button', { name: /older/i })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('keyboard only: open a decided change set from the inbox, which marks it read', async ({
  page,
}) => {
  const sent = await signedIn(page);
  const link = page.getByRole('link', {
    name: 'Triage bot applied your change set “Support labels”',
  });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/changes\/cs1$/);
  await expect(page.getByRole('heading', { level: 1, name: /Support labels/ })).toBeVisible();
  await expect
    .poll(() =>
      sent
        .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
        .filter((m) => m?.name === 'markNotificationsRead')
        .map((m) => m!.args),
    )
    .toEqual([{ notification_ids: ['n2'] }]);
});

const readMarks = (sent: unknown[]) =>
  sent
    .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
    .filter((m) => m?.name === 'markNotificationsRead')
    .map((m) => m!.args);

test('keyboard only: mark one notification read without opening it', async ({ page }) => {
  const sent = await signedIn(page);
  const mark = page.getByRole('button', { name: 'Mark as read' }).first();
  await expect(mark).toHaveAccessibleDescription('Triage bot proposed a change to Fix login');
  await mark.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => readMarks(sent)).toEqual([{ notification_ids: ['n1'] }]);
  await expect(page.getByRole('button', { name: 'Mark as read' })).toHaveCount(1);
  await expect(
    page.getByRole('link', { name: 'Triage bot proposed a change to Fix login' }),
  ).toBeFocused();
});

test('keyboard only: E archives a notification, and Undo brings it back', async ({ page }) => {
  const sent = await signedIn(page);
  const archives = () =>
    sent
      .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
      .filter((m) => m?.name === 'archiveNotifications' || m?.name === 'unarchiveNotifications')
      .map((m) => m!.name);
  const link = page.getByRole('link', { name: 'Triage bot commented on Dark mode' });
  await link.focus();
  await page.keyboard.press('e');
  await expect(link).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Archived the notification.');
  await expect.poll(archives).toEqual(['archiveNotifications']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(link).toBeVisible();
  await expect.poll(archives).toEqual(['archiveNotifications', 'unarchiveNotifications']);
});

test('keyboard only: H snoozes a notification until tomorrow morning', async ({ page }) => {
  const sent = await signedIn(page);
  const snoozes = () =>
    sent
      .map((m) => (m as { mutation?: { name: string; args: { until?: string } } }).mutation)
      .filter((m) => m?.name === 'snoozeNotifications');
  const link = page.getByRole('link', { name: 'Triage bot commented on Dark mode' });
  await link.focus();
  await page.keyboard.press('h');
  await expect(page.getByRole('menuitem', { name: 'In 3 hours' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(link).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(/^Snoozed until .+\.$/);
  await expect.poll(() => snoozes().length).toBe(1);
  expect(new Date(snoozes()[0]!.args.until!).getHours()).toBe(9);
});

/** Drags a row sideways by `share` of its width, pausing before letting go. */
async function swipe(page: Page, row: Locator, share: number) {
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const x = box.x + box.width * 0.3;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(x + (box.width * share * step) / 10, y);
  }
  await page.waitForTimeout(100);
  await page.mouse.up();
}

test('on a phone, swiping an unread notification toward the end marks it read', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  const sent = await signedIn(page);
  const row = page.getByRole('listitem').filter({ hasText: 'applied your change set' });
  await swipe(page, row, 0.6);
  await expect.poll(() => readMarks(sent)).toEqual([{ notification_ids: ['n2'] }]);
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(row.getByText('Unread', { exact: true })).toHaveCount(0);
});

test('on a phone, a short swipe leaves the mark read button showing to tap', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout');
  const sent = await signedIn(page);
  const row = page.getByRole('listitem').filter({ hasText: 'applied your change set' });
  await swipe(page, row, 0.25);
  await expect(page).toHaveURL(/\/inbox$/);
  expect(readMarks(sent)).toEqual([]);
  const revealed = row.locator('[data-swipe-action]');
  await expect(revealed).toBeVisible();
  await revealed.click();
  await expect.poll(() => readMarks(sent)).toEqual([{ notification_ids: ['n2'] }]);
  await expect(revealed).toBeHidden();
});

for (const theme of THEMES) {
  test(`the inbox has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await signedIn(page);
    await expectNoAxeViolations(page);
    // Again with a proposal selected, so the batch bar is checked too.
    await page.getByRole('checkbox', { name: 'Select Change the status of Fix login' }).check();
    await expect(
      page.getByRole('group', { name: 'Decide on the selected proposals' }),
    ).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

/** Opens Fix login from the inbox, so its proposal shows on the item page. */
async function openItem(page: Page) {
  await page.getByRole('link', { name: 'Fix login' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fix login' })).toBeVisible();
  return page.getByRole('region', { name: 'A proposed change' });
}

test('keyboard only: approve a proposal from the item page', async ({ page }) => {
  const sent = await signedIn(page);
  const strip = await openItem(page);
  await expect(strip.getByText('Proposed by Triage bot for Jana')).toBeVisible();
  await expect(strip.getByText('The fix is merged.')).toBeVisible();
  await strip.getByRole('button', { name: 'Approve Change the status of Fix login' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Approved: Change the status of Fix login.');
  await expect(strip).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Fix login' })).toBeFocused();
  await expect
    .poll(() => sent.map((m) => (m as { mutation?: { name: string } }).mutation?.name))
    .toContain('approveProposal');
});

for (const theme of THEMES) {
  test(`the item page with a proposal has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await signedIn(page);
    await expect(await openItem(page)).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: J and K move between notifications, Shift+U marks all read, and Undo takes it back', async ({
  page,
}) => {
  const sent = await signedIn(page);
  const names = () =>
    sent
      .map((m) => (m as { mutation?: { name: string; args: unknown } }).mutation)
      .filter((m) => m?.name.startsWith('markNotifications'))
      .map((m) => [m!.name, m!.args]);
  const first = page.getByRole('link', { name: 'Triage bot proposed a change to Fix login' });
  const last = page.getByRole('link', { name: 'Triage bot commented on Dark mode' });
  await first.focus();
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(last).toBeFocused();
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await expect(first).toBeFocused();

  await page.keyboard.press('Shift+U');
  await expect(page.getByRole('status')).toHaveText('Marked all notifications as read.');
  await expect(page.getByRole('button', { name: 'Mark as read' })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByRole('button', { name: 'Mark as read' })).toHaveCount(2);
  await expect.poll(names).toEqual([
    ['markNotificationsRead', { up_to: expect.any(String) }],
    ['markNotificationsUnread', { notification_ids: ['n1', 'n2'] }],
  ]);
});

test('keyboard only: reject a proposal from the item page, then take it back with Undo', async ({
  page,
}) => {
  const sent = await signedIn(page);
  const strip = await openItem(page);
  await strip.getByRole('button', { name: 'Reject Change the status of Fix login' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByRole('status')).toHaveText('Rejected: Change the status of Fix login.');
  await expect(strip).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(
    strip.getByRole('button', { name: 'Approve Change the status of Fix login' }),
  ).toBeFocused();
  await expect
    .poll(() => sent.map((m) => (m as { mutation?: { name: string } }).mutation?.name))
    .toEqual(expect.arrayContaining(['rejectProposal', 'reopenProposal']));
});

test('keyboard only: show unread notifications only, and the choice survives a reload', async ({
  page,
}) => {
  await signedIn(page);
  const toggle = page.getByRole('button', { name: 'Unread only' });
  const read = page.getByRole('link', { name: 'Triage bot commented on Dark mode' });
  await expect(read).toBeVisible();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status')).toHaveText('Showing 2 unread notifications.');
  await expect(read).toHaveCount(0);
  await expect(page).toHaveURL(/show=unread/);
  await expectNoAxeViolations(page);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Unread only' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(read).toHaveCount(0);
});

test('keyboard only: leave one change out of a field update, then approve the rest', async ({
  page,
}) => {
  const sent = await signedIn(page);
  const update = {
    id: 'pr9',
    item_id: 'i1',
    proposer_actor_id: 'bot',
    mutation: {
      name: 'updateItemFields',
      version: 1,
      args: { item_id: 'i1', fields: { title: 'Fix the login page', priority: 1 } },
    },
    rationale_md: 'Clearer, and it blocks the release.',
    status: 'open',
    created_at: ago(1),
  };
  await page.route('**/v1/proposals**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ proposals: [update], next_cursor: null }),
    }),
  );
  await page.reload();
  const card = page.locator('[data-proposal="pr9"]');
  const priority = card.getByRole('checkbox', { name: /^Include: Priority/ });
  await expect(priority).toBeChecked();
  await expectNoAxeViolations(page);
  await priority.focus();
  await page.keyboard.press('Space');
  await expect(priority).not.toBeChecked();
  const approve = card.getByRole('button', { name: /^Approve 1 of 2/ });
  await approve.focus();
  await page.keyboard.press('Enter');
  await expect
    .poll(
      () =>
        sent
          .map(
            (m) =>
              (m as { mutation?: { name: string; args: { args?: { fields: object } } } }).mutation,
          )
          .find((m) => m?.name === 'approveProposal')?.args.args?.fields,
    )
    .toEqual({ title: 'Fix the login page' });
});
