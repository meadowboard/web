import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { resetPreferencesForTests } from '../preferences.ts';
import { flush, mountApp } from '../test-utils.ts';

const root = document.documentElement;

describe('PreferencesView', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    delete root.dataset.theme;
    delete root.dataset.density;
  });

  afterEach(() => {
    resetPreferencesForTests();
    delete root.dataset.theme;
    delete root.dataset.density;
  });

  it('is reached from the main navigation and names each group of choices', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    expect(wrapper.find('main h1').text()).toBe('Preferences');
    expect(document.title).toBe('Preferences · Meadowboard');
    expect(wrapper.findAll('main legend').map((legend) => legend.text())).toEqual([
      'Theme',
      'Contrast',
      'Density',
    ]);
    expect(wrapper.get('header nav a[href="/preferences"]').attributes('aria-current')).toBe(
      'page',
    );
    // Every choice starts by following the system.
    const checked = wrapper.findAll<HTMLInputElement>('main input[type="radio"]:checked');
    expect(checked.map((input) => input.element.value)).toEqual(['system', 'system', 'system']);
    wrapper.unmount();
  });

  it('applies and saves theme, contrast and density at once', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    await wrapper.get('main input[type="radio"][value="dark"]').setValue(true);
    await wrapper.get('main input[type="radio"][value="more"]').setValue(true);
    await wrapper.get('main input[type="radio"][value="comfortable"]').setValue(true);
    await flush();

    expect(root.dataset.theme).toBe('high-contrast-dark');
    expect(root.dataset.density).toBe('comfortable');
    expect(JSON.parse(localStorage.getItem('meadowboard.preferences') ?? '{}')).toEqual({
      theme: 'dark',
      contrast: 'more',
      density: 'comfortable',
      language: 'system',
    });
    wrapper.unmount();
  });

  it('switches the interface language and names each language in itself', async () => {
    const { wrapper } = await mountApp({ path: '/preferences' });
    const select = wrapper.get<HTMLSelectElement>('main select');
    const names = select.findAll('option[lang]').map((option) => option.text());
    expect(names).toEqual(['English', 'čeština', 'Deutsch']);

    await select.setValue('de');
    await flush();
    expect(root.lang).toBe('de');
    expect(document.querySelector('[role="status"], [aria-live]')).not.toBeNull();

    await select.setValue('en');
    await flush();
    expect(root.lang).toBe('en');
    expect(wrapper.find('main h1').text()).toBe('Preferences');
    wrapper.unmount();
  });
});
