import {
  envelope,
  parseMessage,
  sanitizeTokens,
  SUPPORTED_VERSIONS,
  type BridgeContext,
  type BridgeError,
  type BridgeEventName,
  type BridgeTheme,
  type ConnectMessage,
  type HelloMessage,
  type ReadyMessage,
  type RequestMessage,
} from './protocol.ts';

/** The app side of `specs/app-bridge.md`, used inside an app's iframe. */

export const CONNECT_TIMEOUT_MS = 10_000;

/** A request the host answered with an error. */
export class BridgeRequestError extends Error {
  readonly reason_key: string;
  readonly scope: string | undefined;
  constructor(error: BridgeError) {
    super(error.detail ?? error.reason_key);
    this.name = 'BridgeRequestError';
    this.reason_key = error.reason_key;
    this.scope = error.scope;
  }
}

export interface ConnectOptions {
  /**
   * Origins of the Meadowboard workspaces the app is installed in, such as
   * `https://acme.meadowboard.com`. A `connect` from any other origin is ignored.
   */
  allowedOrigins: readonly string[];
  /** The iframe's window. Defaults to `globalThis.window`. */
  window?: Pick<Window, 'addEventListener' | 'removeEventListener' | 'parent'>;
  timeoutMs?: number;
}

type EventHandler = (data: Record<string, unknown>) => void;

/** An open connection to the host. Send `ready()` once the app can handle messages. */
export class BridgeConnection {
  readonly version: number;
  readonly app: { id: string; manifest_id: string };
  readonly scopes: readonly string[];
  locale: string;
  theme: BridgeTheme;
  context: BridgeContext;

  private nextId = 0;
  private readonly pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly handlers = new Map<string, Set<EventHandler>>();

  constructor(
    private readonly port: MessagePort,
    connect: ConnectMessage,
  ) {
    this.version = connect.version ?? 1;
    this.app = connect.app ?? { id: '', manifest_id: '' };
    this.scopes = connect.scopes ?? [];
    this.locale = connect.locale ?? 'en';
    this.theme = {
      name: connect.theme?.name ?? 'light',
      tokens: sanitizeTokens(connect.theme?.tokens ?? {}),
    };
    this.context = connect.context as BridgeContext;
    port.onmessage = (event: MessageEvent) => this.receive(event.data);
  }

  /** Tells the host the app can handle messages; the host shows the frame then. */
  ready(): void {
    this.port.postMessage(envelope<ReadyMessage>({ type: 'ready' }));
  }

  /** Sends a request and resolves with its result, or rejects with a BridgeRequestError. */
  request<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    const id = `r${++this.nextId}`;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.port.postMessage(
        envelope<RequestMessage>({ type: 'request', id, method, ...(params ? { params } : {}) }),
      );
    });
  }

  /** Listens to a host event. Returns a function that stops listening. */
  on(event: BridgeEventName, handler: EventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(handler);
    return () => set.delete(handler);
  }

  /** Sets the theme tokens on `root` and keeps them in step with `theme.changed`. */
  applyTheme(root: { style: { setProperty(name: string, value: string): void } }): () => void {
    const apply = () => {
      for (const [name, value] of Object.entries(this.theme.tokens))
        root.style.setProperty(name, value);
    };
    apply();
    return this.on('theme.changed', apply);
  }

  /**
   * In dialogs, forwards an Escape key the app did not handle as `dialog.close`, so Escape
   * closes the dialog even while focus is inside the iframe.
   */
  forwardEscape(target: Pick<Document, 'addEventListener' | 'removeEventListener'>): () => void {
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (this.context.slot !== 'item_action' && this.context.slot !== 'attachment_source') return;
      void this.request('dialog.close').catch(() => undefined);
    };
    // Bubble phase, so the app's own handlers can call preventDefault() first.
    target.addEventListener('keydown', onKeydown as EventListener);
    return () => target.removeEventListener('keydown', onKeydown as EventListener);
  }

  /** Closes the port. Pending requests reject. */
  close(): void {
    this.port.close();
    for (const { reject } of this.pending.values()) {
      reject(new BridgeRequestError({ reason_key: 'bridge.closed' }));
    }
    this.pending.clear();
  }

  private receive(data: unknown): void {
    const message = parseMessage(data);
    if (message?.type === 'response') {
      const waiting = this.pending.get(message.reply_to);
      if (!waiting) return;
      this.pending.delete(message.reply_to);
      if (message.ok) waiting.resolve(message.result);
      else waiting.reject(new BridgeRequestError(message.error!));
      return;
    }
    if (message?.type !== 'event') return;
    const { event, data: payload } = message;
    if (event === 'context.changed') this.context = payload as unknown as BridgeContext;
    if (event === 'locale.changed' && typeof payload.locale === 'string')
      this.locale = payload.locale;
    if (event === 'theme.changed') {
      this.theme = {
        name: (payload.name as BridgeTheme['name']) ?? this.theme.name,
        tokens: sanitizeTokens((payload.tokens as Record<string, unknown>) ?? {}),
      };
    }
    for (const handler of this.handlers.get(event) ?? []) handler(payload);
  }
}

/**
 * Starts the handshake: posts `hello` to the parent window and waits for the host's
 * `connect`. Rejects when the host shares no protocol version or does not answer in time.
 */
export function connect(options: ConnectOptions): Promise<BridgeConnection> {
  const win = options.window ?? globalThis.window;
  const parent = win.parent;
  return new Promise((resolve, reject) => {
    const done = () => {
      win.removeEventListener('message', onMessage as EventListener);
      clearTimeout(timer);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== parent || !options.allowedOrigins.includes(event.origin)) return;
      const message = parseMessage(event.data);
      if (message?.type !== 'connect') return;
      done();
      const port = event.ports[0];
      if (message.version === null || !port) {
        reject(new BridgeRequestError({ reason_key: 'bridge.version_unsupported' }));
        return;
      }
      resolve(new BridgeConnection(port, message));
    };
    const timer = setTimeout(() => {
      done();
      reject(new BridgeRequestError({ reason_key: 'bridge.timeout' }));
    }, options.timeoutMs ?? CONNECT_TIMEOUT_MS);
    win.addEventListener('message', onMessage as EventListener);
    // hello carries no data, so the open target origin leaks nothing.
    parent.postMessage(
      envelope<HelloMessage>({ type: 'hello', versions: [...SUPPORTED_VERSIONS] }),
      '*',
    );
  });
}
