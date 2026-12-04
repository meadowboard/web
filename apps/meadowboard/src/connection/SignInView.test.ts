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

async function open(fetchFn: typeof fetch) {
  const messages = await loadMessages('en');
  const wrapper = mount(SignInView, {
    props: { fetch: fetchFn },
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
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push([String(url), JSON.parse(String(init?.body))]);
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
    const fetchFn = vi.fn() as unknown as typeof fetch;
    const wrapper = await open(fetchFn);
    await wrapper.get('input').setValue('not an address');
    await submit(wrapper);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Enter an email address');
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true');
    wrapper.unmount();
  });

  it('says when a code does not work, without saying why', async () => {
    const fetchFn = (async (url: string | URL | Request) =>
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
});
