import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { provenanceLens } from './provenance-lens.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Jana' } },
  { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Triage bot' } },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 7,
      title: 'Write copy',
      status_id: 's1',
      rank: 'a',
      version: 2,
      updated_at: '2026-12-01T11:00:00Z',
    },
  },
];

const ev = (id: string, type: string, payload: Record<string, unknown>, extra = {}) => ({
  seq: 1,
  id,
  type,
  schema_version: 1,
  workspace_id: 'w',
  occurred_at: '2026-12-01T10:00:00Z',
  actor: { id: 'a1', kind: 'human' },
  subject: { kind: 'item', id: 'i1' },
  payload,
  ...extra,
});

function fakeServer() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = String(input);
      calls.push(path);
      if (path.startsWith('/v1/items/i1/events'))
        return Response.json({
          events: [
            ev(
              'e2',
              'item.updated',
              { version: 2, changes: { status_id: { from: 's0', to: 's1' } } },
              {
                actor: { id: 'a2', kind: 'agent' },
                on_behalf_of: { id: 'a1', kind: 'human' },
                occurred_at: '2026-12-01T10:30:00Z',
              },
            ),
            ev('e1', 'item.created', { item: {} }),
          ],
          next_cursor: null,
        });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

const account = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out',
};

async function open(withAccount = true) {
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records as never[],
    ...(withAccount ? { account: account as never } : {}),
  });
  await flush();
  await flush();
  return mounted;
}

const rowOf = (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], label: string) =>
  wrapper.findAll('.item-pickers .row').find((row) => row.get('.label').text() === label)!;

describe('who set each property', () => {
  beforeEach(() => {
    localStorage.clear();
    provenanceLens.value = false;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('signs each property with whoever set it last, and reads the timeline once', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    expect(calls.filter((c) => c.includes('/events'))).toHaveLength(1);
    const status = rowOf(wrapper, 'Status').get('.signature');
    expect(status.text()).toContain('Set by Triage bot for Jana');
    // The tooltip says who and when, with the full date.
    expect(status.get('.visible').attributes('title')).toMatch(
      /^Set by Triage bot for Jana, .+ \(.*2026.*\)$/u,
    );
    // An agent's value that no person has set since always shows who set it.
    expect(status.classes()).toContain('unconfirmed');
    const priority = rowOf(wrapper, 'Priority').get('.signature');
    expect(priority.text()).toContain('Set by Jana');
    expect(priority.classes()).not.toContain('unconfirmed');
    wrapper.unmount();
  });

  it('Shift+P turns the lens on and off, and the device remembers it', async () => {
    fakeServer();
    const { wrapper } = await open();
    const pickers = () => wrapper.get('.item-pickers');
    expect(pickers().classes()).not.toContain('lens');
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'P', shiftKey: true, bubbles: true }),
    );
    await flush();
    expect(pickers().classes()).toContain('lens');
    expect(localStorage.getItem('meadowboard.provenanceLens')).toBe('on');
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'P', shiftKey: true, bubbles: true }),
    );
    await flush();
    expect(pickers().classes()).not.toContain('lens');
    expect(localStorage.getItem('meadowboard.provenanceLens')).toBeNull();
    wrapper.unmount();
  });

  it('shows no signatures and reads no timeline without a signed-in account', async () => {
    const calls = fakeServer();
    const { wrapper } = await open(false);
    expect(wrapper.find('.signature').exists()).toBe(false);
    expect(calls.filter((c) => c.includes('/events'))).toEqual([]);
    wrapper.unmount();
  });

  it('offers the page actions in the command palette, and turns the lens on from there', async () => {
    fakeServer();
    const { wrapper } = await open();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
    );
    await flush();
    const field = wrapper.get('dialog [role="combobox"]');
    await field.setValue('>');
    await flush();
    const names = () =>
      wrapper.findAll('dialog [role="option"] .mb-combobox__option-label').map((o) => o.text());
    expect(names()).toEqual([
      'New item',
      'Show or hide the sidebar',
      'Keyboard shortcuts',
      'Copy link',
      'Show who set each value',
      'Duplicate…',
      'Archive item',
    ]);
    await field.setValue('>who');
    await flush();
    expect(wrapper.get('dialog [role="option"]').attributes('aria-keyshortcuts')).toBe('Shift+P');
    await field.trigger('keydown', { key: 'Enter' });
    await flush();
    expect(wrapper.get('.item-pickers').classes()).toContain('lens');
    wrapper.unmount();
  });

  it('assigns the item to the person signed in on I, and goes to the due date on D', async () => {
    fakeServer();
    const { wrapper, engine } = await open();
    const press = (key: string) =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    press('i');
    await flush();
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['assign', { item_id: 'i1', assignee_actor_id: 'a1' }],
    ]);
    expect(rowOf(wrapper, 'Assignee').text()).toContain('Jana');
    press('d');
    await flush();
    expect((document.activeElement as HTMLInputElement | null)?.type).toBe('date');
    expect(document.activeElement?.id).toMatch(/-due_on$/);
    wrapper.unmount();
  });
});
