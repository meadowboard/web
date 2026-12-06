import type { Scope } from './agents.ts';
import { API_BASE } from './server.ts';

/** Installed apps (specs/apps.md). Listing is open to every member; the rest to admins. */

export interface InstalledApp {
  id: string;
  manifest_id: string;
  /** The app's name in the requested language; the manifest id when the app has none. */
  name?: string;
  version: string;
  granted_scopes: Scope[];
  installed_at: string;
  webhook: { url: string; enabled: boolean } | null;
  manifest_url: string;
  available_update: { version: string; added_scopes: Scope[] } | null;
  manifest_problem: string | null;
  /** The custom fields the installed manifest declares, in manifest order. */
  custom_fields: AppCustomField[];
}

/** A custom field an app declares; its values live on `Item.custom_fields`. */
export interface AppCustomField {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'url' | 'enum';
  label_key: string;
  /** The label in the requested language; the key when the app has none. */
  label?: string;
  options?: { value: string; label_key: string; label?: string }[];
}

/** The parts of a manifest (the `AppManifest` schema) the install form shows. */
export interface ManifestPreview {
  manifest: {
    id: string;
    version: string;
    license: string;
    publisher: { name: string; url: string };
    scopes: Scope[];
    webhook?: { url: string };
  };
  installed_app_id: string | null;
}

export interface AppInstallation {
  app_id: string;
  webhook_secret: { secret: string };
  oauth_client: { client_id: string; client_secret: string };
}

/** An answer, or the problem's reason key (`problem.unreachable` without a server). */
export type Answer<T> = { kind: 'ok'; value: T } | { kind: 'problem'; reasonKey: string };

async function call<T>(
  method: string,
  path: string,
  body: unknown,
  fetchFn: typeof fetch,
  locale?: string,
): Promise<Answer<T>> {
  try {
    const response = await fetchFn(`${API_BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        ...(locale ? { 'accept-language': locale } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return { kind: 'ok', value: undefined as T };
    const json = (await response.json().catch(() => ({}))) as T & { reason_key?: string };
    if (response.ok) return { kind: 'ok', value: json };
    return { kind: 'problem', reasonKey: json.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'problem', reasonKey: 'problem.unreachable' };
  }
}

/** Installed apps, with names and field labels in `locale` where the apps have them. */
export async function listApps(
  fetchFn: typeof fetch = fetch,
  locale?: string,
): Promise<InstalledApp[] | undefined> {
  const answer = await call<{ apps: InstalledApp[] }>('GET', '/apps', undefined, fetchFn, locale);
  return answer.kind === 'ok' ? answer.value.apps : undefined;
}

export const previewManifest = (manifestUrl: string, fetchFn: typeof fetch = fetch) =>
  call<ManifestPreview>('POST', '/apps/manifest-preview', { manifest_url: manifestUrl }, fetchFn);

export const installApp = (
  manifestUrl: string,
  grantedScopes: Scope[],
  fetchFn: typeof fetch = fetch,
) =>
  call<AppInstallation>(
    'POST',
    '/apps',
    { manifest_url: manifestUrl, granted_scopes: grantedScopes },
    fetchFn,
  );

/**
 * Fetches the app's manifest again and applies a new version. With `grantedScopes`, also
 * grants those scopes, which applies an update that needed them.
 */
export const updateApp = (appId: string, grantedScopes?: Scope[], fetchFn: typeof fetch = fetch) =>
  call<InstalledApp>(
    'POST',
    `/apps/${encodeURIComponent(appId)}/update`,
    grantedScopes ? { granted_scopes: grantedScopes } : {},
    fetchFn,
  );

export const uninstallApp = (appId: string, fetchFn: typeof fetch = fetch) =>
  call<undefined>('DELETE', `/apps/${encodeURIComponent(appId)}`, undefined, fetchFn);

export interface WebhookSecret {
  secret: string;
  previous_secret_expires_at?: string | null;
}

/**
 * Creates a new signing secret for the app's webhook. The previous one stays valid for
 * `previousSecretTtlSeconds` (0 revokes it at once), while deliveries carry both signatures.
 */
export const rotateWebhookSecret = (
  appId: string,
  previousSecretTtlSeconds: number,
  fetchFn: typeof fetch = fetch,
) =>
  call<WebhookSecret>(
    'POST',
    `/apps/${encodeURIComponent(appId)}/webhook/secret`,
    { previous_secret_ttl_seconds: previousSecretTtlSeconds },
    fetchFn,
  );

/** Resumes webhook deliveries that were paused after failures. */
export const enableWebhook = (appId: string, fetchFn: typeof fetch = fetch) =>
  call<undefined>('POST', `/apps/${encodeURIComponent(appId)}/webhook/enable`, undefined, fetchFn);

/** What to call an app: its name, or its manifest id when it has none. */
export const appName = (app: Pick<InstalledApp, 'name' | 'manifest_id'>) =>
  app.name?.trim() || app.manifest_id;
