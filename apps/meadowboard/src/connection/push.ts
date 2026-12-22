import { submitDirect, type SubmitResult } from './direct.ts';
import { API_BASE } from './server.ts';

/** Push notifications to the person's devices (specs/notifications.md, Push delivery). */

export const PUSH_REASONS = [
  'mentioned',
  'assigned',
  'review_requested',
  'proposal_decided',
  'replied',
  'commented',
  'status_changed',
  'due_soon',
  'overdue',
  'project_update_posted',
  'change_set_waiting',
  'change_set_decided',
] as const;
/** Reasons that only owners and admins, who apply change sets, can get. */
export const ADMIN_PUSH_REASONS: readonly PushReason[] = ['change_set_waiting'];
export type PushReason = (typeof PUSH_REASONS)[number];
export type PushPreferences = Record<PushReason, boolean>;

export interface PushDevice {
  id: string;
  channel: 'web_push';
  device_label: string | null;
  created_at: string;
  last_used_at: string | null;
}

/** Which of the listed devices is this browser, remembered when it subscribed. */
const THIS_DEVICE_KEY = 'meadowboard.push.device';

export function thisDeviceId(): string | undefined {
  try {
    return localStorage.getItem(THIS_DEVICE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function rememberDevice(id: string | undefined) {
  try {
    if (id) localStorage.setItem(THIS_DEVICE_KEY, id);
    else localStorage.removeItem(THIS_DEVICE_KEY);
  } catch {
    // Without storage this device just isn't marked in the list.
  }
}

async function getJson<T>(path: string, fetchFn: typeof fetch): Promise<T | number> {
  try {
    const response = await fetchFn(`${API_BASE}${path}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return response.status;
    return (await response.json()) as T;
  } catch {
    return 0;
  }
}

/** The channels a notification can also go out on, besides the inbox. */
export type NotificationChannel = 'push' | 'email';

export interface NotificationPreferences {
  push: PushPreferences;
  /** Left out by a server that doesn't email notifications. */
  email?: PushPreferences;
}

export async function getPreferences(
  fetchFn: typeof fetch = fetch,
): Promise<NotificationPreferences | undefined> {
  const body = await getJson<NotificationPreferences>('/notifications/preferences', fetchFn);
  return typeof body === 'number' ? undefined : { push: body.push, email: body.email };
}

export const setPreference = (
  channel: NotificationChannel,
  reason: PushReason,
  on: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> =>
  submitDirect('setNotificationPreferences', { [channel]: { [reason]: on } }, fetchFn);

export async function listDevices(
  fetchFn: typeof fetch = fetch,
): Promise<PushDevice[] | undefined> {
  const body = await getJson<{ subscriptions: PushDevice[] }>('/push-subscriptions', fetchFn);
  return typeof body === 'number' ? undefined : body.subscriptions;
}

export async function removeDevice(id: string, fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetchFn(`${API_BASE}/push-subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (response.ok || response.status === 404) {
      if (id === thisDeviceId()) rememberDevice(undefined);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Whether this browser can receive Web Push at all. */
export const pushSupported = (): boolean =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

/** The active service worker registration, if there is one within a few seconds. */
async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3000)),
  ]);
}

/** Whether this browser has a push subscription now. */
export async function subscribedHere(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await registration();
  return Boolean(reg && (await reg.pushManager.getSubscription()));
}

export type EnableResult =
  | { kind: 'enabled'; device: PushDevice }
  | { kind: 'denied' }
  | { kind: 'not_configured' }
  | { kind: 'unavailable' }
  | { kind: 'failed' };

/** base64url (no padding) to bytes, as `applicationServerKey` wants. */
function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Asks for permission, subscribes this browser and registers it with the server. */
export async function enablePush(
  label: string,
  fetchFn: typeof fetch = fetch,
): Promise<EnableResult> {
  if (!pushSupported()) return { kind: 'unavailable' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { kind: 'denied' };
  const key = await getJson<{ key: string }>('/push/vapid-public-key', fetchFn);
  if (key === 404) return { kind: 'not_configured' };
  if (typeof key === 'number') return { kind: 'failed' };
  const reg = await registration();
  if (!reg) return { kind: 'unavailable' };
  try {
    const subscription =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(key.key),
      }));
    const response = await fetchFn(`${API_BASE}/push-subscriptions`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        channel: 'web_push',
        web_push: subscription.toJSON(),
        device_label: label.slice(0, 100),
      }),
    });
    if (response.status === 404) return { kind: 'not_configured' };
    if (!response.ok) return { kind: 'failed' };
    const device = (await response.json()) as PushDevice;
    rememberDevice(device.id);
    return { kind: 'enabled', device };
  } catch {
    return { kind: 'failed' };
  }
}

/** Unsubscribes this browser and removes it from the server's list. */
export async function disablePush(fetchFn: typeof fetch = fetch): Promise<boolean> {
  const id = thisDeviceId();
  const reg = pushSupported() ? await registration() : undefined;
  try {
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // The server's list is what matters; a stale browser subscription is dropped on its first push.
  }
  return id ? removeDevice(id, fetchFn) : true;
}
