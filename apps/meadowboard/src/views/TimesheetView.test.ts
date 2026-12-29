import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';
import { resetTimerForTests } from '../timer/timer.ts';

const saved: { name: string; rows: string[][] }[] = [];
vi.mock('./download.ts', () => ({
  downloadCsv: (name: string, rows: string[][]) => saved.push({ name, rows }),
}));

const ME = 'a1';
const project = (id: string, key: string, name: string) => ({
  kind: 'project',
  record: { id, key, name, archived_at: null },
});
const records = [
  project('p1', 'WEB', 'Website'),
  project('p2', 'API', 'Gateway'),
  { kind: 'actor', record: { id: ME, kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Ada' } },
];
const ROWS = [
  {
    spent_by_actor_id: ME,
    project_id: 'p1',
    total_minutes: 90,
    days: [
      { date: '2026-12-15', minutes: 60 },
      { date: '2026-12-16', minutes: 30 },
    ],
  },
  {
    spent_by_actor_id: 'a2',
    project_id: 'p2',
    total_minutes: 45,
    days: [{ date: '2026-12-16', minutes: 45 }],
  },
];
const entry = (id: string, day: string, minutes: number) => ({
  worklog: {
    id,
    item_id: 'i1',
    actor_id: 'a2',
    on_behalf_of_actor_id: ME,
    spent_by_actor_id: ME,
    minutes,
    spent_on: day,
    note: id === 'w1' ? '=1+1' : '',
    created_at: `${day}T10:00:00Z`,
  },
  project_id: 'p1',
  item_ref: 'WEB-1',
  item_title: 'Fix the leak',
});

function fakeServer(options: { fail?: boolean; noTimers?: boolean } = {}) {
  const asked: URL[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(String(input), 'http://x');
      if (url.pathname === '/v1/me')
        return json({ actor: { id: ME, kind: 'human' }, role: 'member' });
      if (url.pathname === '/v1/timer')
        return options.noTimers ? json({}, 404) : json({ timer: null });
      if (url.pathname.startsWith('/v1/timesheet')) {
        asked.push(url);
        if (options.fail) return json({}, 503);
      }
      if (url.pathname === '/v1/timesheet') {
        const who = url.searchParams.get('spent_by');
        const rows = ROWS.filter((r) => !who || r.spent_by_actor_id === who);
        return json({
          from: url.searchParams.get('from'),
          to: url.searchParams.get('to'),
          total_minutes: rows.reduce((sum, r) => sum + r.total_minutes, 0),
          rows,
        });
      }
      if (url.pathname === '/v1/timesheet/entries')
        return url.searchParams.get('cursor')
          ? json({ entries: [entry('w2', '2026-12-15', 60)], next_cursor: null })
          : json({ entries: [entry('w1', '2026-12-16', 30)], next_cursor: 'c2' });
      return json({}, 404);
    }),
  );
  return asked;
}

let mounted: { unmount: () => void } | undefined;
async function open(path = '/timesheet?day=2026-12-16') {
  const result = await mountApp({
    path,
    records: records as never[],
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  mounted = result.wrapper;
  await flush();
  await flush();
  return result;
}
const totalText = () =>
  document.querySelector('[data-timesheet-total] [aria-hidden]')?.textContent?.trim();
const rowNames = () =>
  [...document.querySelectorAll('tbody th')].map((cell) => cell.textContent?.trim());

beforeEach(() => {
  resetMeForTests();
  resetTimerForTests();
  saved.splice(0);
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

describe('the timesheet', () => {
  it('starts on your own week, by project and day', async () => {
    const asked = fakeServer();
    await open();
    expect(Object.fromEntries(asked[0]!.searchParams)).toMatchObject({ spent_by: ME });
    expect(rowNames()).toEqual(['Website']);
    expect(document.querySelectorAll('thead th')).toHaveLength(9);
    expect(totalText()).toBe('1:30');
    expect(document.querySelector('.entries li')?.textContent).toContain('Fix the leak');
  });

  it('shows everyone, each with their projects, and keeps it in the address', async () => {
    const asked = fakeServer();
    const { wrapper, router } = await open();
    await wrapper.get('select[id$="-person"]').setValue('everyone');
    await flush();
    await flush();
    expect(asked.at(-1)!.searchParams.has('spent_by')).toBe(false);
    expect(router.currentRoute.value.query).toMatchObject({ person: 'everyone' });
    expect(rowNames()).toEqual(['Ada', 'Gateway', 'Jana', 'Website']);
    expect(totalText()).toBe('2:15');
  });

  it('asks for the project and period picked, and moves between periods', async () => {
    const asked = fakeServer();
    const { wrapper } = await open('/timesheet?day=2026-12-16&period=month&project=WEB');
    expect(Object.fromEntries(asked[0]!.searchParams)).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-31',
      project_id: 'p1',
    });
    await wrapper.get('button[aria-label="Previous month"]').trigger('click');
    await flush();
    await flush();
    expect(Object.fromEntries(asked.at(-1)!.searchParams)).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('ignores a day in the address that does not exist', async () => {
    fakeServer();
    await open('/timesheet?day=2026-02-31');
    expect(rowNames()).toEqual(['Website']);
  });

  it('downloads the totals of each day', async () => {
    fakeServer();
    const { wrapper } = await open('/timesheet?day=2026-12-16&person=everyone&period=month');
    await wrapper.get('.download button').trigger('click');
    await flush();
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
      el.textContent?.includes('Totals per day'),
    );
    item!.click();
    await flush();
    expect(saved).toEqual([
      {
        name: 'timesheet-2026-12-01-2026-12-31.csv',
        rows: [
          ['Person', 'Project key', 'Project', 'Day', 'Minutes', 'Hours'],
          ['Ada', 'API', 'Gateway', '2026-12-16', '45', '0.75'],
          ['Jana', 'WEB', 'Website', '2026-12-15', '60', '1'],
          ['Jana', 'WEB', 'Website', '2026-12-16', '30', '0.5'],
        ],
      },
    ]);
  });

  it('downloads every entry, also those not shown yet', async () => {
    fakeServer();
    const { wrapper } = await open();
    await wrapper.get('.download button').trigger('click');
    await flush();
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
      el.textContent?.includes('Every entry'),
    );
    item!.click();
    await flush();
    expect(saved[0]!.rows).toHaveLength(3);
    expect(saved[0]!.rows[1]).toEqual([
      '2026-12-16',
      'Jana',
      'Website',
      'WEB-1',
      'Fix the leak',
      '30',
      '0.5',
      '=1+1',
      'Ada',
    ]);
  });

  it('says so when it can’t be loaded', async () => {
    fakeServer({ fail: true });
    const { wrapper } = await open();
    expect(wrapper.get('main [role="alert"]').text()).toMatch(/couldn't be loaded/);
  });

  it('is in the navigation only when the server tracks time', async () => {
    fakeServer();
    const first = await open('/projects');
    expect(first.wrapper.find('nav a[href="/timesheet"]').exists()).toBe(true);
    first.wrapper.unmount();
    resetMeForTests();
    resetTimerForTests();
    fakeServer({ noTimers: true });
    const second = await open('/projects');
    expect(second.wrapper.find('nav a[href="/timesheet"]').exists()).toBe(false);
  });
});
