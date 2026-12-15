import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const project = (id: string, key: string, name: string, archived_at: string | null = null) => ({
  kind: 'project',
  record: { id, key, name, team_id: null, archived_at },
});

const view = (
  id: string,
  name: string,
  projectId: string,
  fields: Record<string, unknown> = {},
) => ({
  kind: 'view',
  record: {
    id,
    name,
    scope: { kind: 'project', id: projectId },
    owner_actor_id: null,
    shared: true,
    layout: 'list',
    filter: { all: [] },
    group_by: null,
    sub_group_by: null,
    order_by: { field: 'rank', direction: 'asc' },
    properties: [],
    version: 1,
    ...fields,
  },
});

const RECORDS = [
  project('p1', 'WEB', 'Website'),
  project('p2', 'APP', 'App'),
  project('p3', 'OLD', 'Old site', '2026-01-01T00:00:00Z'),
  project('p4', 'OPS', 'Operations'),
  view('v1', 'Open work', 'p1', {
    layout: 'board',
    filter: { all: [{ field: 'priority', op: 'in', value: [1] }] },
  }),
  view('v2', 'Bugs', 'p1', { shared: false }),
  view('v3', 'Next cycle', 'p2', { layout: 'timeline' }),
  view('v4', 'Archived view', 'p3'),
];

describe('SavedViewsView', () => {
  it('lists the saved views of open projects, grouped by project', async () => {
    const { wrapper } = await mountApp({ path: '/views', records: RECORDS as never[] });
    expect(wrapper.get('h1').text()).toBe('Views');
    expect(document.title).toBe('Views · Meadowboard');
    const sections = wrapper.findAll('section[data-project]');
    expect(sections.map((s) => s.get('h2').text().replace(/\s+/g, ' '))).toEqual([
      'APP App',
      'WEB Website',
    ]);
    const rows = sections[1]!.findAll('.view');
    expect(rows.map((r) => r.get('a').text())).toEqual(['Bugs', 'Open work']);
    expect(rows[0]!.get('.meta').text()).toBe('List · only you');
    expect(rows[1]!.get('.meta').text()).toBe('Board · shared');
    expect(rows[1]!.get('a').attributes('href')).toBe('/projects/WEB/board?priority=1&view=v1');
    expect(wrapper.text()).not.toContain('Archived view');
    wrapper.unmount();
  });

  it('says how to save a view when there are none', async () => {
    const { wrapper } = await mountApp({
      path: '/views',
      records: [project('p1', 'WEB', 'Website')] as never[],
    });
    expect(wrapper.get('.empty-state h2').text()).toBe('No saved views yet');
    wrapper.unmount();
  });

  it('adds a view to the favourites from its star', async () => {
    const { wrapper, engine } = await mountApp({ path: '/views', records: RECORDS as never[] });
    const star = wrapper.get('[data-view="v3"] button[aria-pressed]');
    expect(star.attributes('aria-label') ?? star.text()).toContain('Favourite Next cycle');
    expect(star.attributes('aria-pressed')).toBe('false');
    await star.trigger('click');
    await flush();
    expect(engine.pendingMutations[0]).toMatchObject({
      name: 'setFavorites',
      args: { favorites: [{ kind: 'view', id: 'v3' }] },
    });
    expect(star.attributes('aria-pressed')).toBe('true');
    wrapper.unmount();
  });
});
