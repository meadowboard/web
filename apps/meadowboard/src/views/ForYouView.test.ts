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

  it('lists my open items due within a week, overdue first, and leaves the rest out', async () => {
    const due = (id: string, due_on: string, extra: Record<string, unknown> = {}) =>
      RECORDS.map((r) =>
        r.record.id === id ? { ...r, record: { ...r.record, due_on, ...extra } } : r,
      );
    let records = due('i1', '2026-12-10');
    records = records.map((r) =>
      r.record.id === 'i2'
        ? {
            ...r,
            record: {
              ...r.record,
              due_on: '2026-12-01',
              recurrence: { frequency: 'weekly', interval: 1, anchor_on: '2026-12-01' },
            },
          }
        : r.record.id === 'i3'
          ? { ...r, record: { ...r.record, due_on: '2026-12-20' } }
          : r.record.id === 'i4' || r.record.id === 'i5'
            ? { ...r, record: { ...r.record, due_on: '2026-12-02' } }
            : r,
    );
    const { wrapper } = await mountApp({ path: '/', records, actorId: 'me' });
    const section = wrapper.get('section[aria-labelledby="home-due"]');
    expect(section.get('h2').text()).toBe('Due soon');
    const rows = section.findAll('li');
    // Not i3 (due in more than a week), i4 (done) or i5 (someone else's).
    expect(rows.map((row) => row.get('a').text())).toEqual([
      'Pick the illustration',
      'Write the copy',
    ]);
    expect(rows[0]!.get('.due').classes()).toContain('overdue');
    expect(rows[0]!.get('.due .mb-visually-hidden').text()).toBe(
      'Overdue, due Dec 1, 2026, repeats',
    );
    expect(rows[1]!.get('.due').classes()).not.toContain('overdue');
    expect(rows[1]!.get('.due .mb-visually-hidden').text()).toBe('Due Dec 10, 2026');
    expect(rows[1]!.get('time').attributes('datetime')).toBe('2026-12-10');
    wrapper.unmount();
  });

  it('has no due soon section when nothing of mine is due', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS, actorId: 'me' });
    expect(wrapper.find('section[aria-labelledby="home-due"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('downloads my open items with a due day, in every month, as a calendar file', async () => {
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:due';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const dates: Record<string, Record<string, unknown>> = {
      i1: { due_on: '2027-03-10', start_on: '2027-03-01' },
      i3: { due_on: '2026-12-20' },
      // Done, and someone else's: left out.
      i4: { due_on: '2026-12-02' },
      i5: { due_on: '2026-12-02' },
    };
    const records = RECORDS.map((r) =>
      dates[r.record.id] ? { ...r, record: { ...r.record, ...dates[r.record.id] } } : r,
    );
    const { wrapper } = await mountApp({ path: '/', records, actorId: 'me' });
    const button = wrapper.get('section[aria-labelledby="home-mine"] button.download');
    expect(button.text()).toBe('Download due dates for a calendar app');
    await button.trigger('click');
    expect(downloaded).toBe('my-due-dates.ics');
    const ics = await blob!.text();
    expect(ics.match(/SUMMARY:.*/g)).toEqual([
      'SUMMARY:WEB-3 Fix the form',
      'SUMMARY:WEB-1 Write the copy',
    ]);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270301\r\nDTEND;VALUE=DATE:20270311\r\n');
    wrapper.unmount();
  });

  it('offers no calendar download when none of my open items has a due day', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS, actorId: 'me' });
    expect(wrapper.find('button.download').exists()).toBe(false);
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
    // The assignee shows with initials, and is named for screen readers too.
    const who = rows[1]!.get('.who');
    expect(who.get('.avatar').classes()).toContain('avatar--sm');
    expect(who.get('.avatar').attributes('data-initials')).toBe('TB');
    expect(who.get('.mb-visually-hidden').text()).toBe('Assigned to Triage bot');
    wrapper.unmount();
  });

  it('lists proposals waiting for review first, oldest first, linking to the inbox, and counts unread', async () => {
    const proposal = (id: string, minutes: number) => ({
      kind: 'proposal',
      record: {
        id,
        item_id: 'i3',
        proposer_actor_id: 'bot',
        on_behalf_of_actor_id: 'me',
        mutation: { name: 'setStatus', version: 1, args: {} },
        status: 'open',
        created_at: new Date(NOW.getTime() - minutes * 60_000).toISOString(),
        version: 1,
      },
    });
    const notification = (id: string, read_at: string | null) => ({
      kind: 'notification',
      record: {
        id,
        reason: 'assigned',
        event: {
          type: 'item.assigned',
          actor: { id: 'bot', kind: 'agent' },
          subject: { kind: 'item', id: 'i1' },
          occurred_at: NOW.toISOString(),
        },
        item_id: 'i1',
        created_at: NOW.toISOString(),
        read_at,
        version: 1,
      },
    });
    const { wrapper } = await mountApp({
      path: '/',
      records: [
        ...RECORDS,
        ...[1, 2, 3, 4, 5, 6].map((n) => proposal(`pr${n}`, n)),
        { ...proposal('done', 1), record: { ...proposal('done', 1).record, status: 'approved' } },
        notification('n1', null),
        notification('n2', null),
        notification('n3', NOW.toISOString()),
      ],
      actorId: 'me',
    });
    const blocks = wrapper.findAll('main section h2').map((h) => h.text());
    expect(blocks[0]).toBe('Waiting for your review');
    const review = wrapper.get('section[aria-labelledby="home-review"]');
    const rows = review.findAll('li');
    expect(rows).toHaveLength(5);
    expect(rows[0]!.get('a').text()).toBe('Change the status of Fix the form');
    expect(rows[0]!.get('a').attributes('href')).toBe('/inbox');
    expect(text(rows[0]!.get('.where'))).toBe('Proposed by Triage bot for Alex Novak');
    // A queue is worked from the front: the proposal waiting longest comes first.
    expect(rows[0]!.get('time').text()).toBe('6 minutes ago');
    expect(text(review.get('.more a'))).toBe('1 more in the inbox');

    const inbox = wrapper.findAll('header nav a').find((a) => a.attributes('href') === '/inbox')!;
    expect(inbox.get('.nav-count').text()).toBe('2');
    expect(inbox.get('.mb-visually-hidden').text()).toBe('2 unread');
    expect(inbox.get('.nav-count').attributes('aria-hidden')).toBe('true');
    wrapper.unmount();
  });

  it('says when nothing is assigned', async () => {
    const { wrapper } = await mountApp({ path: '/', records: RECORDS, actorId: 'bot-2' });
    const mine = wrapper.get('section[aria-labelledby="home-mine"]');
    expect(mine.get('.empty-state h3').text()).toBe('Nothing assigned to you');
    expect(mine.get('.empty-state p').text()).toBe(
      'Items assigned to you show up here, in progress first.',
    );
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
