import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  BridgeFailure,
  BridgeHost,
  frameUrl,
  MAX_MALFORMED,
  READY_TIMEOUT_MS,
  sandboxFor,
  type BridgeHostOptions,
  type MutationPolicy,
} from './host.ts';
import { envelope, MAX_PENDING_REQUESTS, type BridgeContext } from './protocol.ts';

const ITEM = '0193a7a0-0000-7000-8000-000000000001';
const SECRET = '0193a7a0-0000-7000-8000-000000000002';
const PROJECT = '0193a7a0-0000-7000-8000-000000000003';
const MUTATION_ID = '0193a7a0-0000-7000-8000-000000000004';

class FakeWindow {
  listener: ((event: MessageEvent) => void) | undefined;
  addEventListener(_type: string, listener: (event: MessageEvent) => void) {
    this.listener = listener;
  }
  removeEventListener() {
    this.listener = undefined;
  }
  dispatch(data: unknown, source: unknown, origin = 'null') {
    this.listener?.({ data, source, origin } as MessageEvent);
  }
}

class FakeFrameWindow {
  posted: { message: Record<string, unknown>; target: string; transfer?: MessagePort[] }[] = [];
  postMessage(message: Record<string, unknown>, target: string, transfer?: MessagePort[]) {
    this.posted.push({ message, target, transfer });
  }
}

const policies: Record<string, MutationPolicy> = {
  setStatus: { scopes: ['items:write'], actors: ['human', 'agent', 'app'], risk: 'low' },
  deleteItem: { scopes: ['items:write'], actors: ['human', 'agent', 'app'], risk: 'high' },
  inviteMember: { scopes: ['members:write'], actors: ['human'], risk: 'medium' },
};

const items: Record<string, Record<string, unknown>> = {
  [ITEM]: { id: ITEM, title: 'Open', confidential: false },
  [SECRET]: { id: SECRET, title: 'Secret', confidential: true },
};

