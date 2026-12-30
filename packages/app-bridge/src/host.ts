import {
  agreeVersion,
  envelope,
  isBridgeTraffic,
  isUuid,
  MAX_PENDING_REQUESTS,
  METHOD_SCOPES,
  METHODS,
  parseAttachmentPick,
  parseMessage,
  type BridgeContext,
  type BridgeError,
  type BridgeEventName,
  type BridgeMethod,
  type BridgeTheme,
  type ConnectMessage,
  type RequestMessage,
  type ResponseMessage,
  type ThemeName,
  type Tone,
} from './protocol.ts';

/** The host side of `specs/app-bridge.md`: one instance per app iframe. */

export const READY_TIMEOUT_MS = 10_000;
export const NOTIFY_INTERVAL_MS = 2_000;
export const MIN_FRAME_HEIGHT = 48;
export const MAX_FRAME_HEIGHT = 2_000;
/** Malformed messages after which the port is closed. */
export const MAX_MALFORMED = 10;
const MAX_CLOSE_RESULT_BYTES = 64 * 1024;

const DIALOG_SLOTS = new Set(['item_action', 'attachment_source']);

/** Thrown by handlers to answer a request with an error. */
export class BridgeFailure extends Error {
  constructor(
    readonly reason_key: string,
    readonly scope?: string,
  ) {
    super(reason_key);
    this.name = 'BridgeFailure';
  }
}

/** What the host must know about a mutation to let an app submit it (from its spec). */
export interface MutationPolicy {
  /** `x-meadowboard-mutation.scopes` */
  scopes: readonly string[];
  /** `x-meadowboard-mutation.actors`; `['human']` means apps may not submit it. */
  actors: readonly string[];
  risk: 'low' | 'medium' | 'high';
}

export type ReadMethod = 'item.get' | 'items.list' | 'project.get' | 'comments.list';

export interface BridgeHostOptions {
  /** The host page's window, where `hello` arrives. */
  window: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** The app's iframe. Only messages from its `contentWindow` are accepted. */
  frame: { readonly contentWindow: Pick<Window, 'postMessage'> | null };
  /** The slot URL's origin when the slot has `allow_same_origin`; otherwise null (opaque origin). */
  sameOrigin: string | null;
  app: { id: string; manifest_id: string };
  /** The app's granted scopes. */
  scopes: readonly string[];
  context: BridgeContext;
  theme: BridgeTheme;
  locale: string;

