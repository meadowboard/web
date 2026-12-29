import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';
import { resetUndoForTests, undo } from '../undo.ts';
import { resetToastsForTests } from '@meadowboard/ui';
import { resetTimerForTests } from './timer.ts';

const ME = 'a1';
const MINUTE = 60_000;
const item = (id: string, number: number, title: string) => ({
  kind: 'item',
  record: {
    id,
    project_id: 'p1',
    number,
    title,
    status_id: 's1',
    rank: id,
    priority: 0,
    version: 1,
  },
});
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
  item('i1', 1, 'Fix the leak'),
  item('i2', 2, 'Paint the fence'),
  { kind: 'actor', record: { id: ME, kind: 'human', display_name: 'Jana' } },
];

type Timer = { item_id: string; started_at: string } | null;
type Options = { timer?: Timer; role?: string; noTimers?: boolean; reject?: string };

const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();

/** A server that keeps one timer and records the mutations it was sent. */
function fakeServer(options: Options = {}) {
  const server = {
    timer: options.timer ?? null,
    mutations: [] as [string, Record<string, unknown>][],
    reads: 0,
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      if (path === '/v1/me')
        return json({ actor: { id: ME, kind: 'human' }, role: options.role ?? 'member' });
      if (path === '/v1/timer') {
        server.reads += 1;
        return options.noTimers ? json({}, 404) : json({ timer: server.timer });
      }
      if (path.includes('/worklogs'))
        return json({ worklogs: [], total_minutes: 0, next_cursor: null });
      if (path === '/v1/mutations') {
        const { name, args } = JSON.parse(init?.body as string);
        if (!/Timer|Worklog/.test(name)) return json({ status: 'applied' });
        server.mutations.push([name, args]);
        if (options.reject) return json({ status: 'rejected', reason_key: options.reject });
        if (name === 'startTimer') server.timer = { item_id: args.item_id, started_at: ago(0) };
        if (name === 'stopTimer' || name === 'discardTimer') server.timer = null;
        return json({ status: 'applied', seq: 2 });
      }
      return json({}, 404);
    }),
  );
  return server;
}

