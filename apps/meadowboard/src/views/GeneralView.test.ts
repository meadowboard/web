import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';
import { resetWorkspaceNameForTests } from '../workspace-name.ts';

const ME = 'a1';
const SETTINGS = {
  name: 'Acme support' as string | null,
  default_locale: 'en',
  timezone: 'Europe/Prague',
  week_starts_on: 'monday',
  version: 3,
  updated_at: '2026-12-01T08:00:00Z',
};

type Call = { path: string; method: string; body?: { name: string; args: unknown } };

function fakeServer(role: string, options: { reject?: boolean; name?: string | null } = {}) {
  const settings = { ...SETTINGS, name: options.name === undefined ? SETTINGS.name : options.name };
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
      calls.push({
        path,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(init.body as string) : undefined,
      });
      if (path === '/v1/me') return json({ actor: { id: ME, kind: 'human' }, role });
      if (path === '/v1/config') return json({ config_version: 1, settings });
      if (path === '/v1/mutations')
        return options.reject
          ? json({ title: 'Not allowed', reason_key: 'permission.denied' }, 403)
          : json({ status: 'applied', seq: 4 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open() {
  const mounted = await mountApp({
    path: '/general',
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

describe('GeneralView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetMeForTests();
    resetWorkspaceNameForTests();
  });

  it('saves only the changed settings and says so', async () => {
    const calls = fakeServer('owner');
    const { wrapper } = await open();
    const save = () => wrapper.get('main button[type="submit"]');
    expect(save().attributes('aria-disabled')).toBe('true');
    expect(wrapper.get<HTMLSelectElement>('main select[id$="-timezone"]').element.value).toBe(
      'Europe/Prague',
    );
    await wrapper.get('main select[id$="-week"]').setValue('sunday');
    expect(save().attributes('aria-disabled')).toBeUndefined();
    await wrapper.get('main form').trigger('submit');
    await flush();
    const mutation = calls.find((c) => c.path === '/v1/mutations')!.body!;
    expect([mutation.name, mutation.args]).toEqual([
      'updateWorkspaceSettings',
      { fields: { week_starts_on: 'sunday' } },
    ]);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toBe(
        'Settings saved.',
      ),
    );
    expect(save().attributes('aria-disabled')).toBe('true');
    wrapper.unmount();
  });

  it('shows the settings read-only to members', async () => {
    fakeServer('member');
    const { wrapper } = await open();
    expect(wrapper.find('main form').exists()).toBe(false);
    expect(wrapper.findAll('main dd').map((d) => d.text())).toEqual([
      'Acme support',
      'English',
      'Europe/Prague',
      'Monday',
    ]);
    expect(wrapper.text()).toContain('Only owners and admins can change these settings.');
    wrapper.unmount();
  });

  it('names the workspace, in the sidebar and the browser tab too', async () => {
    const calls = fakeServer('owner', { name: null });
    const { wrapper } = await open();
    const name = wrapper.get<HTMLInputElement>('main input[id$="-name"]');
    expect(name.element.value).toBe('');
    expect(wrapper.get('[data-workspace-name]').text()).toBe(location.host);
    expect(document.title).toBe('General · Meadowboard');
    await name.setValue('  Acme support ');
    await wrapper.get('main form').trigger('submit');
    await flush();
    const mutation = calls.find((c) => c.path === '/v1/mutations')!.body!;
    expect(mutation.args).toEqual({ fields: { name: 'Acme support' } });
    await vi.waitFor(() => expect(document.title).toBe('General · Acme support'));
    expect(wrapper.get('[data-workspace-name]').text()).toBe('Acme support');
    expect(name.element.value).toBe('Acme support');
    wrapper.unmount();
  });

  it('shows an unnamed workspace by its address to members', async () => {
    fakeServer('member', { name: null });
    const { wrapper } = await open();
    expect(wrapper.get('main dd').text()).toBe(
      `Not named yet. The address ${location.host} is shown instead.`,
    );
    wrapper.unmount();
  });

  it('says why the server refused', async () => {
    fakeServer('admin', { reject: true });
    const { wrapper } = await open();
    await wrapper.get('main select[id$="-language"]').setValue('de');
    await wrapper.get('main form').trigger('submit');
    await flush();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Not allowed'));
    wrapper.unmount();
  });

  it('is in the workspace settings navigation', async () => {
    fakeServer('owner');
    const { wrapper } = await open();
    const link = wrapper
      .findAll('nav a')
      .find((a) => a.text() === 'General' && a.attributes('aria-current') === 'page');
    expect(link).toBeDefined();
    wrapper.unmount();
  });
});
