import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { BridgeConnection, BridgeRequestError, connect } from './app.ts';
import { BridgeHost, type BridgeHostOptions } from './host.ts';
import { envelope, type BridgeContext } from './protocol.ts';

const WORKSPACE = 'https://acme.example';
const ITEM = '0193a7a0-0000-7000-8000-000000000001';

type Listener = (event: MessageEvent) => void;

/** A window that delivers postMessage to listeners of another fake window. */
class FakeWindow {
  listeners = new Set<Listener>();
  parent!: FakeWindow;
  /** Where messages posted to this window appear to come from. */
  deliver: (data: unknown, target: string, ports: MessagePort[]) => void = () => undefined;
  addEventListener(_type: string, listener: Listener) {
    this.listeners.add(listener);
  }
  removeEventListener(_type: string, listener: Listener) {
    this.listeners.delete(listener);
  }
  postMessage(data: unknown, target: string, ports: MessagePort[] = []) {
    this.deliver(structuredClone(data), target, ports);
  }
  dispatch(data: unknown, source: unknown, origin: string, ports: MessagePort[] = []) {
    for (const listener of [...this.listeners])
      listener({ data, source, origin, ports } as unknown as MessageEvent);
  }
}

const context: BridgeContext = {
  slot: 'item_action',
  action_id: 'summarise',
  workspace_url: WORKSPACE,
  project_id: null,
  item_id: ITEM,
  actor_id: '0193a7a0-0000-7000-8000-0000000000aa',
};

/** Wires a host page and an app frame together, both fake windows with real MessagePorts. */
function wire(hostOrigin = WORKSPACE) {
  const hostWin = new FakeWindow();
  const appWin = new FakeWindow();
  appWin.parent = hostWin;
  // App → host: appears on the host window from the app's window, with an opaque origin.
  hostWin.deliver = (data, _target, ports) => hostWin.dispatch(data, appWin, 'null', ports);
  // Host → app: appears on the app window from its parent.
  appWin.deliver = (data, _target, ports) => appWin.dispatch(data, hostWin, hostOrigin, ports);
  return { hostWin, appWin };
}

const opened: { close(): void; destroy?: () => void }[] = [];
afterEach(() => {
  for (const o of opened.splice(0)) {
    if (o.destroy) o.destroy();
    else o.close();
  }
});

