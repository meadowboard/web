import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';

const records = (archived = false) => [
  {
    kind: 'project',
    record: {
      id: 'p1',
      key: 'WEB',
      name: 'Website',
      archived_at: archived ? '2026-12-01T00:00:00Z' : null,
    },
  },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', category: 'todo', position: 0 },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Fix the leak',
      status_id: 's1',
      rank: 'a',
      priority: 0,
      version: 3,
    },
  },
  { kind: 'actor', record: { id: ME, kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'human', display_name: 'Ada' } },
];

const worklog = (id: string, actor: string, minutes: number, spentOn: string, note = '') => ({
  id,
  item_id: 'i1',
  actor_id: actor,
  on_behalf_of_actor_id: null,
  minutes,
  spent_on: spentOn,
  note,
  created_at: `${spentOn}T10:00:00Z`,
});

type Call = {
  path: string;
  method: string;
  body?: { name: string; args: Record<string, unknown> };
};

function fakeServer(
  options: {
    role?: string;
    reject?: string;
    more?: boolean;
    unreachable?: boolean;
    assistant?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  let entries = [
    worklog('w1', ME, 90, '2026-12-18', 'Pairing on the fix'),
    worklog('w2', 'a2', 30, '2026-12-17'),
  ];
  if (options.assistant)
    entries.unshift({ ...worklog('w0', 'a2', 20, '2026-12-19'), spent_by_actor_id: ME } as never);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, method, body });
      if (path === '/v1/me')
        return json({ actor_id: ME, role: options.role ?? 'member', display_name: 'Jana' });
      if (path.startsWith('/v1/items/i1/worklogs')) {
        if (options.unreachable) return new Response(null, { status: 503 });
        if (path.includes('cursor=c2'))
          return json({
            worklogs: [worklog('w3', 'a2', 15, '2026-12-01')],
            total_minutes: 135,
            next_cursor: null,
          });
        return json({
          worklogs: entries,
          total_minutes: entries.reduce((sum, w) => sum + w.minutes, 0) + (options.more ? 15 : 0),
          next_cursor: options.more ? 'c2' : null,
        });
      }
      if (path === '/v1/mutations') {
        if (options.reject) return json({ reason_key: options.reject }, 422);
        if (body.name === 'logWork')
          entries = [
            worklog(body.args.worklog_id, ME, body.args.minutes, body.args.spent_on),
            ...entries,
          ];
        if (body.name === 'deleteWorklog')
          entries = entries.filter((w) => w.id !== body.args.worklog_id);
        return json({ status: 'applied', seq: 9 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open(archived = false) {
  const result = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records(archived) as never[],
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  mounted = result.wrapper;
  return result;
}

const section = () => document.querySelector('section[data-worklog]') ?? undefined;
const entries = () => [...(section()?.querySelectorAll('li') ?? [])];
const mutations = (calls: Call[]) =>
  calls
    .filter((c) => c.path === '/v1/mutations' && /Work|Worklog/.test(c.body?.name ?? ''))
    .map((c) => [c.body?.name, c.body?.args]);
const live = () => document.querySelector('[data-mb-live="polite"]')?.textContent;

beforeEach(() => resetMeForTests());
let mounted: { unmount: () => void } | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

describe('time logged on an item', () => {
  it('shows the total and each entry with who logged it, the day and the note', async () => {
    fakeServer();
    await open();
    expect(section()?.querySelector('h3')?.textContent).toContain('2 hr');
    const rows = entries();
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('1 hr 30 min');
    expect(rows[0]?.textContent).toContain('Jana');
    expect(rows[0]?.textContent).toContain('Pairing on the fix');
    expect(rows[1]?.textContent).toContain('30 min');
    expect(rows[1]?.textContent).toContain('Ada');
  });

  it('shows whose time it is when an assistant logged it', async () => {
    fakeServer({ assistant: true });
    await open();
    expect(entries()[0]?.textContent).toContain('Jana, Dec 19, 2026, logged by Ada');
  });

  it('offers delete only on your own entries to a member', async () => {
    fakeServer();
    await open();
    const [mine, theirs] = entries();
    expect(mine?.querySelector('button')?.getAttribute('aria-label')).toMatch(
      /^Delete 1 hr 30 min/,
    );
    expect(theirs?.querySelector('button')).toBeNull();
  });

  it('lets an admin delete anyone’s entry', async () => {
    fakeServer({ role: 'admin' });
    await open();
    expect(entries()[1]?.querySelector('button')).not.toBeNull();
  });

  it('logs time from hours, minutes, a day and a note', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    const toggle = wrapper.find('[data-worklog-toggle]');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    await toggle.trigger('click');
    await flush();
    expect(toggle.attributes('aria-expanded')).toBe('true');
    expect(document.activeElement?.hasAttribute('data-worklog-hours')).toBe(true);
    await wrapper.find('[data-worklog-hours]').setValue('1');
    await wrapper.find('[data-worklog-minutes]').setValue('15');
    await wrapper.find('[data-worklog-day]').setValue('2026-12-19');
    await wrapper.find('[data-worklog-note]').setValue('  Review  ');
    await wrapper.find('form[novalidate]').trigger('submit');
    await flush();
    await flush();
    const [[name, args]] = mutations(calls) as [[string, Record<string, unknown>]];
    expect(name).toBe('logWork');
    expect(args).toMatchObject({
      item_id: 'i1',
      minutes: 75,
      spent_on: '2026-12-19',
      note: 'Review',
    });
    await vi.waitFor(() => expect(live()).toBe('Logged 1 hr 15 min'));
    expect(entries()).toHaveLength(3);
    expect(document.activeElement?.hasAttribute('data-worklog-toggle')).toBe(true);
  });

  it('leaves the note out when it is empty', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.find('[data-worklog-toggle]').trigger('click');
    await wrapper.find('[data-worklog-minutes]').setValue('20');
    await wrapper.find('form[novalidate]').trigger('submit');
    await flush();
    const [[, args]] = mutations(calls) as [[string, Record<string, unknown>]];
    expect(args).not.toHaveProperty('note');
    expect(args.minutes).toBe(20);
  });

  it.each([
    ['', '', 'Enter whole hours and minutes, at least 1 minute.'],
    ['1.5', '', 'Enter whole hours and minutes, at least 1 minute.'],
    ['24', '1', 'One entry can be at most 24 hours.'],
  ])('refuses %s h %s min', async (hours, minutes, message) => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.find('[data-worklog-toggle]').trigger('click');
    await wrapper.find('[data-worklog-hours]').setValue(hours);
    await wrapper.find('[data-worklog-minutes]').setValue(minutes);
    await wrapper.find('form[novalidate]').trigger('submit');
    await flush();
    expect(mutations(calls)).toEqual([]);
    const hoursField = wrapper.find('[data-worklog-hours]');
    expect(hoursField.attributes('aria-invalid')).toBe('true');
    const errorId = hoursField.attributes('aria-describedby');
    expect(document.getElementById(errorId!)?.textContent?.trim()).toBe(message);
    expect(document.activeElement).toBe(hoursField.element);
  });

  it('says so when the server refuses', async () => {
    fakeServer({ reject: 'worklog.not_allowed' });
    const { wrapper } = await open();
    await wrapper.find('[data-worklog-toggle]').trigger('click');
    await wrapper.find('[data-worklog-minutes]').setValue('20');
    await wrapper.find('form[novalidate]').trigger('submit');
    await flush();
    expect(wrapper.find('form[novalidate] [role="alert"]').text()).toBe(
      "The time couldn't be logged. Try again.",
    );
  });

  it('deletes an entry and moves focus to the heading', async () => {
    const calls = fakeServer();
    await open();
    entries()[0]!.querySelector('button')!.click();
    await flush();
    await flush();
    expect(mutations(calls)).toEqual([['deleteWorklog', { worklog_id: 'w1' }]]);
    expect(entries()).toHaveLength(1);
    await vi.waitFor(() => expect(live()).toBe('Deleted 1 hr 30 min of logged time'));
    expect(document.activeElement?.tagName).toBe('H3');
  });

  it('loads more entries', async () => {
    fakeServer({ more: true });
    const { wrapper } = await open();
    await wrapper.find('[data-worklog-more]').trigger('click');
    await flush();
    expect(entries()).toHaveLength(3);
    expect(wrapper.find('[data-worklog-more]').exists()).toBe(false);
  });

  it('shows nothing when the server can’t be reached', async () => {
    fakeServer({ unreachable: true });
    await open();
    expect(section()).toBeUndefined();
  });

  it('offers no logging or deleting in an archived project', async () => {
    fakeServer({ role: 'owner' });
    const { wrapper } = await open(true);
    expect(entries()).toHaveLength(2);
    expect(wrapper.find('[data-worklog-toggle]').exists()).toBe(false);
    expect(section()?.querySelector('li button')).toBeNull();
  });
});
