import { call } from './http.ts';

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

export type { Answer } from './http.ts';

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
