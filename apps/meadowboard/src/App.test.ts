import { describe, expect, it, vi } from 'vite-plus/test';
import { PSEUDO_LOCALE } from './i18n/index.ts';
import { flush, listRows, mountApp, snapshotOf } from './test-utils.ts';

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
  it('renders the skip link, landmarks and navigation, and starts at For you', async () => {
    const { wrapper, router } = await mountApp({ path: '/' });

    expect(wrapper.find('a.skip-link').attributes('href')).toBe('#main');
    expect(wrapper.find('header nav').attributes('aria-label')).toBe('Main');
    expect(router.currentRoute.value.name).toBe('home');
    expect(wrapper.find('main#main h1').text()).toBe('For you');
    expect(document.title).toBe('For you · Meadowboard');
    expect(wrapper.findAll('header nav > ul a').map((link) => link.text())).toEqual([
      'For you',
      'Inbox',
      'Projects',
      'Search',
    ]);

    wrapper.unmount();
  });

  it('shows no hard-coded text in the pseudo-locale', async () => {
    const { wrapper } = await mountApp({ locale: PSEUDO_LOCALE });
    const texts = translatableText(wrapper.element.parentElement ?? document.body);

    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((text) => !/^⟦.*⟧$/su.test(text))).toEqual([]);

    wrapper.unmount();
  });

  it('lists active projects by name, archived ones apart, and opens one', async () => {
    const { wrapper, router } = await mountApp({
      records: [
        project('p1', 'WEB', 'Website'),
        project('p2', 'API', 'api gateway'),
        project('p3', 'OLD', 'Archive me', '2026-01-01T00:00:00Z'),
      ],
    });
    const links = wrapper.findAll('main section .project-list a');
    expect(links.map((link) => link.text().replace(/\s+/g, ' '))).toEqual([
      'API api gateway',
      'WEB Website',
    ]);
    const archived = wrapper.get('main details');
    expect(archived.get('summary').text()).toBe('Archived projects (1)');
    expect(archived.findAll('li a').map((link) => link.text().replace(/\s+/g, ' '))).toEqual([
      'OLD Archive me',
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

  it('groups sidebar projects by team, with favourites first and closable teams', async () => {
    const { wrapper, engine } = await mountApp({
      records: [
        { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', team_id: 't1' } },
        { kind: 'project', record: { id: 'p2', key: 'APP', name: 'Field app', team_id: 't1' } },
        { kind: 'project', record: { id: 'p3', key: 'OPS', name: 'Operations' } },
        { kind: 'team', record: { id: 't1', name: 'Mobile', version: 1 } },
      ],
    });
    await engine.mutate('setFavorites', { favorites: [{ kind: 'project', id: 'p3' }] });
    await flush();
    const nav = wrapper.get('header nav[aria-label="Main"]');
    expect(nav.findAll('h2').map((h) => h.text())).toEqual([
      'Favourites',
      'Teams',
      'Other projects',
      'Workspace',
    ]);
    const section = (name: string) =>
      nav.findAll('section').find((s) => s.get('h2').text() === name)!;
    const names = (name: string) =>
      section(name)
        .findAll('a')
        .map((a) => a.text().replace(/\s+/g, ' '));
    expect(names('Favourites')).toEqual(['OPS Operations']);
    expect(names('Teams')).toEqual(['APP Field app', 'WEB Website']);
    expect(names('Other projects')).toEqual(['OPS Operations']);

    const toggle = section('Teams').get('button');
    expect(toggle.text()).toBe('Mobile');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    const list = section('Teams').get(`#${toggle.attributes('aria-controls')}`);
    await toggle.trigger('click');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect((list.element as HTMLElement).style.display).toBe('none');
    wrapper.unmount();
  });

  it('shows the empty state without projects', async () => {
    const { wrapper } = await mountApp();
    const empty = wrapper.get('main .empty-state');
    expect(empty.get('h2').text()).toBe('No projects yet');
    expect(empty.get('p').text()).toBe('Projects you can see appear here once they sync.');
    wrapper.unmount();
  });

  it('updates the list when synced data changes', async () => {
    const { wrapper, engine } = await mountApp();
    await engine.applySnapshot(snapshotOf([project('p1', 'WEB', 'Website')], 2));
    await flush();
    expect(wrapper.findAll('main li a').map((link) => link.text().replace(/\s+/g, ' '))).toEqual([
      'WEB Website',
    ]);
    wrapper.unmount();
  });

  it.each(['/projects/NOPE', '/somewhere/else'])('shows not found for %s', async (path) => {
    const { wrapper } = await mountApp({ path });
    expect(wrapper.find('main h1').text()).toBe('Page not found');
    expect(wrapper.find('main a').attributes('href')).toBe('/projects');
    wrapper.unmount();
  });

  it("lists a project's items by rank with ID, status and priority", async () => {
    const item = (id: string, rank: string, extra: Record<string, unknown>) => ({
      kind: 'item',
      record: {
        id,
        project_id: 'p1',
        title: `Item ${id}`,
        status_id: 's1',
        version: 1,
        rank,
        ...extra,
      },
    });
    const { wrapper } = await mountApp({
      path: '/projects/WEB',
      records: [
        project('p1', 'WEB', 'Website'),
        project('p2', 'API', 'API'),
        {
          kind: 'status',
          record: {
            id: 's1',
            project_id: 'p1',
            name_key: null,
            name: 'In review',
            category: 'in_progress',
            position: 1,
          },
        },
        item('b', 'a1', { number: 2, priority: 1 }),
        item('a', 'a0', { number: 1 }),
        item('c', 'B', { number: null, priority: 4 }),
        {
          kind: 'item',
          record: {
            id: 'x',
            project_id: 'p2',
            title: 'Elsewhere',
            status_id: 's9',
            version: 1,
            number: 1,
          },
        },
      ],
    });
    const rows = listRows(wrapper).map((row) => Object.values(row));
    // 'B' sorts before 'a0' byte by byte.
    expect(rows).toEqual([
      ['Not yet numbered', 'Item c', 'In review', 'Low', 'Unassigned'],
      ['WEB-1', 'Item a', 'In review', 'No priority', 'Unassigned'],
      ['WEB-2', 'Item b', 'In review', 'Urgent', 'Unassigned'],
    ]);
    expect(wrapper.get('.item-list').attributes('aria-label')).toBe('Items in Website, 3 items');
    expect(wrapper.get('.item-list h2').text()).toBe('In review3');
    wrapper.unmount();
  });
});