let mounted: { unmount: () => void } | undefined;
async function open(path = '/projects/WEB/items/i1', archived = false) {
  const result = await mountApp({
    path,
    records: records(archived) as never[],
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  mounted = result.wrapper;
  await flush();
  await flush();
  return result;
}
const settle = async () => {
  await flush();
  await flush();
};
const messages = () =>
  [...document.querySelectorAll('.mb-toast-message')].map((p) => p.textContent);

beforeEach(() => {
  resetMeForTests();
  resetTimerForTests();
  resetUndoForTests();
  resetToastsForTests();
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

describe('the timer on an item', () => {
  it('starts, then offers a note and Stop with focus on Stop', async () => {
    const server = fakeServer();
    const { wrapper } = await open();
    expect(wrapper.find('[data-running-timer]').exists()).toBe(false);
    await wrapper.get('[data-timer-start]').trigger('click');
    await settle();
    expect(server.mutations).toEqual([['startTimer', { item_id: 'i1' }]]);
    expect(wrapper.get('[data-item-timer]').text()).toContain('0 min');
    expect(document.activeElement?.hasAttribute('data-timer-stop')).toBe(true);
    expect(wrapper.get('[data-running-timer]').text()).toContain('WEB-1');
  });

  it('stops: logs the time with the note on the day it started, and can be undone', async () => {
    const started = ago(75);
    const server = fakeServer({ timer: { item_id: 'i1', started_at: started } });
    const { wrapper } = await open();
    expect(wrapper.get('[data-item-timer]').text()).toContain('1 hr 15 min');
    await wrapper.get('[data-timer-note]').setValue('  Found the hole ');
    await wrapper.get('[data-timer-stop]').trigger('click');
    await settle();
    const [[name, args]] = server.mutations as [[string, Record<string, unknown>]];
    const day = new Date(started);
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(name).toBe('stopTimer');
    expect(args).toMatchObject({
      item_id: 'i1',
      note: 'Found the hole',
      spent_on: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
    });
    expect(messages()).toEqual(['Logged 1 hr 15 min on WEB-1']);
    expect(document.activeElement?.hasAttribute('data-timer-start')).toBe(true);

    await undo();
    expect(server.mutations[1]).toEqual(['deleteWorklog', { worklog_id: args.worklog_id }]);
  });

  it('logs the time on the other item before starting here', async () => {
    const server = fakeServer({ timer: { item_id: 'i2', started_at: ago(30) } });
    const { wrapper } = await open();
    const button = wrapper.get('[data-timer-start]');
    expect(document.getElementById(button.attributes('aria-describedby')!)?.textContent).toContain(
      'Your timer is running on WEB-2.',
    );
    await button.trigger('click');
    await settle();
    expect(server.mutations.map(([name, args]) => [name, args.item_id])).toEqual([
      ['stopTimer', 'i2'],
      ['startTimer', 'i1'],
    ]);
    expect(messages()).toEqual(['Logged 30 min on WEB-2. The timer now runs here.']);
  });

  it('leaves the other timer alone when its time can’t be logged', async () => {
    const server = fakeServer({
      timer: { item_id: 'i2', started_at: ago(1500) },
      reject: 'timer.too_long',
    });
    const { wrapper } = await open();
    await wrapper.get('[data-timer-start]').trigger('click');
    await settle();
    expect(server.mutations.map(([name]) => name)).toEqual(['stopTimer']);
    expect(messages()[0]).toMatch(/over 24 hours/);
  });

  it('asks before discarding time', async () => {
    const server = fakeServer({ timer: { item_id: 'i1', started_at: ago(12) } });
    const { wrapper } = await open();
    await wrapper.get('[data-timer-discard]').trigger('click');
    await settle();
    expect(server.mutations).toEqual([]);
    expect(document.querySelector('dialog[open]')?.textContent).toContain('12 min');
    await wrapper.get('[data-timer-discard-confirm]').trigger('click');
    await settle();
    expect(server.mutations).toEqual([['discardTimer', { item_id: 'i1' }]]);
    expect(messages()).toEqual(['Timer discarded']);
  });

  it('offers only Discard once it ran for more than a day', async () => {
    fakeServer({ timer: { item_id: 'i1', started_at: ago(1441) } });
    const { wrapper } = await open();
    expect(wrapper.get('[data-item-timer]').text()).toContain('over 24 hours');
    expect(wrapper.find('[data-timer-stop]').exists()).toBe(false);
    expect(wrapper.find('[data-running-timer] button').exists()).toBe(false);
    expect(wrapper.find('[data-timer-discard]').exists()).toBe(true);
  });

  it.each([
    ['a server without timers', { noTimers: true }, false],
    ['a guest', { role: 'guest' }, false],
    ['an archived project', {}, true],
  ])('offers no timer to %s', async (_, options, archived) => {
    fakeServer(options);
    const { wrapper } = await open(undefined, archived);
    expect(wrapper.find('section[data-worklog]').exists()).toBe(true);
    expect(wrapper.find('[data-timer-start]').exists()).toBe(false);
  });
});

describe('the running timer in the shell', () => {
  it('links to the item and stops from any page', async () => {
    const server = fakeServer({ timer: { item_id: 'i2', started_at: ago(5) } });
    const { wrapper } = await open('/projects');
    const shell = wrapper.get('[data-running-timer]');
    expect(shell.get('a').attributes('href')).toBe('/projects/WEB/items/i2');
    expect(shell.text()).toContain('WEB-2: Paint the fence. Running for 5 min');
    await shell.get('button').trigger('click');
    await settle();
    expect(server.mutations.map(([name]) => name)).toEqual(['stopTimer']);
    expect(wrapper.find('[data-running-timer]').exists()).toBe(false);
  });

  it('follows a timer started somewhere else', async () => {
    const server = fakeServer();
    const { wrapper, engine } = await open('/projects');
    server.timer = { item_id: 'i1', started_at: ago(0) };
    await engine.applyEvents([
      {
        seq: 2,
        id: 'e2',
        type: 'timer.started',
        schema_version: 1,
        workspace_id: 'w',
        occurred_at: ago(0),
        actor: { id: 'bot', kind: 'agent' },
        subject: { kind: 'actor', id: ME },
        payload: { timer: server.timer },
      } as never,
    ]);
    await settle();
    expect(wrapper.get('[data-running-timer]').text()).toContain('WEB-1');
  });

  it('keeps showing the timer when the server can’t be reached', async () => {
    const options: Options = { timer: { item_id: 'i1', started_at: ago(3) } };
    const server = fakeServer(options);
    const { wrapper } = await open('/projects');
    options.noTimers = true;
    const reads = server.reads;
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(server.reads).toBe(reads + 1);
    expect(wrapper.find('[data-running-timer]').exists()).toBe(true);
  });
});