function startHost(
  hostWin: FakeWindow,
  appWin: FakeWindow,
  overrides: Partial<BridgeHostOptions> = {},
) {
  const closed: unknown[] = [];
  const host = new BridgeHost({
    window: hostWin as unknown as BridgeHostOptions['window'],
    frame: { contentWindow: appWin as unknown as Window },
    sameOrigin: null,
    app: { id: '0193a7a0-0000-7000-8000-0000000000bb', manifest_id: 'com.example.notes' },
    scopes: ['items:read'],
    context,
    theme: { name: 'light', tokens: { '--mb-color-text': '#111', color: 'red' } },
    locale: 'de',
    read: async (_method, params) => ({
      item: { id: params.item_id, title: 'Hello' },
      links: [],
      attachments: [],
    }),
    mutationPolicy: () => undefined,
    confirm: async () => false,
    submit: async () => ({}),
    navigate: () => undefined,
    notify: () => undefined,
    resize: () => undefined,
    currentHeight: () => 400,
    close: (result) => closed.push(result),
    ...overrides,
  });
  host.start();
  opened.push({ close: () => undefined, destroy: () => host.destroy() });
  return { host, closed };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('connect', () => {
  it('completes the handshake with a real host and makes requests', async () => {
    const { hostWin, appWin } = wire();
    const { host } = startHost(hostWin, appWin);
    const bridge = await connect({
      allowedOrigins: [WORKSPACE],
      window: appWin as unknown as Window,
    });
    opened.push(bridge);
    bridge.ready();
    // Ready travels over a real MessageChannel, which a loaded machine can deliver after a short
    // timer fires, so wait for it rather than for a fixed time.
    await vi.waitFor(() => expect(host.ready).toBe(true));
    expect(bridge.locale).toBe('de');
    expect(bridge.theme).toEqual({ name: 'light', tokens: { '--mb-color-text': '#111' } });
    expect(bridge.context).toEqual(context);
    expect(await bridge.request('item.get')).toMatchObject({ item: { id: ITEM, title: 'Hello' } });
    await expect(bridge.request('project.get', { project_id: ITEM })).rejects.toMatchObject({
      reason_key: 'bridge.scope_missing',
      scope: 'projects:read',
    });
  });

  it('ignores connect from an origin it is not installed in', async () => {
    const { hostWin, appWin } = wire('https://evil.example');
    startHost(hostWin, appWin);
    await expect(
      connect({ allowedOrigins: [WORKSPACE], window: appWin as unknown as Window, timeoutMs: 30 }),
    ).rejects.toMatchObject({ reason_key: 'bridge.timeout' });
  });

  it('ignores connect from a window other than its parent', async () => {
    const { appWin } = wire();
    const pending = connect({
      allowedOrigins: [WORKSPACE],
      window: appWin as unknown as Window,
      timeoutMs: 30,
    });
    appWin.dispatch(envelope({ type: 'connect', version: 1 }), {}, WORKSPACE, [
      new MessageChannel().port1,
    ]);
    await expect(pending).rejects.toMatchObject({ reason_key: 'bridge.timeout' });
  });

  it('rejects when the host shares no version', async () => {
    const { appWin, hostWin } = wire();
    const pending = connect({ allowedOrigins: [WORKSPACE], window: appWin as unknown as Window });
    appWin.dispatch(envelope({ type: 'connect', version: null }), hostWin, WORKSPACE);
    await expect(pending).rejects.toBeInstanceOf(BridgeRequestError);
  });

  it('receives events, updates its state and applies theme tokens', async () => {
    const { hostWin, appWin } = wire();
    const { host } = startHost(hostWin, appWin);
    const bridge = await connect({
      allowedOrigins: [WORKSPACE],
      window: appWin as unknown as Window,
    });
    opened.push(bridge);
    const set: [string, string][] = [];
    bridge.applyTheme({ style: { setProperty: (n, v) => set.push([n, v]) } });
    const visibility: unknown[] = [];
    bridge.on('visibility.changed', (data) => visibility.push(data.visible));
    bridge.ready();
    await tick();
    host.setTheme({ name: 'dark', tokens: { '--mb-color-text': '#eee', 'not-a-token': 'x' } });
    host.setLocale('cs');
    host.setVisible(false);
    await tick();
    expect(set).toEqual([
      ['--mb-color-text', '#111'],
      ['--mb-color-text', '#eee'],
    ]);
    expect(bridge.theme.name).toBe('dark');
    expect(bridge.locale).toBe('cs');
    expect(visibility).toEqual([false]);
  });

  it('forwards an unhandled Escape as dialog.close in dialogs', async () => {
    const { hostWin, appWin } = wire();
    const { closed } = startHost(hostWin, appWin);
    const bridge = await connect({
      allowedOrigins: [WORKSPACE],
      window: appWin as unknown as Window,
    });
    opened.push(bridge);
    bridge.ready();
    let keydown: ((e: KeyboardEvent) => void) | undefined;
    bridge.forwardEscape({
      addEventListener: (_t: string, l: unknown) => (keydown = l as (e: KeyboardEvent) => void),
      removeEventListener: () => undefined,
    } as unknown as Document);
    keydown!({ key: 'Escape', defaultPrevented: true } as KeyboardEvent);
    await tick();
    expect(closed).toEqual([]);
    keydown!({ key: 'Escape', defaultPrevented: false } as KeyboardEvent);
    await tick();
    expect(closed).toEqual([undefined]);
  });

  it('rejects pending requests when closed', async () => {
    const { hostWin, appWin } = wire();
    startHost(hostWin, appWin, { navigate: () => new Promise(() => undefined) });
    const bridge = await connect({
      allowedOrigins: [WORKSPACE],
      window: appWin as unknown as Window,
    });
    bridge.ready();
    const pending = bridge.request('navigate', { item_id: ITEM });
    bridge.close();
    await expect(pending).rejects.toMatchObject({ reason_key: 'bridge.closed' });
    expect(bridge).toBeInstanceOf(BridgeConnection);
  });
});
