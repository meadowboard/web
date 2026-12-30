import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, settingsNav, THEMES, sidebar } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'admin',
};
const SNAPSHOT = {
  seq: 1,
  projects: [],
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
const MEMBERS = [
  { actor: ME.actor, role: 'admin', joined_at: '2026-10-01T08:00:00Z', email: 'jana@example.org' },
  {
    actor: { id: '01938a00-0000-7000-8000-0000000000a2', kind: 'human', display_name: 'Ada' },
    role: 'member',
    joined_at: '2026-11-01T08:00:00Z',
    email: 'ada@example.org',
  },
  {
    actor: { id: '01938a00-0000-7000-8000-0000000000a3', kind: 'human', display_name: 'Olga' },
    role: 'owner',
    joined_at: '2026-09-01T08:00:00Z',
    email: 'olga@example.org',
  },
];
const INVITATION = {
  id: '01938a00-0000-7000-8000-0000000000b1',
  email: 'lin@example.org',
  role: 'guest',
  invited_by_actor_id: ME.actor.id,
  created_at: '2026-12-01T08:00:00Z',
  expires_at: '2026-12-15T08:00:00Z',
};

type Mutation = { name: string; args: Record<string, unknown> };

/** A fake server where Jana is an admin. Mutations apply unless `reject` names a reason. */
async function fakeServer(page: Page, reject?: string) {
  const mutations: Mutation[] = [];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/members':
        return route.fulfill(json(200, { members: MEMBERS, next_cursor: null }));
      case '/v1/invitations':
        return route.fulfill(json(200, { invitations: [INVITATION], next_cursor: null }));
      case '/v1/mutations': {
        const body = route.request().postDataJSON() as Mutation;
        mutations.push({ name: body.name, args: body.args });
        return route.fulfill(
          reject ? json(422, { reason_key: reject }) : json(200, { status: 'applied', seq: 2 }),
        );
      }
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return mutations;
}

const memberList = (page: Page) => page.getByRole('list', { name: '3 members' });

async function openMembers(page: Page) {
  await page.goto('/members');
  await expect(page.getByRole('heading', { level: 1, name: 'Members' })).toBeVisible();
  await expect(page.getByText('ada@example.org')).toBeVisible();
}

test('the sidebar leads to members', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/projects');
  await (await sidebar(page)).getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/members$/);
  await expect(page.getByText('ada@example.org')).toBeVisible();
});

test('keyboard only: the workspace pages link to each other', async ({ page }) => {
  await fakeServer(page);
  await openMembers(page);
  let nav = await settingsNav(page);
  await expect(nav.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'Agents' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/agents$/);
  nav = await settingsNav(page);
  await expect(nav.getByRole('link', { name: 'Agents' })).toHaveAttribute('aria-current', 'page');
});

test('keyboard only: invite someone and revoke an invitation', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openMembers(page);
  await page.getByLabel('Email').focus();
  await page.keyboard.type('sam@example.org');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Role', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Send invitation' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Invited sam@example.org.');
  expect(mutations.at(-1)).toMatchObject({
    name: 'inviteMember',
    args: { email: 'sam@example.org', role: 'member' },
  });

  const revoke = page.getByRole('button', { name: 'Revoke the invitation for lin@example.org' });
  await revoke.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No invitations are waiting.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pending invitations' })).toBeFocused();
  await expect.poll(() => mutations.length).toBe(2);
  expect(mutations.at(-1)).toEqual({
    name: 'revokeInvitation',
    args: { invitation_id: INVITATION.id },
  });
});

test('offline, the invitation button stays reachable and says why it does nothing', async ({
  page,
  context,
}) => {
  const mutations = await fakeServer(page);
  await openMembers(page);
  const before = mutations.length;
  await context.setOffline(true);
  const send = page.getByRole('button', { name: 'Send invitation' });
  await expect(send).toHaveAttribute('aria-disabled', 'true');
  await expect(send).toHaveAccessibleDescription("Available when you're online.");
  await page.getByLabel('Email').fill('sam@example.org');
  await send.focus();
  await page.keyboard.press('Enter');
  await expectNoAxeViolations(page);
  expect(mutations.length).toBe(before);
  await context.setOffline(false);
  await expect(send).not.toHaveAttribute('aria-disabled');
});

test('keyboard only: change a role and remove a member after confirming', async ({ page }) => {
  const mutations = await fakeServer(page);
  await openMembers(page);
  const role = memberList(page).getByRole('combobox', { name: 'Role of Ada' });
  await role.focus();
  await role.selectOption('admin');
  await expect(page.getByRole('status')).toContainText('Ada is now Admin.');
  expect(mutations.at(-1)).toEqual({
    name: 'changeMemberRole',
    args: { actor_id: MEMBERS[1]!.actor.id, role: 'admin' },
  });

  await memberList(page).getByRole('button', { name: 'Remove Ada' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Remove Ada?' });
  await expect(dialog).toBeVisible();
  // Cancel has focus first, so Enter alone never removes anyone.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Remove member' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('ada@example.org')).toBeHidden();
  await expect(page.getByRole('heading', { name: '2 members' })).toBeFocused();
  expect(mutations.at(-1)).toEqual({
    name: 'removeMember',
    args: { actor_id: MEMBERS[1]!.actor.id },
  });
});

test('a refused role change says why and keeps the role', async ({ page }) => {
  await fakeServer(page, 'member.last_owner');
  await openMembers(page);
  const role = memberList(page).getByRole('combobox', { name: 'Role of Ada' });
  await role.selectOption('guest');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('at least one owner');
  await expect(role).toHaveValue('member');
});

for (const theme of THEMES) {
  test(`members have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openMembers(page);
    await expectNoAxeViolations(page);
    await memberList(page).getByRole('button', { name: 'Remove Ada' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('members are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/members?locale=en-XA');
  await expect(page.getByText('ada@example.org')).toBeVisible();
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
