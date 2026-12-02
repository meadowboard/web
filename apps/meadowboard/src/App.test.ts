import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vite-plus/test';
import App from './App.vue';
import { createI18n, loadMessages, PSEUDO_LOCALE } from './i18n/index.ts';

async function mountApp(locale: 'en' | typeof PSEUDO_LOCALE) {
  const i18n = createI18n({ locale, messages: await loadMessages(locale) });
  return mount(App, { attachTo: document.body, global: { plugins: [i18n] } });
}

/** Visible text nodes, except those marked `translate="no"` (such as the product name). */
function translatableText(root: Element): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    if (text && !node.parentElement?.closest('[translate="no"]')) texts.push(text);
  }
  return texts;
}

describe('App shell', () => {
  it('renders the skip link and landmarks', async () => {
    const wrapper = await mountApp('en');

    expect(wrapper.find('a.skip-link').attributes('href')).toBe('#main');
    expect(wrapper.find('header').exists()).toBe(true);
    expect(wrapper.find('main#main h1').text()).toBe('Home');

    wrapper.unmount();
  });

  it('shows no hard-coded text in the pseudo-locale', async () => {
    const wrapper = await mountApp(PSEUDO_LOCALE);
    const texts = translatableText(wrapper.element.parentElement ?? document.body);

    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((text) => !/^⟦.*⟧$/su.test(text))).toEqual([]);

    wrapper.unmount();
  });
});