describe('BridgeHost', () => {
  let win: FakeWindow;
  let frame: FakeFrameWindow;
  let host: BridgeHost;
  let calls: { name: string; args: unknown[] }[];
  let timers: { run: () => void; ms: number }[];
  let clock: number;
  let errors: string[];
  let port: MessagePort | undefined;
  let received: Record<string, unknown>[];
  let confirmAnswer: boolean;
  let online: boolean;

  const context: BridgeContext = {
    slot: 'item_side_panel',
    workspace_url: 'https://acme.example',
    project_id: PROJECT,
    item_id: ITEM,
    actor_id: '0193a7a0-0000-7000-8000-0000000000aa',
  };

  function create(overrides: Partial<BridgeHostOptions> = {}) {
    const record =
      (name: string, value?: unknown) =>
      (...args: unknown[]) => {
        calls.push({ name, args });
        return value;
      };
    host = new BridgeHost({
      window: win as unknown as BridgeHostOptions['window'],
      frame: { contentWindow: frame as unknown as Window },
      sameOrigin: null,
      app: { id: '0193a7a0-0000-7000-8000-0000000000bb', manifest_id: 'com.example.notes' },
      scopes: ['items:read', 'items:write', 'comments:read'],
      context,
      theme: { name: 'dark', tokens: { '--mb-color-text': '#fff' } },
      locale: 'cs',
      read: async (method, params) => {
        calls.push({ name: method, args: [params] });
        if (method === 'item.get') {
          const item = items[String(params.item_id)];
          if (!item) throw Object.assign(new Error('404'), { reason_key: 'item.not_found' });
          return { item, links: [], attachments: [] };
        }
        if (method === 'items.list') return { items: Object.values(items), next_cursor: null };
        if (method === 'comments.list') return { comments: [{ id: 'c' }], next_cursor: null };
        throw new Error('database password is hunter2');
      },
      mutationPolicy: (name) => policies[name],
      confirm: async (m) => {
        calls.push({ name: 'confirm', args: [m] });
        return confirmAnswer;
      },
      submit: async (m) => {
        calls.push({ name: 'submit', args: [m] });
        return { status: 'applied', seq: 7 };
      },
      navigate: record('navigate') as BridgeHostOptions['navigate'],
      notify: record('notify'),
      resize: record('resize'),
      currentHeight: () => 480,
      close: record('close'),
      isOnline: () => online,
      onReady: record('ready'),
      onError: (reason) => errors.push(reason),
      now: () => clock,
      setTimer: (run, ms) => {
        const timer = { run, ms };
        timers.push(timer);
        return timer;
      },
      clearTimer: (t) => {
        timers = timers.filter((x) => x !== t);
      },
      ...overrides,
    });
    host.start();
  }

  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  async function handshake(versions = [1]) {
    win.dispatch(envelope({ type: 'hello', versions }), frame);
    port = frame.posted[0]?.transfer?.[0];
    if (port) {
      port.onmessage = (e) => received.push(e.data as Record<string, unknown>);
      port.postMessage(envelope({ type: 'ready' }));
    }
    await tick();
    // A port delivers its messages asynchronously, later than a fixed delay on a busy machine.
    for (let waited = 0; port && !host.ready && waited < 100; waited++) await tick();
  }

  let nextId = 0;
  async function request(method: string, params?: Record<string, unknown>) {
    const id = `r${++nextId}`;
    port!.postMessage(envelope({ type: 'request', id, method, ...(params ? { params } : {}) }));
    await tick();
    for (let waited = 0; !received.some((m) => m.reply_to === id) && waited < 100; waited++)
      await tick();
    return received.find((m) => m.reply_to === id);
  }

  beforeEach(() => {
    win = new FakeWindow();
    frame = new FakeFrameWindow();
    calls = [];
    timers = [];
    clock = 0;
    errors = [];
    received = [];
    confirmAnswer = true;
    online = true;
    port = undefined;
    create();
  });

  afterEach(() => {
    host.destroy();
    port?.close();
  });

  describe('handshake', () => {
    it('answers hello from its own frame with connect and a port, then reports ready', async () => {
      await handshake();
      expect(frame.posted).toHaveLength(1);
      const { message, target, transfer } = frame.posted[0]!;
      expect(target).toBe('*');
      expect(transfer).toHaveLength(1);
      expect(message).toEqual({
        mb: 'app-bridge',
        v: 1,
        type: 'connect',
        version: 1,
        app: { id: '0193a7a0-0000-7000-8000-0000000000bb', manifest_id: 'com.example.notes' },
        locale: 'cs',
        theme: { name: 'dark', tokens: { '--mb-color-text': '#fff' } },
        scopes: ['items:read', 'items:write', 'comments:read'],
        context,
      });
      expect(host.ready).toBe(true);
      expect(calls.map((c) => c.name)).toEqual(['ready']);
      expect(timers).toEqual([]);
    });

    it('ignores hello from any other window, and a second hello', async () => {
      win.dispatch(envelope({ type: 'hello', versions: [1] }), {});
      expect(frame.posted).toEqual([]);
      await handshake();
      win.dispatch(envelope({ type: 'hello', versions: [1] }), frame);
      expect(frame.posted).toHaveLength(1);
    });

    it('with allow-same-origin, also checks the origin and targets it', () => {
      host.destroy();
      create({ sameOrigin: 'https://notes.example' });
      win.dispatch(envelope({ type: 'hello', versions: [1] }), frame, 'https://evil.example');
      expect(frame.posted).toEqual([]);
      win.dispatch(envelope({ type: 'hello', versions: [1] }), frame, 'https://notes.example');
      expect(frame.posted[0]?.target).toBe('https://notes.example');
    });

    it('sends version null without a port when no version is shared', async () => {
      await handshake([7]);
      expect(frame.posted[0]?.message).toEqual({
        mb: 'app-bridge',
        v: 1,
        type: 'connect',
        version: null,
      });
      expect(frame.posted[0]?.transfer).toBeUndefined();
      expect(errors).toEqual(['version']);
    });

    it('shows the error state when ready does not arrive in time', () => {
      expect(timers.map((t) => t.ms)).toEqual([READY_TIMEOUT_MS]);
      timers[0]!.run();
      expect(errors).toEqual(['timeout']);
    });
  });

  describe('requests', () => {
    beforeEach(() => handshake());

    it('context.get returns the current context', async () => {
      expect(await request('context.get')).toMatchObject({
        type: 'response',
        ok: true,
        result: context,
      });
    });

    it('item.get defaults to the item in context', async () => {
      const response = await request('item.get');
      expect(response).toMatchObject({ ok: true, result: { item: { id: ITEM } } });
    });

    it('hides confidential items as not found without confidential:read', async () => {
      expect(await request('item.get', { item_id: SECRET })).toMatchObject({
        ok: false,
        error: { reason_key: 'item.not_found' },
      });
      const list = await request('items.list', { project_id: PROJECT });
      expect((list!.result as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([ITEM]);
      expect(await request('comments.list', { item_id: SECRET })).toMatchObject({
        ok: false,
        error: { reason_key: 'item.not_found' },
      });
      expect(calls.filter((c) => c.name === 'comments.list')).toEqual([]);
    });

    it('shows confidential items with confidential:read', async () => {
      host.destroy();
      port?.close();
      received = [];
      frame = new FakeFrameWindow();
      create({ scopes: ['items:read', 'confidential:read'] });
      await handshake();
      expect(await request('item.get', { item_id: SECRET })).toMatchObject({ ok: true });
    });

    it('refuses reads without their scope and names it', async () => {
      expect(await request('project.get', { project_id: PROJECT })).toMatchObject({
        ok: false,
        error: { reason_key: 'bridge.scope_missing', scope: 'projects:read' },
      });
    });

    it('passes API reasons through and never leaks internal error text', async () => {
      expect(await request('item.get', { item_id: PROJECT })).toMatchObject({
        error: { reason_key: 'item.not_found' },
      });
      host.destroy();
      port?.close();
      received = [];
      frame = new FakeFrameWindow();
      create({ scopes: ['projects:read'] });
      await handshake();
      const response = await request('project.get', { project_id: PROJECT });
      expect(response?.error).toEqual({ reason_key: 'bridge.not_available' });
      expect(JSON.stringify(response)).not.toContain('hunter2');
    });

    it.each([
      ['unknown method', 'files.delete', undefined, 'bridge.unknown_method'],
      ['bad id', 'item.get', { item_id: 'nope' }, 'bridge.params_invalid'],
      [
        'navigate to both',
        'navigate',
        { item_id: ITEM, project_id: PROJECT },
        'bridge.params_invalid',
      ],
      ['empty notify', 'notify', { message: '', tone: 'info' }, 'bridge.params_invalid'],
      ['bad tone', 'notify', { message: 'Hi', tone: 'loud' }, 'bridge.params_invalid'],
      ['close a side panel', 'dialog.close', {}, 'bridge.not_available'],
    ])('%s → %s', async (_name, method, params, reason) => {
      expect(await request(method, params)).toMatchObject({
        ok: false,
        error: { reason_key: reason },
      });
    });

    it('navigate and notify call the host; notifications are throttled', async () => {
      expect(await request('navigate', { item_id: ITEM })).toMatchObject({ ok: true, result: {} });
      await request('notify', { message: 'Saved', tone: 'success' });
      clock = 1000;
      await request('notify', { message: 'Again', tone: 'info' });
      clock = 2000;
      await request('notify', { message: 'Later', tone: 'danger' });
      expect(calls.filter((c) => c.name !== 'ready').map((c) => [c.name, ...c.args])).toEqual([
        ['navigate', { item_id: ITEM }],
        ['notify', 'Saved', 'success'],
        ['notify', 'Later', 'danger'],
      ]);
    });

    it('resize clamps inline frames', async () => {
      expect(await request('resize', { height: 10 })).toMatchObject({ result: { height: 48 } });
      expect(await request('resize', { height: 9000 })).toMatchObject({ result: { height: 2000 } });
      expect(calls.filter((c) => c.name === 'resize').map((c) => c.args[0])).toEqual([48, 2000]);
    });

    it('rate-limits more than 20 pending requests', async () => {
      host.destroy();
      port?.close();
      received = [];
      frame = new FakeFrameWindow();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      create({
        navigate: () => gate,
      });
      await handshake();
      for (let i = 0; i <= MAX_PENDING_REQUESTS; i++) {
        port!.postMessage(
          envelope({ type: 'request', id: `n${i}`, method: 'navigate', params: { item_id: ITEM } }),
        );
      }
      await tick();
      expect(received).toEqual([
        expect.objectContaining({
          reply_to: `n${MAX_PENDING_REQUESTS}`,
          error: { reason_key: 'bridge.rate_limited' },
        }),
      ]);
      release();
      await tick();
      expect(received).toHaveLength(MAX_PENDING_REQUESTS + 1);
    });

    it('closes the port after repeated malformed messages', async () => {
      for (let i = 0; i < MAX_MALFORMED; i++)
        port!.postMessage({ mb: 'app-bridge', v: 1, type: 'request' });
      await tick();
      expect(errors).toEqual(['malformed']);
    });

    it('ignores unrelated postMessage traffic', async () => {
      for (let i = 0; i < MAX_MALFORMED * 2; i++) port!.postMessage({ hello: 'world' });
      await tick();
      expect(errors).toEqual([]);
    });
  });

  describe('mutation.submit', () => {
    beforeEach(() => handshake());
    const mutation = (name: string) => ({
      client_mutation_id: MUTATION_ID,
      name,
      version: 1,
      args: { item_id: ITEM },
      issued_at: '2026-12-02T21:00:00Z',
    });

    it('submits a low-risk mutation the app has the scope for', async () => {
      expect(await request('mutation.submit', { mutation: mutation('setStatus') })).toMatchObject({
        ok: true,
        result: { status: 'applied', seq: 7 },
      });
      expect(calls.map((c) => c.name)).toEqual(['ready', 'submit']);
    });

    it('asks the user before a high-risk mutation, and reports a refusal', async () => {
      confirmAnswer = false;
      expect(await request('mutation.submit', { mutation: mutation('deleteItem') })).toMatchObject({
        error: { reason_key: 'bridge.user_cancelled' },
      });
      expect(calls.map((c) => c.name)).toEqual(['ready', 'confirm']);
    });

    it.each([
      ['human-only mutations', 'inviteMember', 'permission.denied'],
      ['unknown mutations', 'dropDatabase', 'bridge.params_invalid'],
    ])('refuses %s', async (_name, name, reason) => {
      expect(await request('mutation.submit', { mutation: mutation(name) })).toMatchObject({
        error: { reason_key: reason },
      });
      expect(calls.map((c) => c.name)).toEqual(['ready']);
    });

    it('does not queue mutations while offline', async () => {
      online = false;
      expect(await request('mutation.submit', { mutation: mutation('setStatus') })).toMatchObject({
        error: { reason_key: 'bridge.offline' },
      });
    });
  });

  describe('dialogs', () => {
    async function dialog(slot: BridgeContext['slot']) {
      host.destroy();
      port?.close();
      received = [];
      frame = new FakeFrameWindow();
      create({ context: { ...context, slot } });
      await handshake();
    }

    it('answers resize with the fixed height', async () => {
      await dialog('item_action');
      expect(await request('resize', { height: 900 })).toMatchObject({ result: { height: 480 } });
      expect(calls.filter((c) => c.name === 'resize')).toEqual([]);
    });

    it('closes with the result and sends no response', async () => {
      await dialog('item_action');
      await request('dialog.close', { result: { done: true } });
      expect(calls.filter((c) => c.name === 'close').map((c) => c.args[0])).toEqual([
        { done: true },
      ]);
      expect(received).toEqual([]);
    });

    it('closes a picker without a pick, as on Escape', async () => {
      await dialog('attachment_source');
      await request('dialog.close', {});
      expect(calls.filter((c) => c.name === 'close').map((c) => c.args[0])).toEqual([undefined]);
      expect(received).toEqual([]);
    });

    it('validates attachment picks', async () => {
      await dialog('attachment_source');
      expect(
        await request('dialog.close', {
          result: { url: 'javascript:alert(1)', name: 'x', mime_type: 'text/plain' },
        }),
      ).toMatchObject({ error: { reason_key: 'bridge.params_invalid' } });
      await request('dialog.close', {
        result: {
          url: 'https://files.example/a.pdf',
          name: 'a.pdf',
          mime_type: 'application/pdf',
          extra: 1,
        },
      });
      expect(calls.filter((c) => c.name === 'close').map((c) => c.args[0])).toEqual([
        { url: 'https://files.example/a.pdf', name: 'a.pdf', mime_type: 'application/pdf' },
      ]);
    });
  });

  describe('events', () => {
    beforeEach(() => handshake());

    it('sends context, theme, locale and visibility changes', async () => {
      host.setLocale('de');
      host.setVisible(false);
      await tick();
      expect(received.map((m) => [m.event, m.data])).toEqual([
        ['locale.changed', { locale: 'de' }],
        ['visibility.changed', { visible: false }],
      ]);
    });

    it('reports a now-confidential item as removed without confidential:read', async () => {
      host.itemUpdated({ id: ITEM, confidential: false, title: 'A' });
      host.itemUpdated({ id: ITEM, confidential: true, title: 'B' });
      await tick();
      expect(received.map((m) => [m.event, m.data])).toEqual([
        ['item.updated', { id: ITEM, confidential: false, title: 'A' }],
        ['item.removed', { item_id: ITEM }],
      ]);
    });
  });
});

describe('frame helpers', () => {
  it('sandboxes without same-origin unless the manifest allows it', () => {
    expect(sandboxFor(false)).toBe(
      'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox',
    );
    expect(sandboxFor(true)).toBe(
      'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-same-origin',
    );
  });

  it('adds locale and theme hints and requires https', () => {
    expect(frameUrl('panel?x=1', 'https://notes.example/app/', 'cs', 'dark')).toBe(
      'https://notes.example/app/panel?x=1&mb_locale=cs&mb_theme=dark',
    );
    expect(() => frameUrl('http://notes.example/', 'https://x.example', 'en', 'light')).toThrow();
  });

  it('BridgeFailure carries its reason', () => {
    expect(new BridgeFailure('bridge.offline').reason_key).toBe('bridge.offline');
  });
});
