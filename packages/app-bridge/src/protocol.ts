/**
 * Message types and validation of the app bridge protocol (`specs/app-bridge.md`, schemas
 * `AppBridge*` in `specs/openapi/v1.yaml`). Both sides treat every incoming message as hostile
 * and validate it here before acting on it.
 */

export const BRIDGE_TAG = 'app-bridge';
export const PROTOCOL_VERSION = 1;
/** Versions this library speaks, highest last. */
export const SUPPORTED_VERSIONS: readonly number[] = [1];
/** Messages larger than this (as JSON) are dropped. */
export const MAX_MESSAGE_BYTES = 256 * 1024;
/** Requests an app may have without a response. */
export const MAX_PENDING_REQUESTS = 20;
export const MAX_ID_LENGTH = 64;

export type SlotKind = 'item_side_panel' | 'item_action' | 'settings_page' | 'attachment_source';
export type ThemeName = 'light' | 'dark' | 'high-contrast-light' | 'high-contrast-dark';
export type Tone = 'info' | 'success' | 'warning' | 'danger';

export interface BridgeContext {
  slot: SlotKind;
  action_id?: string;
  workspace_url: string;
  project_id?: string | null;
  item_id?: string | null;
  actor_id: string;
}

export interface BridgeTheme {
  name: ThemeName;
  /** CSS custom properties (`--mb-…`) to set on the app's root element. */
  tokens: Record<string, string>;
}

export interface BridgeError {
  reason_key: string;
  detail?: string;
  scope?: string;
}

export const METHODS = [
  'context.get',
  'item.get',
  'items.list',
  'project.get',
  'comments.list',
  'mutation.submit',
  'navigate',
  'notify',
  'resize',
  'dialog.close',
] as const;
export type BridgeMethod = (typeof METHODS)[number];

/** The scope each read method needs. `mutation.submit` needs the mutation's own scopes. */
export const METHOD_SCOPES: Partial<Record<BridgeMethod, string>> = {
  'item.get': 'items:read',
  'items.list': 'items:read',
  'project.get': 'projects:read',
  'comments.list': 'comments:read',
};

export type BridgeEventName =
  | 'context.changed'
  | 'theme.changed'
  | 'locale.changed'
  | 'item.updated'
  | 'item.removed'
  | 'visibility.changed';

interface Header {
  mb: typeof BRIDGE_TAG;
  v: number;
}

export interface HelloMessage extends Header {
  type: 'hello';
  versions: number[];
}

export interface ConnectMessage extends Header {
  type: 'connect';
  version: number | null;
  app?: { id: string; manifest_id: string };
  locale?: string;
  theme?: BridgeTheme;
  scopes?: string[];
  context?: BridgeContext;
}

export interface ReadyMessage extends Header {
  type: 'ready';
}

export interface RequestMessage extends Header {
  type: 'request';
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

export interface ResponseMessage extends Header {
  type: 'response';
  reply_to: string;
  ok: boolean;
  result?: unknown;
  error?: BridgeError;
}

export interface EventMessage extends Header {
  type: 'event';
  event: string;
  data: Record<string, unknown>;
}

export type BridgeMessage =
  | HelloMessage
  | ConnectMessage
  | ReadyMessage
  | RequestMessage
  | ResponseMessage
  | EventMessage;

type Body<M> = M extends unknown ? Omit<M, 'mb' | 'v'> : never;

/** Adds the common fields to a message body. */
export function envelope<M extends BridgeMessage>(body: Body<M>): M {
  return { mb: BRIDGE_TAG, v: PROTOCOL_VERSION, ...body } as M;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

/** The size of a message as JSON, or Infinity when it can't be serialised. */
export function messageSize(data: unknown): number {
  try {
    const json = JSON.stringify(data);
    return json === undefined ? Infinity : new TextEncoder().encode(json).length;
  } catch {
    return Infinity;
  }
}

/**
 * Returns `data` as a bridge message if it is one this side may act on, or undefined.
 * Unrelated `postMessage` traffic, oversized messages and malformed ones all give undefined.
 * Unknown types also give undefined; callers ignore them.
 */
export function parseMessage(data: unknown): BridgeMessage | undefined {
  if (!isObject(data) || data.mb !== BRIDGE_TAG || data.v !== PROTOCOL_VERSION) return undefined;
  if (messageSize(data) > MAX_MESSAGE_BYTES) return undefined;
  switch (data.type) {
    case 'hello':
      return Array.isArray(data.versions) &&
        data.versions.length > 0 &&
        data.versions.length <= 10 &&
        data.versions.every((v) => Number.isInteger(v) && (v as number) >= 1)
        ? (data as unknown as HelloMessage)
        : undefined;
    case 'connect':
      return data.version === null ||
        (Number.isInteger(data.version) && (data.version as number) >= 1)
        ? (data as unknown as ConnectMessage)
        : undefined;
    case 'ready':
      return data as unknown as ReadyMessage;
    case 'request':
      return isId(data.id) &&
        typeof data.method === 'string' &&
        (data.params === undefined || isObject(data.params))
        ? (data as unknown as RequestMessage)
        : undefined;
    case 'response':
      return isId(data.reply_to) &&
        typeof data.ok === 'boolean' &&
        (data.ok || (isObject(data.error) && typeof data.error.reason_key === 'string'))
        ? (data as unknown as ResponseMessage)
        : undefined;
    case 'event':
      return typeof data.event === 'string' && isObject(data.data)
        ? (data as unknown as EventMessage)
        : undefined;
    default:
      return undefined;
  }
}

/** True when `data` claims to be a bridge message, valid or not. */
export const isBridgeTraffic = (data: unknown): boolean => isObject(data) && data.mb === BRIDGE_TAG;

/** The highest version both sides list, or null. */
export function agreeVersion(theirs: readonly number[]): number | null {
  const shared = SUPPORTED_VERSIONS.filter((v) => theirs.includes(v));
  return shared.length > 0 ? Math.max(...shared) : null;
}

/** Keeps only theme tokens with a valid name and value. */
export function sanitizeTokens(tokens: Record<string, unknown>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(tokens)) {
    if (/^--mb-[a-z0-9-]+$/.test(name) && typeof value === 'string' && value.length <= 500) {
      clean[name] = value;
    }
  }
  return clean;
}

/** Validates an `AppBridgeAttachmentPick`. Returns it without unknown fields, or undefined. */
export function parseAttachmentPick(
  value: unknown,
): { url: string; name: string; mime_type: string; preview_url?: string } | undefined {
  if (!isObject(value)) return undefined;
  const https = (v: unknown) => {
    if (typeof v !== 'string' || v.length > 2048) return false;
    try {
      return new URL(v).protocol === 'https:';
    } catch {
      return false;
    }
  };
  const { url, name, mime_type, preview_url } = value;
  if (!https(url) || typeof name !== 'string' || name.length < 1 || name.length > 255)
    return undefined;
  if (typeof mime_type !== 'string' || mime_type.length > 255) return undefined;
  if (preview_url !== undefined && !https(preview_url)) return undefined;
  return {
    url: url as string,
    name,
    mime_type,
    ...(preview_url !== undefined ? { preview_url: preview_url as string } : {}),
  };
}