  /** Reads through the public API with the user's session. Throw a BridgeFailure or an error with `reason_key`. */
  read: (method: ReadMethod, params: Record<string, unknown>) => Promise<unknown>;
  /** Looks up a mutation's policy; undefined for unknown mutations. */
  mutationPolicy: (name: string) => MutationPolicy | undefined;
  /** Asks the user to confirm a high-risk mutation in a host dialog naming the app. */
  confirm: (mutation: Record<string, unknown>) => Promise<boolean>;
  /** Submits the mutation with `via_app` set to the app's actor id. */
  submit: (mutation: Record<string, unknown>) => Promise<unknown>;
  /** Moves the host to an item or project if the user may see it. */
  navigate: (target: { item_id: string } | { project_id: string }) => Promise<void> | void;
  /** Shows the message in the host's live region (assertive for `danger`). */
  notify: (message: string, tone: Tone) => void;
  /** Applies a clamped height to an inline frame. */
  resize: (height: number) => void;
  /** The frame's current height, answered to `resize` in dialogs. */
  currentHeight: () => number;
  /** Removes a dialog frame, with the app's result (already validated for attachment pickers). */
  close: (result: unknown) => void;
  /** Whether the host can reach the server. */
  isOnline?: () => boolean;
  /** Called once the app sent `ready`. */
  onReady?: () => void;
  /** Called when the frame must show the error state. */
  onError?: (reason: 'version' | 'timeout' | 'malformed') => void;

  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export class BridgeHost {
  private port: MessagePort | undefined;
  private greeted = false;
  private isReady = false;
  private pending = 0;
  private malformed = 0;
  private lastNotify = -Infinity;
  private readyTimer: unknown;
  private context: BridgeContext;
  private readonly onWindowMessage = (event: MessageEvent) => this.hello(event);

  constructor(private readonly options: BridgeHostOptions) {
    this.context = options.context;
  }

  get ready(): boolean {
    return this.isReady;
  }

  /** Starts listening for `hello` and the ready timeout. Call before the iframe loads. */
  start(): void {
    this.options.window.addEventListener('message', this.onWindowMessage);
    this.readyTimer = this.setTimer(() => {
      if (!this.isReady) this.fail('timeout');
    }, READY_TIMEOUT_MS);
  }

  /** Stops listening and closes the port. */
  destroy(): void {
    this.options.window.removeEventListener('message', this.onWindowMessage);
    this.clearTimer(this.readyTimer);
    this.port?.close();
    this.port = undefined;
  }

  setContext(context: BridgeContext): void {
    this.context = context;
    this.emit('context.changed', { ...context });
  }

  setTheme(theme: BridgeTheme): void {
    this.emit('theme.changed', { name: theme.name, tokens: { ...theme.tokens } });
  }

  setLocale(locale: string): void {
    this.emit('locale.changed', { locale });
  }

  setVisible(visible: boolean): void {
    this.emit('visibility.changed', { visible });
  }

  /**
   * Tells the app the item in context changed. Sent only with `items:read`; an item that is now
   * confidential and the app lacks `confidential:read` is reported as removed instead.
   */
  itemUpdated(item: Record<string, unknown>): void {
    if (!this.has('items:read')) return;
    if (item.confidential === true && !this.has('confidential:read')) {
      this.itemRemoved(String(item.id));
      return;
    }
    this.emit('item.updated', item);
  }

  itemRemoved(itemId: string): void {
    this.emit('item.removed', { item_id: itemId });
  }

  private emit(event: BridgeEventName, data: Record<string, unknown>): void {
    if (!this.port || !this.isReady) return;
    this.port.postMessage(envelope({ type: 'event', event, data }));
  }

  private hello(event: MessageEvent): void {
    const source = this.options.frame.contentWindow;
    if (!source || event.source !== source) return;
    if (this.options.sameOrigin !== null && event.origin !== this.options.sameOrigin) return;
    const message = parseMessage(event.data);
    if (message?.type !== 'hello' || this.greeted) return;
    this.greeted = true;
    const target = this.options.sameOrigin ?? '*';
    const version = agreeVersion(message.versions);
    if (version === null) {
      source.postMessage(envelope<ConnectMessage>({ type: 'connect', version: null }), target);
      this.fail('version');
      return;
    }
    const channel = new MessageChannel();
    this.port = channel.port1;
    this.port.onmessage = (e: MessageEvent) => void this.receive(e.data);
    const { app, scopes, theme, locale } = this.options;
    const connect = envelope<ConnectMessage>({
      type: 'connect',
      version,
      app: { ...app },
      locale,
      theme: { name: theme.name, tokens: { ...theme.tokens } },
      scopes: [...scopes],
      context: { ...this.context },
    });
    source.postMessage(connect, target, [channel.port2]);
  }

  private async receive(data: unknown): Promise<void> {
    const message = parseMessage(data);
    if (!message) {
      if (isBridgeTraffic(data)) this.strike();
      return;
    }
    if (message.type === 'ready') {
      if (!this.isReady) {
        this.isReady = true;
        this.clearTimer(this.readyTimer);
        this.options.onReady?.();
      }
      return;
    }
    if (message.type !== 'request') return;
    if (this.pending >= MAX_PENDING_REQUESTS) {
      this.reply(message, { reason_key: 'bridge.rate_limited' });
      return;
    }
    this.pending += 1;
    try {
      const outcome = await this.dispatch(message);
      if (outcome !== NO_RESPONSE) this.reply(message, undefined, outcome);
    } catch (error) {
      this.reply(message, toBridgeError(error, this.online()));
    } finally {
      this.pending -= 1;
    }
  }

  private async dispatch(request: RequestMessage): Promise<unknown> {
    if (!(METHODS as readonly string[]).includes(request.method)) {
      throw new BridgeFailure('bridge.unknown_method');
    }
    const method = request.method as BridgeMethod;
    const params = request.params ?? {};
    const scope = METHOD_SCOPES[method];
    if (scope) this.requireScope(scope);

    switch (method) {
      case 'context.get':
        return { ...this.context };
      case 'item.get': {
        const itemId = params.item_id ?? this.context.item_id;
        if (itemId === undefined || itemId === null)
          throw new BridgeFailure('bridge.not_available');
        if (!isUuid(itemId)) throw this.invalid();
        const detail = await this.read('item.get', { item_id: itemId });
        if (this.hidesConfidential(isObject(detail) ? detail.item : undefined)) {
          throw new BridgeFailure('item.not_found');
        }
        return detail;
      }
      case 'items.list': {
        const list = await this.read('items.list', params);
        if (isObject(list) && Array.isArray(list.items)) {
          return { ...list, items: list.items.filter((item) => !this.hidesConfidential(item)) };
        }
        return list;
      }
      case 'project.get':
        if (!isUuid(params.project_id)) throw this.invalid();
        return this.read('project.get', { project_id: params.project_id });
      case 'comments.list': {
        if (!isUuid(params.item_id)) throw this.invalid();
        // Comments of a confidential item are as hidden as the item.
        const detail = await this.read('item.get', { item_id: params.item_id });
        if (this.hidesConfidential(isObject(detail) ? detail.item : undefined)) {
          throw new BridgeFailure('item.not_found');
        }
        const { item_id, cursor, limit } = params;
        return this.read('comments.list', {
          item_id,
          ...(cursor !== undefined ? { cursor } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });
      }
      case 'mutation.submit':
        return this.submit(params.mutation);
      case 'navigate': {
        const hasItem = params.item_id !== undefined;
        const hasProject = params.project_id !== undefined;
        if (hasItem === hasProject) throw this.invalid();
        const target = hasItem ? params.item_id : params.project_id;
        if (!isUuid(target)) throw this.invalid();
        await this.options.navigate(hasItem ? { item_id: target } : { project_id: target });
        return {};
      }
      case 'notify': {
        const { message, tone } = params;
        if (typeof message !== 'string' || message.length < 1 || message.length > 300) {
          throw this.invalid();
        }
        if (!['info', 'success', 'warning', 'danger'].includes(tone as string))
          throw this.invalid();
        const now = this.now();
        if (now - this.lastNotify >= NOTIFY_INTERVAL_MS) {
          this.lastNotify = now;
          this.options.notify(message, tone as Tone);
        }
        return {};
      }
      case 'resize': {
        const { height } = params;
        if (typeof height !== 'number' || !Number.isFinite(height) || height < 0) {
          throw this.invalid();
        }
        if (DIALOG_SLOTS.has(this.context.slot)) return { height: this.options.currentHeight() };
        const applied = Math.min(MAX_FRAME_HEIGHT, Math.max(MIN_FRAME_HEIGHT, Math.round(height)));
        this.options.resize(applied);
        return { height: applied };
      }
      case 'dialog.close': {
        if (!DIALOG_SLOTS.has(this.context.slot)) throw new BridgeFailure('bridge.not_available');
        let result: unknown = params.result;
        if (this.context.slot === 'attachment_source') {
          // Without a result, such as on Escape, the person picked nothing.
          if (result === undefined) {
            this.options.close(undefined);
            this.destroy();
            return NO_RESPONSE;
          }
          result = parseAttachmentPick(result);
          if (!result) throw this.invalid();
        } else if (
          new TextEncoder().encode(JSON.stringify(result ?? null)).length > MAX_CLOSE_RESULT_BYTES
        ) {
          throw this.invalid();
        }
        this.options.close(result);
        this.destroy();
        return NO_RESPONSE;
      }
    }
  }

  private async submit(mutation: unknown): Promise<unknown> {
    if (
      !isObject(mutation) ||
      !isUuid(mutation.client_mutation_id) ||
      typeof mutation.name !== 'string' ||
      !isObject(mutation.args)
    ) {
      throw this.invalid();
    }
    const policy = this.options.mutationPolicy(mutation.name);
    if (!policy) throw this.invalid();
    if (!policy.actors.includes('app')) throw new BridgeFailure('permission.denied');
    for (const scope of policy.scopes) this.requireScope(scope);
    if (!this.online()) throw new BridgeFailure('bridge.offline');
    if (policy.risk === 'high' && !(await this.options.confirm(mutation))) {
      throw new BridgeFailure('bridge.user_cancelled');
    }
    return this.options.submit(mutation);
  }

  private read(method: ReadMethod, params: Record<string, unknown>): Promise<unknown> {
    if (!this.online()) throw new BridgeFailure('bridge.offline');
    return this.options.read(method, params);
  }

  /** A confidential item the app may not see; it must look like a missing one. */
  private hidesConfidential(item: unknown): boolean {
    return isObject(item) && item.confidential === true && !this.has('confidential:read');
  }

  private has(scope: string): boolean {
    return this.options.scopes.includes(scope);
  }

  private requireScope(scope: string): void {
    if (!this.has(scope)) throw new BridgeFailure('bridge.scope_missing', scope);
  }

  private invalid(): BridgeFailure {
    this.strike();
    return new BridgeFailure('bridge.params_invalid');
  }

  private strike(): void {
    this.malformed += 1;
    if (this.malformed >= MAX_MALFORMED) this.fail('malformed');
  }

  private fail(reason: 'version' | 'timeout' | 'malformed'): void {
    this.destroy();
    this.options.onError?.(reason);
  }

  private reply(request: RequestMessage, error?: BridgeError, result?: unknown): void {
    const response = envelope<ResponseMessage>(
      error
        ? { type: 'response', reply_to: request.id, ok: false, error }
        : { type: 'response', reply_to: request.id, ok: true, result },
    );
    this.port?.postMessage(response);
  }

  private online(): boolean {
    return this.options.isOnline?.() ?? true;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private setTimer(run: () => void, ms: number): unknown {
    return (this.options.setTimer ?? setTimeout)(run, ms);
  }

  private clearTimer(timer: unknown): void {
    if (timer !== undefined)
      (this.options.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(timer);
  }
}

const NO_RESPONSE = Symbol('no response');

function toBridgeError(error: unknown, online: boolean): BridgeError {
  if (error instanceof BridgeFailure) {
    return { reason_key: error.reason_key, ...(error.scope ? { scope: error.scope } : {}) };
  }
  if (isObject(error) && typeof error.reason_key === 'string') {
    return { reason_key: error.reason_key };
  }
  // Never pass internal error text to the app.
  return { reason_key: online ? 'bridge.not_available' : 'bridge.offline' };
}

/**
 * The iframe `sandbox` value for a slot. Pages the app opens in a new window are ordinary pages:
 * under the sandbox, a sign-in or another site there would not work.
 */
export function sandboxFor(allowSameOrigin: boolean): string {
  return [
    'allow-scripts',
    'allow-forms',
    'allow-popups',
    'allow-popups-to-escape-sandbox',
    ...(allowSameOrigin ? ['allow-same-origin'] : []),
  ].join(' ');
}

/** The URL to load in the iframe: the slot URL with the locale and theme hints added. */
export function frameUrl(
  slotUrl: string,
  baseUrl: string,
  locale: string,
  theme: ThemeName,
): string {
  const url = new URL(slotUrl, baseUrl);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new TypeError('App slot URLs must use https');
  }
  url.searchParams.set('mb_locale', locale);
  url.searchParams.set('mb_theme', theme);
  return url.toString();
}
