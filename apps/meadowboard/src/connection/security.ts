import type { OAuthClientSummary } from './oauth.ts';
import { API_BASE } from './server.ts';

/** One of the person's sessions on this workspace (the `Session` schema). */
export interface Session {
  id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  credential_kind: 'email_code' | 'passkey' | 'oidc';
  user_agent?: string | null;
  current: boolean;
}

/** A client the person allowed to act for them (the `OAuthGrant` schema). */
export interface Connection {
  id: string;
  client: OAuthClientSummary;
  actor_id: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
}

const READ: RequestInit = { credentials: 'same-origin', headers: { accept: 'application/json' } };

async function list<T>(
  path: string,
  field: string,
  fetchFn: typeof fetch,
): Promise<T[] | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}${path}`, READ);
    if (!response.ok) return undefined;
    return ((await response.json()) as Record<string, T[]>)[field];
  } catch {
    return undefined;
  }
}

/** The person's sessions, current first, then most recently active. `undefined` on failure. */
export async function listSessions(fetchFn: typeof fetch = fetch): Promise<Session[] | undefined> {
  const sessions = await list<Session>('/me/sessions', 'sessions', fetchFn);
  return sessions?.toSorted(
    (a, b) => Number(b.current) - Number(a.current) || b.last_seen_at.localeCompare(a.last_seen_at),
  );
}

/** The clients the person connected, newest first. `undefined` on failure. */
export async function listConnections(
  fetchFn: typeof fetch = fetch,
): Promise<Connection[] | undefined> {
  const connections = await list<Connection>('/me/connections', 'connections', fetchFn);
  return connections?.toSorted((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Ends a session or revokes a connection. One that is already gone counts as done, because
 * either way it no longer has access.
 */
async function remove(path: string, fetchFn: typeof fetch): Promise<boolean> {
  try {
    const response = await fetchFn(`${API_BASE}${path}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

export const endSession = (id: string, fetchFn: typeof fetch = fetch) =>
  remove(`/me/sessions/${encodeURIComponent(id)}`, fetchFn);

export const revokeConnection = (id: string, fetchFn: typeof fetch = fetch) =>
  remove(`/me/connections/${encodeURIComponent(id)}`, fetchFn);
