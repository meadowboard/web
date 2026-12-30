import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
const MEMBERS = [
  {
    actor: { id: ME, kind: 'human', display_name: 'Jana' },
    role: 'admin',
    joined_at: '2026-10-01T08:00:00Z',
    email: 'jana@example.org',
  },
  {
    actor: { id: 'a2', kind: 'human', display_name: 'Ada' },
    role: 'member',
    joined_at: '2026-11-01T08:00:00Z',
    email: 'ada@example.org',
  },
  {
    actor: { id: 'a3', kind: 'human', display_name: 'Olga' },
    role: 'owner',
    joined_at: '2026-09-01T08:00:00Z',
    email: 'olga@example.org',
  },
];
const INVITATION = {
  id: 'i1',
  email: 'lin@example.org',
  role: 'guest',
  invited_by_actor_id: ME,
  created_at: '2026-12-01T08:00:00Z',
  expires_at: '2026-12-15T08:00:00Z',
};

type Call = {
  path: string;
  method: string;
  body?: { name: string; args: Record<string, unknown> };
};

/** A fake server. `admin` false answers invitations with 403; `reject` rejects every mutation. */
function fakeServer(options: { admin?: boolean; reject?: string } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (path.startsWith('/v1/members'))
        return json({
          members:
            options.admin === false
              ? MEMBERS.map((m) => ({
                  actor: m.actor,
                  joined_at: m.joined_at,
                  role: m.actor.id === ME ? 'member' : m.role,
                }))
              : MEMBERS,
          next_cursor: null,
        });
      if (path.startsWith('/v1/invitations'))
        return options.admin === false
          ? json({ reason_key: 'permission.denied' }, 403)
          : json({ invitations: [INVITATION], next_cursor: null });
      if (path === '/v1/mutations')
        return options.reject
          ? json({ reason_key: options.reject }, 422)
          : json({ status: 'applied', seq: 9 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  window.dispatchEvent(new Event('offline'));
}

async function open() {
  const mounted = await mountApp({
    path: '/members',
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

/** Section headings, leaving out the closed confirmation dialog's title. */
const headings = (wrapper: {
  findAll: (s: string) => { element: Element; text: () => string }[];
}) =>
  wrapper
    .findAll('main h2')
    .filter((h) => !h.element.closest('dialog'))
    .map((h) => h.text());

const mutations = (calls: Call[]) =>
  calls.filter((c) => c.path === '/v1/mutations').map((c) => [c.body?.name, c.body?.args]);

describe('MembersView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lists members by name, with the admin tools', async () => {
    fakeServer();
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('Members');
    expect(document.title).toBe('Members · Meadowboard');
    expect(wrapper.get('header nav a[href="/members"]').attributes('aria-current')).toBe('page');
    expect(headings(wrapper)).toEqual(['Invite someone', 'Pending invitations', '3 members']);
    const rows = wrapper.findAll('main section')[2]!.findAll('li');
    expect(rows.map((row) => row.find('.row-title').text())).toEqual(['Ada', 'Jana You', 'Olga']);
    // An admin manages members, but not owners and not themselves; only owners grant owner.
    expect(rows[0]!.find('select').exists()).toBe(true);
    expect(rows[0]!.findAll('option').map((o) => o.element.value)).toEqual([
      'admin',
      'member',
      'guest',
    ]);
    expect(rows[1]!.find('select').exists()).toBe(false);
    expect(rows[2]!.find('select').exists()).toBe(false);
    expect(rows[2]!.text()).toContain('Owner');
    wrapper.unmount();
  });

  it('offers to invite only while online, and says why', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    goOffline();
    await flush();
    const send = wrapper.get('main form.invite button[type="submit"]');
    expect(send.attributes('aria-disabled')).toBe('true');
    expect(wrapper.get(`#${send.attributes('aria-describedby')}`).text()).toBe(
      "Available when you're online.",
    );
    await wrapper.get('main input[type="email"]').setValue('sam@example.org');
    await wrapper.get('main form.invite').trigger('submit');
    await flush();
    expect(mutations(calls).map(([name]) => name)).not.toContain('inviteMember');
    wrapper.unmount();
  });

  it('invites someone, and revokes an invitation', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('main form').trigger('submit');
    await flush();
    expect(wrapper.text()).toContain('Enter an email address');
    await wrapper.get('main input[type="email"]').setValue(' sam@example.org ');
    await wrapper.get('main form select').setValue('guest');
    await wrapper.get('main form').trigger('submit');
    await flush();
    const [name, args] = mutations(calls).at(-1)!;
    expect(name).toBe('inviteMember');
    expect(args).toMatchObject({ email: 'sam@example.org', role: 'guest' });
    expect((args as Record<string, unknown>).invitation_id).toMatch(/^[0-9a-f-]{36}$/);

    await wrapper
      .get('button[aria-label="Revoke the invitation for lin@example.org"]')
      .trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual(['revokeInvitation', { invitation_id: 'i1' }]);
    expect(wrapper.text()).toContain('No invitations are waiting.');
    wrapper.unmount();
  });

  it('changes a role and removes a member after confirming', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('main select[id$="-role-a2"]').setValue('admin');
    await flush();
    expect(mutations(calls).at(-1)).toEqual([
      'changeMemberRole',
      { actor_id: 'a2', role: 'admin' },
    ]);

    await wrapper.get('button[aria-label="Remove Ada"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog');
    expect(dialog.text()).toContain('Remove Ada?');
    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Remove member')!
      .trigger('click');
    await flush();
    expect(mutations(calls).at(-1)).toEqual(['removeMember', { actor_id: 'a2' }]);
    expect(wrapper.findAll('main section')[2]!.text()).not.toContain('Ada');
    wrapper.unmount();
  });

  it('says why the server refused, and puts a role back', async () => {
    fakeServer({ reject: 'member.last_owner' });
    const { wrapper } = await open();
    const select = wrapper.get<HTMLSelectElement>('main select[id$="-role-a2"]');
    await select.setValue('guest');
    await flush();
    expect(wrapper.get('[role="alert"]').text()).toContain('at least one owner');
    expect(select.element.value).toBe('member');
    wrapper.unmount();
  });

  it('shows members without the admin tools to everyone else', async () => {
    fakeServer({ admin: false });
    const { wrapper } = await open();
    expect(headings(wrapper)).toEqual(['3 members']);
    expect(wrapper.find('main select').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('ada@example.org');
    wrapper.unmount();
  });

  it('is not offered without a server', async () => {
    const { wrapper } = await mountApp({ path: '/projects' });
    expect(wrapper.find('header nav a[href="/members"]').exists()).toBe(false);
    wrapper.unmount();
  });
});
