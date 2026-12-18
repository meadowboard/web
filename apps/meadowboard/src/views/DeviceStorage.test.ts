import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { setMemoryOnly } from '../workspace/storage-mode.ts';

const original = Object.getOwnPropertyDescriptor(navigator, 'storage');

function stubStorage(storage: Partial<StorageManager> | undefined) {
  Object.defineProperty(navigator, 'storage', { configurable: true, value: storage });
}

function deviceSection(wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) {
  return wrapper.get('#preferences-device');
}

describe('This device in Preferences', () => {
  afterEach(() => {
    setMemoryOnly(false);
    if (original) Object.defineProperty(navigator, 'storage', original);
    else Reflect.deleteProperty(navigator, 'storage');
    document.body.replaceChildren();
  });

  it('says how much the offline copy uses, in the largest fitting unit', async () => {
    stubStorage({
      estimate: async () => ({ usage: 4_240_000, quota: 10 ** 9 }),
      persisted: async () => true,
    });
    const { wrapper } = await mountApp({ path: '/preferences' });
    const section = deviceSection(wrapper);
    expect(section.text()).toContain('The offline copy of your work uses 4.2 MB on this device.');
    expect(section.text()).toContain('The browser keeps this copy');
    expect(section.find('button').exists()).toBe(false);
    wrapper.unmount();
  });

  it('asks the browser to keep the copy, then moves focus to the result', async () => {
    let kept = false;
    const persist = vi.fn(async () => (kept = true));
    stubStorage({ estimate: async () => ({ usage: 800 }), persisted: async () => kept, persist });
    const { wrapper } = await mountApp({ path: '/preferences' });
    const section = deviceSection(wrapper);
    expect(section.text()).toContain('uses 800 byte');
    expect(section.text()).toContain('The browser may clear this copy');
    await section.get('button').trigger('click');
    await flush();
    expect(persist).toHaveBeenCalledOnce();
    expect(document.activeElement?.textContent).toContain('The browser keeps this copy');
    expect(section.find('button').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says when the browser refuses, and keeps the button', async () => {
    stubStorage({ persisted: async () => false, persist: async () => false });
    const { wrapper } = await mountApp({ path: '/preferences' });
    const section = deviceSection(wrapper);
    // No estimate from this browser: the usage line is left out.
    expect(section.text()).not.toContain('uses');
    await section.get('button').trigger('click');
    await flush();
    expect(section.text()).toContain("The browser didn't allow it.");
    expect(section.get('button').text()).toBe('Keep data on this device');
    wrapper.unmount();
  });

  it('says nothing is kept when the browser keeps no data between visits', async () => {
    const persisted = vi.fn(async () => false);
    stubStorage({ persisted });
    setMemoryOnly(true);
    const { wrapper } = await mountApp({ path: '/preferences' });
    const section = deviceSection(wrapper);
    expect(section.text()).toContain("doesn't keep data between visits");
    expect(section.find('button').exists()).toBe(false);
    expect(persisted).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('leaves out what a browser without a storage manager cannot tell', async () => {
    stubStorage(undefined);
    const { wrapper } = await mountApp({ path: '/preferences' });
    const section = deviceSection(wrapper);
    expect(section.get('h2').text()).toBe('This device');
    expect(section.find('button').exists()).toBe(false);
    expect(section.findAll('p')).toHaveLength(0);
    wrapper.unmount();
  });
});
