import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';

const NOW = new Date('2026-12-21T12:00:00Z');
const LATER = '2026-12-21T13:00:00Z';
const EARLIER = '2026-12-21T11:00:00Z';

const status = (id: string, category: string, position: number, wip_limit?: number) => ({
  kind: 'status',
  record: {
    id,
    project_id: 'p1',
    name_key: `status.${category}`,
    name: null,
    category,
    position,
    wip_limit,
  },
});
const item = (
  id: string,
  number: number,
  title: string,
  status_id: string,
  extra: Record<string, unknown> = {},
) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id,
    rank: `a${number}`,
    version: 1,
    ...extra,
  },
});
const proposal = (id: string, item_id: string | null, args: Record<string, unknown> = {}) => ({
  kind: 'proposal',
  record: {
    id,
    item_id,
    proposer_actor_id: 'bot',
    mutation: { name: item_id ? 'setStatus' : 'createItem', version: 1, args },
    status: 'open',
    created_at: EARLIER,
    version: 1,
  },
});

const project = (method: string) => ({
  kind: 'project',
  record: { id: 'p1', key: 'WEB', name: 'Website', method, archived_at: null },
});
const BASE = [
  status('s1', 'backlog', 0),
  status('s2', 'todo', 1),
  status('s3', 'in_progress', 2),
  status('s4', 'review', 3, 2),
  status('s5', 'done', 4),
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Alex Novak' } },
  { kind: 'actor', record: { id: 'bot', kind: 'agent', display_name: 'Coding agent' } },
];

const text = (element: { text(): string }) => element.text().replace(/\s+/g, ' ').trim();

describe('Project queues', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('lists what waits for people: review, answers, shaping and what agents hold', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/queues',
      actorId: 'me',
      records: [
        project('relay'),
        ...BASE,
        item('i1', 1, 'Shape the pricing page', 's1', {
          criteria: [
            { id: 'c1', text: 'Shows three plans', met: true },
            { id: 'c2', text: 'Links to the docs', met: false },
          ],
        }),
        item('i2', 2, 'Rough idea', 's1'),
        item('i3', 3, 'Ready one', 's2'),
        item('i4', 4, 'Ready but taken', 's2', {
          claimed_by_actor_id: 'bot',
          claim_expires_at: LATER,
        }),
        item('i5', 5, 'Lapsed claim', 's2', {
          claimed_by_actor_id: 'bot',
          claim_expires_at: EARLIER,
        }),
        item('i6', 6, 'Check the form', 's4', { assignee_actor_id: 'bot' }),
        item('i7', 7, 'Shipped', 's5'),
        item('i8', 8, 'Archived idea', 's1', { archived_at: EARLIER }),
        proposal('pr1', 'i3'),
        proposal('pr2', null, { project_id: 'p1', title: 'Add a sitemap' }),
        proposal('pr3', null, { project_id: 'elsewhere', title: 'Not here' }),
      ],
    });
    const main = wrapper.get('main');
    expect(main.get('h1').text()).toBe('Website');
    // The ready count leaves out the item an agent holds, but not the one whose claim lapsed.
    expect(text(main.get('.summary'))).toBe('2 items are ready for agents to take.');
    expect(main.findAll('h2').map(text)).toEqual([
      'Review 1',
      'Waiting for an answer 2',
      'Being shaped 2',
      'Agents at work 1',
    ]);

    const review = main.get('section[aria-labelledby="queues-review"]');
    expect(text(review.get('.limit'))).toBe('In review: 1 of 2');
    expect(review.get('.limit').classes()).not.toContain('full');
    expect(review.get('a').attributes('href')).toBe('/projects/WEB/items/i6');
    expect(review.get('.who .mb-visually-hidden').text()).toBe('Assigned to Coding agent');

    const answers = main.get('section[aria-labelledby="queues-answers"]');
    const links = answers.findAll('a');
    expect(links.map(text)).toEqual([
      'Change the status of Ready one',
      'Create the item “Add a sitemap”',
    ]);
    expect(links.map((a) => a.attributes('href'))).toEqual(['/projects/WEB/items/i3', '/inbox']);

    const shaping = main.get('section[aria-labelledby="queues-shaping"]');
    expect(shaping.findAll('.where').map(text)).toEqual(['1 of 2 criteria met', 'No criteria yet']);

    const working = main.get('section[aria-labelledby="queues-working"]');
    expect(working.findAll('a').map(text)).toEqual(['Ready but taken']);
    expect(text(working.get('.where'))).toBe('Claimed by Coding agent');
    wrapper.unmount();
  });

  it('says when review is full, since agents then get no new work', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/queues',
      actorId: 'me',
      records: [
        project('relay'),
        ...BASE,
        item('i1', 1, 'First', 's4'),
        item('i2', 2, 'Second', 's4'),
      ],
    });
    const limit = wrapper.get('section[aria-labelledby="queues-review"] .limit');
    expect(limit.classes()).toContain('full');
    expect(text(limit)).toBe(
      'In review is full, with 2 of 2 items. Agents get no new work until some of it is reviewed.',
    );
    wrapper.unmount();
  });

  it('lists review the longest waiting first, with how long each has waited', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/queues',
      actorId: 'me',
      records: [
        project('relay'),
        ...BASE,
        item('i1', 1, 'Recent', 's4', { status_changed_at: '2026-12-21T09:30:00Z' }),
        item('i2', 2, 'Old', 's4', { status_changed_at: '2026-12-18T11:00:00Z' }),
        // Synced before the time was recorded: counts from creation.
        item('i3', 3, 'Unknown', 's4', { created_at: '2026-12-20T12:00:00Z' }),
      ],
    });
    const rows = wrapper.findAll('section[aria-labelledby="queues-review"] li');
    expect(rows.map((r) => [r.get('a').text(), r.get('.where').text()])).toEqual([
      ['Old', 'Waiting 3 days'],
      ['Unknown', 'Waiting 1 day'],
      ['Recent', 'Waiting 2 hours'],
    ]);
    wrapper.unmount();
  });

  it('shows one empty state when nothing waits for people', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/queues',
      actorId: 'me',
      records: [project('relay'), ...BASE, item('i1', 1, 'Ready one', 's2')],
    });
    const main = wrapper.get('main');
    expect(main.get('h2').text()).toBe('Nothing waits for people');
    expect(main.find('.block').exists()).toBe(false);
    wrapper.unmount();
  });

  it('opens a Relay project on its queues, first among the views', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board',
      actorId: 'me',
      records: [project('relay'), ...BASE],
    });
    const views = wrapper.get('nav.views');
    expect(views.findAll('a').map(text)[0]).toBe('Queues');
    expect(views.findAll('a')[0]!.attributes('href')).toBe('/projects/WEB/queues');
    // The sidebar leads to the queues too.
    const home = wrapper.findAll('a[href="/projects/WEB/queues"]').map(text);
    expect(home.filter((name) => name.includes('Website')).length).toBeGreaterThan(0);
    wrapper.unmount();
  });

  it('keeps Kanban and Scrum projects on their list, without a Queues tab', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/board',
      actorId: 'me',
      records: [project('kanban'), ...BASE],
    });
    const views = wrapper.get('nav.views');
    expect(views.findAll('a').map(text)).not.toContain('Queues');
    expect(wrapper.findAll('a[href="/projects/WEB/queues"]')).toHaveLength(0);
    wrapper.unmount();
  });
});
