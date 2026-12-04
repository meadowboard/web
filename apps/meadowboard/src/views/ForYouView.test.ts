import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';

const NOW = new Date('2026-12-04T12:00:00Z');

const status = (id: string, category: string, position: number) => ({
  kind: 'status',
  record: { id, project_id: 'p1', name_key: `status.${category}`, name: null, category, position },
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
    priority: 0,
    version: 1,
    ...extra,
  },
});

const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'project',
    record: { id: 'p2', key: 'OLD', name: 'Old', archived_at: '2026-01-01T00:00:00Z' },
  },
  status('s1', 'backlog', 0),
  status('s2', 'todo', 1),
  status('s3', 'in_progress', 2),
  status('s4', 'done', 3),
  { kind: 'actor', record: { id: 'me', kind: 'human', display_name: 'Alex Novak' } },
  { kind: 'actor', record: { id: 'bot', kind: 'agent', display_name: 'Triage bot' } },
  item('i1', 1, 'Write the copy', 's3', {
    assignee_actor_id: 'me',
    updated_at: '2026-12-04T11:55:00Z',
  }),
  item('i2', 2, 'Pick the illustration', 's2', { assignee_actor_id: 'me', priority: 3 }),
  item('i3', 3, 'Fix the form', 's2', { assignee_actor_id: 'me', priority: 1 }),
  item('i4', 4, 'Register the domain', 's4', { assignee_actor_id: 'me' }),
  item('i5', 5, 'Sort the labels', 's1', { assignee_actor_id: 'bot' }),
  item('i6', 6, 'Draft the notice', 's1', {
    assignee_actor_id: 'bot',
    updated_at: '2026-12-03T09:00:00Z',
  }),
  item('i7', 7, 'Very old change', 's1', { updated_at: '2026-10-01T09:00:00Z' }),
  {
    kind: 'item',
    record: {
      id: 'i8',
      project_id: 'p2',
      number: 1,
      title: 'In an archived project',
      status_id: 's2',
      assignee_actor_id: 'me',
      version: 1,
    },
  },
];

const text = (element: { text(): string }) => element.text().replace(/\s+/g, ' ').trim();

describe('For you', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('lists my open work, in progress first, most urgent first', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS, actorId: 'me' });
    const main = wrapper.get('main');
    expect(main.get('h1').text()).toBe('For you');
    expect(text(main.get('.summary'))).toBe('3 open items are assigned to you.');

    const mine = main.get('section[aria-labelledby="home-mine"]');
    expect(mine.findAll('h3').map(text)).toEqual(['In progress 1', 'Up next 2']);
    expect(mine.findAll('a').map(text)).toEqual([
      'Write the copy',
      'Fix the form',
      'Pick the illustration',
    ]);
    expect(mine.findAll('a')[1]!.attributes('href')).toBe('/projects/WEB/items/i3');
    const row = mine.findAll('li')[1]!;
    expect(row.get('.mb-visually-hidden').text()).toBe('Urgent');
    expect(row.get('.reference').text()).toBe('WEB-3');
    expect(row.get('.where').text()).toBe('Website');
    wrapper.unmount();
  });

  it('shows what changed in the last week, newest first, with a relative time', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS, actorId: 'me' });
    const recent = wrapper.get('section[aria-labelledby="home-recent"]');
    expect(recent.get('h2').text()).toBe('Recently updated');
    const rows = recent.findAll('li');
    expect(rows.map((row) => row.get('a').text())).toEqual(['Write the copy', 'Draft the notice']);
    expect(rows.map((row) => row.get('time').text())).toEqual(['5 minutes ago', 'yesterday']);
    expect(rows[0]!.get('time').attributes('datetime')).toBe('2026-12-04T11:55:00Z');
    expect(text(rows[1]!)).toContain('Backlog');
    wrapper.unmount();
  });

  it('says when nothing is assigned', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS, actorId: 'bot-2' });
    const mine = wrapper.get('section[aria-labelledby="home-mine"]');
    expect(mine.findAll('.empty p').map(text)).toEqual([
      'Nothing assigned to you',
      'Items assigned to you show up here, in progress first.',
    ]);
    wrapper.unmount();
  });

  it('works without a signed-in person', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS });
    expect(text(wrapper.get('main .summary'))).toBe(
      'Work assigned to you and recent changes show up here.',
    );
    expect(wrapper.findAll('section[aria-labelledby="home-recent"] a').map(text)).toEqual([
      'Write the copy',
      'Draft the notice',
    ]);
    wrapper.unmount();
  });
});
