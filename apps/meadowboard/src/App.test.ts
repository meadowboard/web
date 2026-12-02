import { describe, expect, it, vi } from 'vite-plus/test';
import { PSEUDO_LOCALE } from './i18n/index.ts';
import { flush, mountApp } from './test-utils.ts';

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

const project = (id: string, key: string, name: string, archived_at: string | null = null) => ({
  kind: 'project',
  record: { id, key, name, archived_at },
});

describe('App shell', () => {
  it('renders the skip link, landmarks and navigation, and starts at the projects', async () => {
    const { wrapper, router } = await mountApp();

    expect(wrapper.find('a.skip-link').attributes('href')).toBe('#main');
    expect(wrapper.find('header nav').attributes('aria-label')).toBe('Main');
    expect(router.currentRoute.value.name).toBe('projects');
    expect(wrapper.find('main#main h1').text()).toBe('Projects');
    expect(document.title).toBe('Projects · Meadowboard');

    wrapper.unmount();
  });

  it('shows no hard-coded text in the pseudo-locale', async () => {
    const { wrapper } = await mountApp({ locale: PSEUDO_LOCALE });
    const texts = translatableText(wrapper.element.parentElement ?? document.body);

    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((text) => !/^⟦.*⟧$/su.test(text))).toEqual([]);

    wrapper.unmount();
  });

  it('lists projects by name, without archived ones, and opens one', async () => {
    const { wrapper, router } = await mountApp({
      records: [
        project('p1', 'WEB', 'Website'),
        project('p2', 'API', 'api gateway'),
        project('p3', 'OLD', 'Archive me', '2026-01-01T00:00:00Z'),
      ],
    });
    const links = wrapper.findAll('main li a');
    expect(links.map((link) => link.text().replace(/\s+/g, ' '))).toEqual([
      'api gateway API',
      'Website WEB',
    ]);

    await links[1]!.trigger('click');
    // The route resolves once its lazily loaded view is in.
    await vi.waitUntil(() => router.currentRoute.value.fullPath === '/projects/WEB');
    await flush();
    expect(wrapper.find('main h1').text()).toBe('Website');
    expect(document.activeElement).toBe(wrapper.find('main h1').element);
    expect(wrapper.find('nav[aria-label="Breadcrumb"] [aria-current="page"]').text()).toBe(
      'Website',
    );

    wrapper.unmount();
  });

  it('shows the empty state without projects', async () => {
    const { wrapper } = await mountApp();
    expect(wrapper.find('main p').text()).toBe(
      'No projects yet. Projects you can see appear here once they sync.',
    );
    wrapper.unmount();
  });

  it('updates the list when synced data changes', async () => {
    const { wrapper, engine } = await mountApp();
    await engine.applySnapshot([project('p1', 'WEB', 'Website')], 2);
    await flush();
    expect(wrapper.findAll('main li a').map((link) => link.text().replace(/\s+/g, ' '))).toEqual([
      'Website WEB',
    ]);
    wrapper.unmount();
  });

  it.each(['/projects/NOPE', '/somewhere/else'])('shows not found for %s', async (path) => {
    const { wrapper } = await mountApp({ path });
    expect(wrapper.find('main h1').text()).toBe('Page not found');
    expect(wrapper.find('main a').attributes('href')).toBe('/projects');
    wrapper.unmount();
  });
});
