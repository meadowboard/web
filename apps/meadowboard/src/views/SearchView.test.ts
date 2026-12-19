import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const status = (id: string, project_id: string) => ({
  kind: 'status',
  record: { id, project_id, name_key: 'status.todo', name: null, category: 'todo', position: 0 },
});
const item = (id: string, project_id: string, number: number, title: string, rank: string) => ({
  kind: 'item',
  record: { id, project_id, number, title, rank, status_id: `s-${project_id}`, version: 1 },
});

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  { kind: 'project', record: { id: 'p2', key: 'API', name: 'API', archived_at: null } },
  status('s-p1', 'p1'),
  status('s-p2', 'p2'),
  item('i1', 'p1', 1, 'Write the landing page copy', 'a'),
  item('i2', 'p1', 2, 'Pick the hero illustration', 'b'),
  item('i3', 'p2', 2, 'Document the landing endpoint', 'a'),
];

const results = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('.results li').map((li) => li.text().replace(/\s+/g, ' '));

describe('Search', () => {
  it('is linked from the header and explains itself before a search', async () => {
    const { wrapper, router } = await mountApp({ records });
    const link = wrapper.findAll('header nav a').find((a) => a.text() === 'Search')!;
    await link.trigger('click');
    // The first visit loads the page's code, which can take longer than a render.
    await vi.waitUntil(() => router.currentRoute.value.name === 'search');
    await flush();
    expect(wrapper.get('h1').text()).toBe('Search');
    expect(wrapper.get('form[role="search"]').attributes('aria-label')).toBe('Search');
    expect(wrapper.get('main').text()).toContain('Search items, projects, comments');
    expect(document.title).toBe('Search · Meadowboard');
    wrapper.unmount();
  });

  it('finds items by title across projects, grouped by project name', async () => {
    const { wrapper } = await mountApp({ path: '/search?q=landing', records });
    expect(results(wrapper)).toEqual([
      'API-2 Document the landing endpoint API · To do',
      'WEB-1 Write the landing page copy Website · To do',
    ]);
    expect(wrapper.get('.results a').attributes('href')).toBe('/projects/API/items/i3');
    expect(wrapper.get('.count').text()).toBe('2 items found');
    wrapper.unmount();
  });

  it('finds an item by its exact ID, and says when nothing matches', async () => {
    const { wrapper, router } = await mountApp({ path: '/search?q=web-2', records });
    expect(results(wrapper)).toEqual(['WEB-2 Pick the hero illustration Website · To do']);
    await router.replace({ query: { q: 'nothing like this' } });
    await flush();
    expect(results(wrapper)).toEqual([]);
    expect(wrapper.get('.count').text()).toBe('Nothing matches “nothing like this”');
    wrapper.unmount();
  });

  it('keeps the search in the URL as you type', async () => {
    const { wrapper, router } = await mountApp({ path: '/search', records });
    await wrapper.get('input[type="search"]').setValue('hero');
    await flush();
    expect(router.currentRoute.value.query.q).toBe('hero');
    expect(results(wrapper)).toHaveLength(1);
    wrapper.unmount();
  });

  it('remembers a search that led to an item, and offers it before the next search', async () => {
    const { wrapper, router } = await mountApp({ path: '/search?q=Landing', records });
    expect(wrapper.find('main section h2').exists()).toBe(false);
    await wrapper.get('.results a').trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.name === 'item');
    await router.push('/search');
    await flush();
    const searches = wrapper.get('.searches');
    expect(searches.findAll('a').map((a) => a.text())).toEqual(['Landing']);
    expect(searches.get('a').attributes('href')).toBe('/search?q=Landing');
    // The item just opened is the first recently viewed one.
    expect(wrapper.findAll('main section h2').map((h) => h.text())).toEqual([
      'Recent searches',
      'Recently viewed',
    ]);
    expect(results(wrapper)).toEqual(['API-2 Document the landing endpoint API · To do']);
    wrapper.unmount();
  });

  it('keeps each search once, newest first, and forgets them all on Clear', async () => {
    const { recordSearch } = await import('../recent-searches.ts');
    const { wrapper } = await mountApp({ path: '/search', records });
    for (const search of ['hero', 'landing', 'HERO', 'copy', 'api', 'web', 'endpoint'])
      recordSearch(search);
    await flush();
    expect(wrapper.findAll('.searches a').map((a) => a.text())).toEqual([
      'endpoint',
      'web',
      'api',
      'copy',
      'HERO',
    ]);
    await wrapper.get('section button').trigger('click');
    await flush();
    expect(wrapper.find('.searches').exists()).toBe(false);
    expect(document.activeElement).toBe(wrapper.get('.search input').element);
    expect(JSON.parse(localStorage.getItem('meadowboard.recentSearches') ?? 'null')).toEqual([]);
    wrapper.unmount();
  });

  it('marks the matched part of each title', async () => {
    const { wrapper } = await mountApp({ path: '/search?q=Landing', records });
    expect(wrapper.findAll('.results mark').map((mark) => mark.text())).toEqual([
      'landing',
      'landing',
    ]);
    wrapper.unmount();
  });

  it('lists matching projects above the items', async () => {
    const { wrapper, router } = await mountApp({ path: '/search?q=web', records });
    // One kind of result needs no heading.
    expect(wrapper.findAll('main h2').map((h2) => h2.text())).toEqual([]);
    expect(results(wrapper)[0]).toBe('WEB Website');
    expect(wrapper.get('.results a').attributes('href')).toBe('/projects/WEB');
    expect(wrapper.get('.count').text()).toBe('1 result');
    await router.replace({ query: { q: 'pi' } });
    await flush();
    expect(wrapper.findAll('main h2').map((h2) => h2.text())).toEqual(['Projects', 'Items']);
    expect(results(wrapper)).toEqual([
      'API API',
      'WEB-2 Pick the hero illustration Website · To do',
    ]);
    expect(wrapper.get('.count').text()).toBe('2 results');
    wrapper.unmount();
  });

  it('moves between the field and the results with the keyboard', async () => {
    const { wrapper } = await mountApp({ path: '/search?q=landing', records });
    const field = wrapper.get('input[type="search"]');
    const links = () => wrapper.findAll('.results a').map((a) => a.element);
    (field.element as HTMLElement).focus();
    await field.trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(links()[0]);
    await wrapper.get('.results a').trigger('keydown', { key: 'End' });
    expect(document.activeElement).toBe(links()[1]);
    await wrapper.findAll('.results a')[1]!.trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(links()[1]);
    await wrapper.findAll('.results a')[1]!.trigger('keydown', { key: 'ArrowUp' });
    expect(document.activeElement).toBe(links()[0]);
    await wrapper.get('.results a').trigger('keydown', { key: '/' });
    expect(document.activeElement).toBe(field.element);
    wrapper.unmount();
  });

  it('Space on an item result shows it beside the results, and Escape closes it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('64rem'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { wrapper, router } = await mountApp({ path: '/search?q=landing', records });
    const link = () => wrapper.findAll('.results a');
    (link()[0]!.element as HTMLElement).focus();
    await link()[0]!.trigger('keydown', { key: ' ' });
    await flush();
    expect(router.currentRoute.value.query).toEqual({ q: 'landing', peek: 'i3' });
    const panel = wrapper.get('aside');
    expect(panel.attributes('aria-label')).toBe('Item API-2');
    expect(panel.text()).toContain('1 of 2');
    expect(link()[0]!.attributes('aria-current')).toBe('true');
    // Moving between results takes the panel along.
    await link()[0]!.trigger('keydown', { key: 'ArrowDown' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBe('i1');
    expect(wrapper.get('aside').attributes('aria-label')).toBe('Item WEB-1');
    await link()[1]!.trigger('keydown', { key: 'Escape' });
    await flush();
    expect(router.currentRoute.value.query.peek).toBeUndefined();
    expect(wrapper.find('aside').exists()).toBe(false);
    wrapper.unmount();
    vi.unstubAllGlobals();
  });

  it('finds comments with a passage around the match, and people and agents by name', async () => {
    const long = `${'Some words before the point. '.repeat(4)}The copy needs a friendlier tone.`;
    const { wrapper } = await mountApp({
      path: '/search?q=friendl',
      records: [
        ...records,
        { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Jana Friendly' } },
        { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Copybot' } },
        {
          kind: 'comment',
          record: {
            id: 'c1',
            item_id: 'i1',
            author_actor_id: 'a2',
            body_md: long,
            created_at: '2026-12-01T10:00:00Z',
          },
        },
      ],
    });
    expect(wrapper.findAll('main h2').map((h2) => h2.text())).toEqual([
      'Comments',
      'People and agents',
    ]);
    expect(wrapper.get('.count').text()).toBe('2 results');
    const comment = wrapper.get('.results li.comment');
    expect(comment.get('a').text()).toBe('WEB-1 Write the landing page copy');
    expect(comment.get('a').attributes('href')).toBe('/projects/WEB/items/i1');
    expect(comment.get('.context').text()).toBe('Comment by Copybot');
    const passage = comment.get('.passage').text();
    expect(passage.startsWith('…')).toBe(true);
    expect(passage.endsWith('The copy needs a friendlier tone.')).toBe(true);
    expect(comment.get('mark').text()).toBe('friendl');
    const person = wrapper.findAll('.results li').at(-1)!;
    expect(person.text().replace(/\s+/g, ' ')).toBe('Jana Friendly Person');
    expect(person.get('a').attributes('href')).toBe('/team/a1');
    wrapper.unmount();
  });

  it('narrows the search to one kind of result with the scope buttons', async () => {
    const { wrapper, router } = await mountApp({ path: '/search?q=web', records });
    const scopes = wrapper.get('[role="group"][aria-label="Search in"]');
    const button = (name: string) => scopes.findAll('button').find((b) => b.text() === name)!;
    expect(scopes.findAll('button').map((b) => b.text())).toEqual([
      'Items',
      'Projects',
      'Comments',
      'People and agents',
    ]);
    expect(results(wrapper)).toEqual(['WEB Website']);
    await button('Items').trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ q: 'web', in: 'items' });
    expect(button('Items').attributes('aria-pressed')).toBe('true');
    expect(results(wrapper)).toEqual([]);
    expect(wrapper.get('.count').text()).toBe('Nothing matches “web”');
    await button('Items').trigger('click');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ q: 'web' });
    expect(button('Items').attributes('aria-pressed')).toBe('false');
    expect(results(wrapper)).toEqual(['WEB Website']);
    wrapper.unmount();
  });
});
