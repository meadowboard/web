import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { addDays, niceTicks } from '../connection/insights.ts';
import { flush, mountApp } from '../test-utils.ts';

const RECORDS = [
  { kind: 'team', record: { id: 't1', key: 'DES', name: 'Design', color_token: null } },
  {
    kind: 'project',
    record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null, team_id: 't1' },
  },
  {
    kind: 'cycle',
    record: {
      id: 'c1',
      project_id: 'p1',
      name: 'Cycle 7',
      starts_on: '2026-11-23',
      ends_on: '2026-12-06',
    },
  },
  {
    kind: 'release',
    record: {
      id: 'r1',
      project_id: 'p1',
      name: '1.0',
      starts_on: null,
      target_on: null,
      released_at: null,
      version: 1,
    },
  },
];

type Query = {
  measure?: string;
  chart: string;
  filter: { all: unknown[] };
  from: string;
  to: string;
  interval: string;
};

function fakeServer(options: { reject?: string; empty?: boolean; review?: number } = {}) {
  const queries: Query[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input) !== '/v1/insights/series') return new Response(null, { status: 404 });
      const query = JSON.parse(init!.body as string) as Query;
      queries.push(query);
      if (options.reject)
        return new Response(JSON.stringify({ reason_key: options.reject }), {
          status: 422,
          headers: { 'content-type': 'application/problem+json' },
        });
      const points =
        query.chart === 'cumulative_flow'
          ? [
              {
                date: '2026-12-01',
                values: { backlog: 5, todo: 3, in_progress: 1, done: 0, cancelled: 1 },
              },
              {
                date: '2026-12-02',
                values: {
                  backlog: 4,
                  todo: 2,
                  in_progress: 2,
                  review: options.review ?? 0,
                  done: 2,
                  cancelled: 1,
                },
              },
            ]
          : query.chart === 'burn_up'
            ? [
                { date: '2026-12-01', values: { scope: options.empty ? 0 : 4, completed: 0 } },
                {
                  date: '2026-12-02',
                  values: { scope: options.empty ? 0 : 6, completed: options.empty ? 0 : 3 },
                },
              ]
            : query.chart === 'flow'
              ? [
                  {
                    date: '2026-12-01',
                    values: {
                      completed: 3,
                      by_agents: 2,
                      first_pass: 1,
                      reworked: 1,
                      lead_p50_hours: 6,
                      lead_p85_hours: 9,
                      review_p50_hours: 2,
                    },
                  },
                ]
              : [
                  {
                    date: '2026-12-01',
                    values: { completed: 0, p50_hours: null, p85_hours: null },
                  },
                  { date: '2026-12-02', values: { completed: 2, p50_hours: 20.5, p85_hours: 30 } },
                ];
      return new Response(
        JSON.stringify({
          chart: query.chart,
          interval: query.interval,
          measure: query.measure ?? 'count',
          time_zone: 'UTC',
          items: 6,
          points,
          ...(query.chart === 'cycle_time'
            ? { summary: { completed: 2, p50_hours: 40, p85_hours: 120 } }
            : {}),
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    }),
  );
  return queries;
}

