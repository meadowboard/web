import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vite-plus/test';
import { createI18n, loadMessages } from '../i18n/index.ts';
import { flush } from '../test-utils.ts';
import SignInView from './SignInView.vue';

const ME = { actor: { id: 'a1', kind: 'human' }, scopes: [], role: 'member' };
const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

async function open(fetchFn: typeof fetch, again?: { returnTo: string }) {
  const messages = await loadMessages('en');
  const wrapper = mount(SignInView, {
    props: { fetch: fetchFn, again },
    global: { plugins: [createI18n({ locale: 'en', messages })] },
    attachTo: document.body,
  });
  await flush();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof open>>;
const submit = async (wrapper: Wrapper) => {
  await wrapper.get('form').trigger('submit');
  await flush();
};
const liveText = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

describe('SignInView', () => {
  it('emails a code, then signs in with it', async () => {
    const calls: [string, unknown][] = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.body) return respond(200, { providers: [] });
      calls.push([url, JSON.parse(init.body as string)]);
      return String(url).endsWith('/verify') ? respond(200, ME) : respond(202);
    }) as unknown as typeof fetch;
    const wrapper = await open(fetchFn);
    expect(wrapper.get('h1').text()).toBe('Sign in to Meadowboard');
    expect(document.title).toBe('Sign in · Meadowboard');
    await wrapper.get('input[type="email"]').setValue(' jana@example.com ');
    await submit(wrapper);
    expect(calls[0]).toEqual(['/v1/auth/email-code', { email: 'jana@example.com' }]);
    expect(wrapper.text()).toContain('If jana@example.com belongs to this workspace');
    const codeField = wrapper.get('input[autocomplete="one-time-code"]');
    await vi.waitFor(() => expect(document.activeElement).toBe(codeField.element));
    await vi.waitFor(() => expect(liveText()).toContain('Sent a sign-in code to jana@example.com'));
    await codeField.setValue('k7qm-2xpa');
    await submit(wrapper);
    expect(calls[1]).toEqual([
      '/v1/auth/email-code/verify',
      { email: 'jana@example.com', code: 'k7qm-2xpa' },
    ]);
    expect(wrapper.emitted('signedIn')).toEqual([[ME]]);
    wrapper.unmount();
  });

  it('checks the address before asking the server', async () => {
    const fetchFn = vi.fn(async (_url: string) => respond(200, { providers: [] }));
    const wrapper = await open(fetchFn as unknown as typeof fetch);
    await wrapper.get('input').setValue('not an address');
    await submit(wrapper);
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(['/v1/auth/oidc/providers']);
    expect(wrapper.text()).toContain('Enter an email address');
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true');
    wrapper.unmount();
  });

  it('says when a code does not work, without saying why', async () => {
    const fetchFn = (async (url: string) =>
      String(url).endsWith('/verify')
        ? respond(400, { reason_key: 'auth.code_invalid' })
        : respond(202)) as typeof fetch;
    const wrapper = await open(fetchFn);
    await wrapper.get('input').setValue('jana@example.com');
    await submit(wrapper);
    await wrapper.get('input').setValue('WRONG123');
    await submit(wrapper);
    expect(wrapper.text()).toContain("That code doesn't work.");
    expect(wrapper.emitted('signedIn')).toBeUndefined();
    wrapper.unmount();
  });

  it('reports rate limits and an unreachable server', async () => {
    const limited = (async () => respond(429, { reason_key: 'auth.rate_limited' })) as typeof fetch;
    let wrapper = await open(limited);
    await wrapper.get('input').setValue('jana@example.com');
    await submit(wrapper);
    expect(wrapper.text()).toContain('Too many attempts.');
    wrapper.unmount();

    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    wrapper = await open(down);
    await wrapper.get('input').setValue('jana@example.com');
    await submit(wrapper);
    expect(wrapper.text()).toContain("Meadowboard can't be reached.");
    wrapper.unmount();
  });

  it('goes back to change the address', async () => {
    const wrapper = await open((async () => respond(202)) as typeof fetch);
    await wrapper.get('input').setValue('jana@example.com');
    await submit(wrapper);
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Use a different email')!
      .trigger('click');
    await flush();
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('jana@example.com');
    expect(wrapper.get('input').attributes('type')).toBe('email');
    wrapper.unmount();
  });

  it('offers a passkey and each OIDC provider, and signs in with a passkey', async () => {
    const fetchFn = (async (url: string) =>
      url.endsWith('/providers')
        ? respond(200, { providers: [{ id: 'p1', name: 'Keycloak' }] })
        : url.endsWith('/options')
          ? respond(200, { challenge_id: 'c1', options: { challenge: 'AQID' } })
          : respond(200, ME)) as unknown as typeof fetch;
    const credential = {
      id: 'cred',
      rawId: new Uint8Array([1]).buffer,
      type: 'public-key',
      getClientExtensionResults: () => ({}),
      response: {
        clientDataJSON: new Uint8Array([2]).buffer,
        authenticatorData: new Uint8Array([3]).buffer,
        signature: new Uint8Array([4]).buffer,
        userHandle: null,
      },
    };
    const messages = await loadMessages('en');
    const wrapper = mount(SignInView, {
      props: {
        fetch: fetchFn,
        credentials: { get: async () => credential as unknown as Credential },
        location: { pathname: '/projects/WEB', search: '' },
      },
      global: { plugins: [createI18n({ locale: 'en', messages })] },
      attachTo: document.body,
    });
    await flush();
    const provider = wrapper.get('a.provider');
    expect(provider.text()).toBe('Sign in with Keycloak');
    expect(provider.attributes('href')).toBe('/v1/auth/oidc/p1/start?return_to=%2Fprojects%2FWEB');
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Sign in with a passkey')!
      .trigger('click');
    await flush();
    expect(wrapper.emitted('signedIn')).toEqual([[ME]]);
    wrapper.unmount();
  });

  it('shows why an OIDC sign-in came back with an error', async () => {
    const messages = await loadMessages('en');
    const wrapper = mount(SignInView, {
      props: {
        fetch: (async () => respond(200, { providers: [] })) as unknown as typeof fetch,
        location: { pathname: '/sign-in', search: '?error=auth.oidc_not_invited' },
      },
      global: { plugins: [createI18n({ locale: 'en', messages })] },
      attachTo: document.body,
    });
    await flush();
    expect(wrapper.get('.other-error').text()).toBe(
      "This account isn't a member of this workspace. Ask someone in it to invite you.",
    );
    wrapper.unmount();
  });

  it('confirms a signed-in person again, then goes back where they came from', async () => {
    const fetchFn = vi.fn(async () =>
      respond(200, { providers: [{ id: 'kc', name: 'Keycloak' }] }),
    ) as unknown as typeof fetch;
    const wrapper = await open(fetchFn, { returnTo: '/preferences' });
    expect(wrapper.get('h1').text()).toBe("Confirm it's you");
    expect(document.title).toBe("Confirm it's you · Meadowboard");
    expect(wrapper.text()).toContain('Sign in again to continue.');
    expect(wrapper.get('a[href="/preferences"]').text()).toBe('Go back without signing in');
    // A provider brings the person back to the page that asked, not to this one.
    expect(wrapper.get('a.provider').attributes('href')).toBe(
      '/v1/auth/oidc/kc/start?return_to=%2Fpreferences',
    );
    wrapper.unmount();
  });
});
