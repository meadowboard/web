import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { sidebarHidden } from './sidebar.ts';
import { flush, mountApp } from './test-utils.ts';

/** A window at least 60rem wide (where the sidebar can be hidden), or a narrower one. */
function screen(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query.includes('60rem'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function press(key: string) {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

describe('hiding the sidebar', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    sidebarHidden.value = false;
    localStorage.clear();
  });

  it('[ hides the sidebar and shows it again, remembered on this device', async () => {
    screen(true);
    const { wrapper } = await mountApp({ path: '/' });
    const toggle = wrapper.find('button.sidebar-toggle');
    const nav = wrapper.find('header nav');

    expect(toggle.attributes('aria-expanded')).toBe('true');
    expect(toggle.attributes('aria-controls')).toBe(nav.attributes('id'));
    expect(toggle.attributes('aria-keyshortcuts')).toBe('[');
    expect(toggle.attributes('aria-label')).toBe('Sidebar');

    press('[');
    await flush();
    expect(wrapper.find('.app-shell').classes()).toContain('is-collapsed');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect(localStorage.getItem('meadowboard.sidebar')).toBe('hidden');
    await vi.waitFor(() =>
      expect(document.querySelector('[data-mb-live="polite"]')?.textContent).toContain(
        'Sidebar hidden',
      ),
    );

    press('[');
    await flush();
    expect(wrapper.find('.app-shell').classes()).not.toContain('is-collapsed');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    expect(localStorage.getItem('meadowboard.sidebar')).toBeNull();

    wrapper.unmount();
  });

  it('the button hides it too, and focus in the navigation moves to the button', async () => {
    screen(true);
    const { wrapper } = await mountApp({ path: '/' });
    (wrapper.find('header nav a').element as HTMLElement).focus();

    press('[');
    await flush();
    expect(document.activeElement).toBe(wrapper.find('button.sidebar-toggle').element);

    await wrapper.find('button.sidebar-toggle').trigger('click');
    expect(wrapper.find('.app-shell').classes()).not.toContain('is-collapsed');

    wrapper.unmount();
  });

  it('leaves narrower screens alone, which have a top bar already', async () => {
    screen(false);
    const { wrapper } = await mountApp({ path: '/' });

    expect(wrapper.find('button.sidebar-toggle').exists()).toBe(false);
    press('[');
    await flush();
    expect(wrapper.find('.app-shell').classes()).not.toContain('is-collapsed');
    expect(sidebarHidden.value).toBe(false);

    wrapper.unmount();
  });

  it('ignores [ while typing', async () => {
    screen(true);
    const { wrapper } = await mountApp({ path: '/search' });
    const field = wrapper.find('main input');
    (field.element as HTMLElement).focus();
    field.element.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
    await flush();

    expect(sidebarHidden.value).toBe(false);

    wrapper.unmount();
  });
});
