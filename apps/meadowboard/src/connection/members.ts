import { uuidv7 } from '@meadowboard/sync-core';
import { API_BASE } from './server.ts';

/**
 * Workspace members and invitations (specs/members.md). They live on the server only: the
 * control plane holds roles and the invitations hold email addresses, so none of it syncs.
 */

export const ROLES = ['owner', 'admin', 'member', 'guest'] as const;
export type Role = (typeof ROLES)[number];

/** A human member (the `Member` schema). `email` is there for owners and admins only. */
export interface Member {
  actor: { id: string; kind: string; display_name: string };
  role: Role;
  joined_at: string;
  email?: string;
}

/** A pending invitation (the `Invitation` schema). */
export interface Invitation {
  id: string;
  email: string;
  role: Role;
  invited_by_actor_id: string;
  created_at: string;
  expires_at: string;
}

/** Reads every page of a list. `undefined` when any page fails, `forbidden` on a 403. */
async function readAll<T>(
  path: string,
  field: string,
  fetchFn: typeof fetch,
): Promise<T[] | 'forbidden' | undefined> {
  const out: T[] = [];
  let cursor: string | null = null;
  try {
    // A safety bound for a runaway cursor; a page holds up to 100.
    for (let page = 0; page < 100; page++) {
      const query = new URLSearchParams({ limit: '100' });
      if (cursor) query.set('cursor', cursor);
      const response = await fetchFn(`${API_BASE}${path}?${query}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      if (response.status === 403) return 'forbidden';
      if (!response.ok) return undefined;
      const body = (await response.json()) as Record<string, unknown>;
      out.push(...(body[field] as T[]));
      cursor = body.next_cursor as string | null;
      if (!cursor) return out;
    }
    return out;
  } catch {
    return undefined;
  }
}

export const listMembers = (fetchFn: typeof fetch = fetch) =>
  readAll<Member>('/members', 'members', fetchFn);

/** Pending invitations; `forbidden` for anyone but owners and admins. */
export const listInvitations = (fetchFn: typeof fetch = fetch) =>
  readAll<Invitation>('/invitations', 'invitations', fetchFn);

export type SubmitResult = { kind: 'applied' } | { kind: 'rejected'; reasonKey: string };

/**
 * Submits a membership mutation and waits for the server's answer. These need the server to
 * decide at once (who may invite, the last owner), so they are not queued for later.
 */
export async function submitMembership(
  name: 'inviteMember' | 'revokeInvitation' | 'changeMemberRole' | 'removeMember',
  args: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> {
  try {
    const response = await fetchFn(`${API_BASE}/mutations`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_mutation_id: uuidv7(),
        name,
        version: 1,
        args,
        issued_at: new Date().toISOString(),
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      status?: string;
      reason_key?: string;
    };
    if (response.ok && body.status === 'applied') return { kind: 'applied' };
    return { kind: 'rejected', reasonKey: body.reason_key ?? 'problem.unreachable' };
  } catch {
    return { kind: 'rejected', reasonKey: 'problem.unreachable' };
  }
}

/** A new invitation's id, generated here as the mutation asks. */
export const newInvitationId = (): string => uuidv7();
