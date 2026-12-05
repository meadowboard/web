import { API_BASE } from './server.ts';

/** The OIDC providers people can sign in with on the workspace (specs/auth.md, Workspace providers). */

export interface SsoProvider {
  id: string;
  /** `deployment` providers come from the server's configuration and can't be changed here. */
  source: 'deployment' | 'workspace';
  name: string;
  issuer: string;
  client_id: string;
  has_client_secret: boolean;
  created_at: string;
  updated_at: string;
}

export interface SsoProviders {
  providers: SsoProvider[];
  /** The callback address to register at the provider. */
  redirect_uri: string;
}

export interface SsoProviderInput {
  name: string;
  issuer: string;
  client_id: string;
  /** Omit to keep the stored secret while the issuer is unchanged; `null` removes it. */
  client_secret?: string | null;
}

export type Answer<T> = { kind: 'ok'; value: T } | { kind: 'problem'; reasonKey: string };

async function call<T>(
  method: string,
  path: string,
  body: unknown,
  fetchFn: typeof fetch,
): Promise<Answer<T>> {
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetchFn(`${API_BASE}${path}`, {
      method,
      credentials: 'same-origin',
      headers,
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

export const listSsoProviders = (fetchFn: typeof fetch = fetch) =>
  call<SsoProviders>('GET', '/oidc-providers', undefined, fetchFn);

/** Adds a provider. The server reads the issuer's discovery document first and saves nothing if it fails. */
export const addSsoProvider = (input: SsoProviderInput, fetchFn: typeof fetch = fetch) =>
  call<SsoProvider>('POST', '/oidc-providers', input, fetchFn);

export const updateSsoProvider = (
  id: string,
  input: SsoProviderInput,
  fetchFn: typeof fetch = fetch,
) => call<SsoProvider>('PUT', `/oidc-providers/${encodeURIComponent(id)}`, input, fetchFn);

export const removeSsoProvider = (id: string, fetchFn: typeof fetch = fetch) =>
  call<undefined>('DELETE', `/oidc-providers/${encodeURIComponent(id)}`, undefined, fetchFn);