async function open(path = '/projects/WEB/insights') {
  const mounted = await mountApp({
    path,
    records: RECORDS as never[],
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

describe('InsightsView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('charts the project burn-up over the last four weeks', async () => {
    const queries = fakeServer();
    const { wrapper } = await open();
    expect(document.title).toBe('Insights · Website · Meadowboard');
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({
      chart: 'burn_up',
      filter: { all: [{ field: 'project', op: 'in', value: ['p1'] }] },
      interval: 'day',
    });
    expect(addDays(queries[0]!.from, 27)).toBe(queries[0]!.to);
    expect(wrapper.get('.summary').text()).toBe('3 of 6 items done.');
    expect(wrapper.findAll('.legend li').map((li) => li.text())).toEqual(['Completed', 'Scope']);
    const svg = wrapper.get('svg[role="img"]');
    expect(svg.findAll('path.line')).toHaveLength(2);
    // Each line is named at its end, top to bottom.
    expect(svg.findAll('text.end-label').map((label) => label.text())).toEqual([
      'Scope',
      'Completed',
    ]);
    expect(wrapper.findAll('tbody tr').map((row) => row.text())).toEqual([
      'Dec 1, 202604',
      'Dec 2, 202636',
    ]);
    wrapper.unmount();
  });

  it('starts on the cycle or release a link names, and ignores one it does not know', async () => {
    const queries = fakeServer();
    const cycle = await open('/projects/WEB/insights?cycle=c1');
    expect((cycle.wrapper.get('select').element as HTMLSelectElement).value).toBe('cycle:c1');
    expect(queries.at(-1)).toMatchObject({ from: '2026-11-23', to: '2026-12-06' });
    cycle.wrapper.unmount();
    const release = await open('/projects/WEB/insights?release=r1');
    expect((release.wrapper.get('select').element as HTMLSelectElement).value).toBe('release:r1');
    expect(queries.at(-1)?.filter.all).toContainEqual({
      field: 'release',
      op: 'in',
      value: ['r1'],
    });
    release.wrapper.unmount();
    const unknown = await open('/projects/WEB/insights?cycle=nope');
    expect((unknown.wrapper.get('select').element as HTMLSelectElement).value).toBe('all');
    unknown.wrapper.unmount();
  });

  it('charts a cycle over its dates, and cycle time in hours', async () => {
    const queries = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('select').setValue('cycle:c1');
    await flush();
    expect(queries.at(-1)).toMatchObject({
      from: '2026-11-23',
      to: '2026-12-06',
      filter: {
        all: [
          { field: 'project', op: 'in', value: ['p1'] },
          { field: 'cycle', op: 'in', value: ['c1'] },
        ],
      },
    });
    // Items and Count stay; the period is the cycle's.
    expect(wrapper.findAll('select')).toHaveLength(2);
    expect(wrapper.text()).toContain('Charted over the cycle, Nov 23, 2026 to Dec 6, 2026.');

    await wrapper.get('input[value="cycle_time"]').setValue(true);
    await flush();
    expect(queries.at(-1)?.chart).toBe('cycle_time');
    expect(wrapper.get('.summary').text()).toBe(
      '2 items finished in this period after being started.',
    );
    expect(
      wrapper
        .findAll('tbody tr')[0]!
        .findAll('td')
        .map((td) => td.text()),
    ).toEqual(['None', 'None', '0']);
    expect(
      wrapper
        .findAll('tbody tr')[1]!
        .findAll('td')
        .map((td) => td.text()),
    ).toEqual(['20.5 h', '30 h', '2']);
    wrapper.unmount();
  });

  it('adds a review band when items were in review', async () => {
    fakeServer({ review: 3 });
    const { wrapper } = await open();
    await wrapper.get('input[value="cumulative_flow"]').setValue(true);
    await flush();
    expect(wrapper.get('.summary').text()).toBe(
      'Now 2 in progress, 3 in review, 2 to do, 4 in the backlog and 2 done.',
    );
    expect(wrapper.findAll('.legend li').map((li) => li.text())).toEqual([
      'Done',
      'In review',
      'In progress',
      'To do',
      'Backlog',
    ]);
    expect(wrapper.findAll('path.area')).toHaveLength(5);
    wrapper.unmount();
  });

  it('charts the review flow in hours, with its counts in the table', async () => {
    const queries = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('input[value="flow"]').setValue(true);
    await flush();
    expect(queries.at(-1)).toMatchObject({ chart: 'flow', measure: 'count' });
    expect(wrapper.find(`select[id$="-measure"]`).exists()).toBe(false);
    expect(wrapper.get('.summary').text()).toBe(
      '3 items finished in this period: 2 submitted by agents, 1 accepted at the first review and 1 sent back at least once.',
    );
    expect(wrapper.findAll('thead th').map((th) => th.text())).toEqual([
      'Day',
      'Lead time, median',
      'Time in review, median',
      'Finished items',
      'By agents',
      'Accepted first time',
      'Sent back',
    ]);
    expect(wrapper.findAll('tbody td').map((td) => td.text())).toEqual([
      '6 h',
      '2 h',
      '3',
      '2',
      '1',
      '1',
    ]);
    wrapper.unmount();
  });

  it('stacks the stages in cumulative flow, done at the bottom', async () => {
    const queries = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('input[value="cumulative_flow"]').setValue(true);
    await flush();
    expect(queries.at(-1)?.chart).toBe('cumulative_flow');
    expect(wrapper.get('.summary').text()).toBe(
      'Now 2 in progress, 2 to do, 4 in the backlog and 2 done.',
    );
    expect(wrapper.findAll('.legend li').map((li) => li.text())).toEqual([
      'Done',
      'In progress',
      'To do',
      'Backlog',
    ]);
    expect(wrapper.findAll('path.area')).toHaveLength(4);
    expect(wrapper.findAll('path.line')).toHaveLength(0);
    expect(wrapper.findAll('text.end-label').map((label) => label.text())).toEqual([
      'Backlog',
      'To do',
      'In progress',
      'Done',
    ]);
    // The scale fits the whole stack: 10 items on the second day.
    expect(
      wrapper
        .findAll('.grid text')
        .map((t) => t.text())
        .slice(0, 3),
    ).toEqual(['0', '5', '10']);
    expect(wrapper.findAll('thead th').map((th) => th.text())).toEqual([
      'Day',
      'Done',
      'In progress',
      'To do',
      'Backlog',
      'Cancelled',
    ]);
    expect(
      wrapper
        .findAll('tbody tr')[1]!
        .findAll('td')
        .map((td) => td.text()),
    ).toEqual(['2', '2', '2', '4', '1']);
    wrapper.unmount();
  });

  it('sums estimates on request, but cycle time always counts items', async () => {
    const queries = fakeServer();
    const { wrapper } = await open();
    expect(queries.at(-1)?.measure).toBe('count');
    await wrapper.findAll('select')[1]!.setValue('estimate');
    await flush();
    expect(queries.at(-1)?.measure).toBe('estimate');
    expect(wrapper.get('.summary').text()).toBe('3 of 6 estimate points done.');
    await wrapper.get('input[value="cycle_time"]').setValue(true);
    await flush();
    expect(queries.at(-1)).toMatchObject({ chart: 'cycle_time', measure: 'count' });
    expect(wrapper.findAll('select')).toHaveLength(2);
    wrapper.unmount();
  });

  it('charts weekly over twelve weeks, and a release', async () => {
    const queries = fakeServer();
    const { wrapper } = await open();
    await wrapper.findAll('select')[2]!.setValue('12');
    await flush();
    expect(queries.at(-1)?.interval).toBe('week');
    await wrapper.findAll('select')[0]!.setValue('release:r1');
    await flush();
    expect(queries.at(-1)?.filter.all[1]).toEqual({ field: 'release', op: 'in', value: ['r1'] });
    wrapper.unmount();
  });

  it('says when there is nothing to chart, or too much', async () => {
    fakeServer({ empty: true });
    const empty = await open();
    expect(empty.wrapper.text()).toContain('Nothing to chart in this period yet.');
    expect(empty.wrapper.find('svg[role="img"]').exists()).toBe(false);
    empty.wrapper.unmount();
    vi.unstubAllGlobals();

    fakeServer({ reject: 'insight.too_many_items' });
    const { wrapper } = await open();
    expect(wrapper.get('[role="alert"]').text()).toContain('too many items');
    wrapper.unmount();
  });

  it("charts every project of a team, without the project's cycles and releases", async () => {
    const queries = fakeServer();
    const { wrapper } = await open('/teams/DES/insights');
    expect(document.title).toBe('Insights · Design · Meadowboard');
    expect(wrapper.get('h1').text()).toBe('Insights');
    expect(wrapper.findAll('nav a').map((a) => a.text())).toContain('Design');
    expect(queries.at(-1)).toMatchObject({
      chart: 'burn_up',
      filter: { all: [{ field: 'team', op: 'in', value: ['t1'] }] },
    });
    // Count and period only: cycles and releases belong to projects.
    expect(wrapper.findAll('select')).toHaveLength(2);
    expect(wrapper.find('input[value="velocity"]').exists()).toBe(false);
    expect(wrapper.get('.summary').text()).toBe('3 of 6 items done.');
    wrapper.unmount();
  });

  it('charts aging work from the items on this device, with finished work as a reference', async () => {
    const queries = fakeServer();
    const day = 86_400_000;
    const ago = (days: number) => new Date(Date.now() - days * day - 60_000).toISOString();
    const mounted = await mountApp({
      path: '/projects/WEB/insights',
      records: [
        ...RECORDS,
        ...[
          ['s1', 'status.todo', 'todo', 0],
          ['s2', 'status.in_progress', 'in_progress', 1],
          ['s3', 'status.review', 'review', 2],
          ['s4', 'status.done', 'done', 3],
        ].map(([id, name_key, category, position]) => ({
          kind: 'status',
          record: { id, project_id: 'p1', name_key, name: null, category, position },
        })),
        ...[
          ['i1', 1, 's2', ago(2)],
          ['i2', 2, 's3', ago(9)],
          ['i3', 3, 's1', ago(30)],
          ['i4', 4, 's4', ago(40)],
        ].map(([id, number, status_id, status_changed_at]) => ({
          kind: 'item',
          record: {
            id,
            number,
            project_id: 'p1',
            status_id,
            title: `Item ${String(number)}`,
            created_at: ago(60),
            status_changed_at,
            archived_at: null,
          },
        })),
      ] as never[],
      account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
    });
    await flush();
    await flush();
    const { wrapper } = mounted;
    await wrapper.get('input[value="aging"]').setValue(true);
    await flush();
    // The items come from this device; the server only says how long finished work took.
    expect(queries.at(-1)).toMatchObject({ chart: 'cycle_time', interval: 'week' });
    expect(wrapper.get('.chart h2').text()).toBe('Aging work');
    // Items and period stay; the measure doesn't apply.
    expect(wrapper.findAll('.controls select')).toHaveLength(2);
    expect(wrapper.findAll('.summary').map((p) => p.text())).toEqual([
      '2 items under way. WEB-2 has been in In review the longest, for 9 days.',
      '85% of the work finished in this period took 5 days or less.',
    ]);
    expect(wrapper.get('.reach text').text()).toBe('85% finished within 5 days');
    const svg = wrapper.get('svg[role="img"]');
    expect(svg.findAll('circle.dot')).toHaveLength(2);
    expect(svg.findAll('text.column-label').map((label) => label.text())).toEqual([
      'In progress',
      'In review',
    ]);
    expect(
      wrapper.findAll('tbody tr').map((row) => row.findAll('th, td').map((cell) => cell.text())),
    ).toEqual([
      ['WEB-2 Item 2', 'In review', '9 d9 days'],
      ['WEB-1 Item 1', 'In progress', '2 d2 days'],
    ]);
    expect(wrapper.get('tbody a').attributes('href')).toBe('/projects/WEB/items/i2');
    wrapper.unmount();
  });

  it('downloads the table as CSV, unrounded, with hours named in the heading', async () => {
    fakeServer();
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:insights';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const { wrapper } = await open();
    await wrapper.get('input[value="cycle_time"]').setValue(true);
    await flush();
    await wrapper.get('button.download').trigger('click');
    expect(downloaded).toBe('WEB-cycle-time.csv');
    expect((await blob!.text()).trim().split(/\r?\n/u)).toEqual([
      'Day,Median (hours),85th percentile (hours),Finished items',
      '2026-12-01,,,0',
      '2026-12-02,20.5,30,2',
    ]);
    wrapper.unmount();
  });

  it('downloads the aging work table as CSV', async () => {
    fakeServer();
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:aging';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const since = '2026-12-01T10:00:00.000Z';
    const { wrapper } = await mountApp({
      path: '/projects/WEB/insights',
      records: [
        ...RECORDS,
        {
          kind: 'status',
          record: {
            id: 's2',
            project_id: 'p1',
            name_key: 'status.in_progress',
            name: null,
            category: 'in_progress',
            position: 1,
          },
        },
        {
          kind: 'item',
          record: {
            id: 'i1',
            number: 1,
            project_id: 'p1',
            status_id: 's2',
            title: 'Item 1',
            created_at: since,
            status_changed_at: since,
            archived_at: null,
          },
        },
      ] as never[],
      account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
    });
    await flush();
    await wrapper.get('input[value="aging"]').setValue(true);
    await flush();
    await wrapper.get('button.download').trigger('click');
    expect(downloaded).toBe('WEB-aging-work.csv');
    const [header, row] = (await blob!.text()).trim().split(/\r?\n/u);
    expect(header).toBe('Reference,Item,Status,Days in status,In status since');
    expect(row).toMatch(/^WEB-1,Item 1,In progress,\d+(\.\d+)?,2026-12-01T10:00:00.000Z$/u);
    wrapper.unmount();
  });

  it('charts the velocity of the cycles from the items on this device', async () => {
    const queries = fakeServer();
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:velocity';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    const { wrapper } = await mountApp({
      path: '/projects/WEB/insights',
      records: [
        ...RECORDS,
        ...[
          ['s1', 'status.todo', 'todo', 0],
          ['s4', 'status.done', 'done', 3],
          ['s5', 'status.cancelled', 'cancelled', 4],
        ].map(([id, name_key, category, position]) => ({
          kind: 'status',
          record: { id, project_id: 'p1', name_key, name: null, category, position },
        })),
        ...[
          ['i1', 's4', 3],
          ['i2', 's4', 5],
          ['i3', 's1', 2],
          ['i4', 's5', 8],
        ].map(([id, status_id, estimate]) => ({
          kind: 'item',
          record: {
            id,
            project_id: 'p1',
            cycle_id: 'c1',
            status_id,
            estimate,
            title: String(id),
            archived_at: null,
          },
        })),
      ] as never[],
      account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
    });
    await flush();
    await flush();
    const asked = queries.length;
    await wrapper.get('input[value="velocity"]').setValue(true);
    await flush();
    // Worked out on this device: nothing more is asked of the server.
    expect(queries).toHaveLength(asked);
    expect(wrapper.get('.chart h2').text()).toBe('Velocity');
    // Only the measure applies: velocity always compares the recent cycles.
    expect(wrapper.findAll('.controls select')).toHaveLength(1);
    expect(wrapper.get('.summary').text()).toBe('In the last ended cycle, 2 items were done.');
    const svg = wrapper.get('svg[role="img"]');
    expect(svg.findAll('rect[data-bar]')).toHaveLength(2);
    expect(svg.get('text.cycle-label').text()).toBe('Cycle 7');
    expect(
      wrapper.findAll('tbody tr').map((row) => row.findAll('th, td').map((cell) => cell.text())),
    ).toEqual([['Cycle 7', 'Nov 23\u2009–\u2009Dec 6, 2026', '3', '2']]);

    await wrapper.get('.controls select').setValue('estimate');
    await flush();
    expect(wrapper.get('.summary').text()).toBe(
      'In the last ended cycle, 8 estimate points were done.',
    );
    await wrapper.get('button.download').trigger('click');
    expect(downloaded).toBe('WEB-velocity.csv');
    expect((await blob!.text()).trim().split(/\r?\n/u)).toEqual([
      'Cycle,Starts,Ends,Planned,Completed',
      'Cycle 7,2026-11-23,2026-12-06,10,8',
    ]);
    wrapper.unmount();
  });

  it('starts on the chart a link names, and ignores one it does not offer', async () => {
    fakeServer();
    const { wrapper } = await open('/projects/WEB/insights?chart=velocity');
    expect(wrapper.get<HTMLInputElement>('input[value="velocity"]').element.checked).toBe(true);
    expect(wrapper.get('.chart h2').text()).toBe('Velocity');
    wrapper.unmount();
    const team = await open('/teams/DES/insights?chart=velocity');
    expect(team.wrapper.get<HTMLInputElement>('input[value="burn_up"]').element.checked).toBe(true);
    team.wrapper.unmount();
  });

  it('keeps the chart and the items picked in the address', async () => {
    fakeServer();
    const { wrapper, router } = await open();
    await wrapper.get('input[value="cycle_time"]').setValue(true);
    await flush();
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/insights?chart=cycle_time');
    await wrapper.get('.controls select').setValue('cycle:c1');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ chart: 'cycle_time', cycle: 'c1' });
    await wrapper.get('.controls select').setValue('release:r1');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ chart: 'cycle_time', release: 'r1' });
    await wrapper.get('input[value="burn_up"]').setValue(true);
    await wrapper.get('.controls select').setValue('all');
    await flush();
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/insights');
    wrapper.unmount();
  });

  it('keeps the period and the measure in the address, and starts on them', async () => {
    const queries = fakeServer();
    const { wrapper, router } = await open();
    const [, measure, period] = wrapper.findAll('.controls select');
    await measure!.setValue('estimate');
    await period!.setValue('12');
    await flush();
    expect(router.currentRoute.value.query).toEqual({ measure: 'estimate', weeks: '12' });
    wrapper.unmount();

    const linked = await open('/projects/WEB/insights?weeks=2&measure=estimate');
    expect(queries.at(-1)).toMatchObject({ measure: 'estimate' });
    expect(Date.parse(queries.at(-1)!.to) - Date.parse(queries.at(-1)!.from)).toBe(13 * 86_400_000);
    linked.wrapper.unmount();
    // Values it doesn't offer fall back to the defaults.
    const odd = await open('/projects/WEB/insights?weeks=5&measure=hours');
    expect(queries.at(-1)).toMatchObject({ measure: 'count' });
    expect(Date.parse(queries.at(-1)!.to) - Date.parse(queries.at(-1)!.from)).toBe(27 * 86_400_000);
    odd.wrapper.unmount();
  });

  it('needs a server', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/insights',
      records: RECORDS as never[],
    });
    expect(wrapper.text()).toContain('Connect to a server to see them.');
    wrapper.unmount();
  });
});

describe('niceTicks', () => {
  it.each([
    [0, [0, 1]],
    [3, [0, 1, 2, 3]],
    [7, [0, 2, 4, 6, 8]],
    [42, [0, 20, 40, 60]],
    [100, [0, 50, 100]],
    [1, [0, 1]],
  ])('%s', (max, ticks) => {
    expect(niceTicks(max)).toEqual(ticks);
  });
});
