import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect } from './direct.ts';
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
export async function readAll<T>(
  path: string,
  field: string,
  fetchFn: typeof fetch,
  params: Record<string, string> = {},
): Promise<T[] | 'forbidden' | undefined> {
  const out: T[] = [];
  let cursor: string | null = null;
  try {
    // A safety bound for a runaway cursor; a page holds up to 100.
    for (let page = 0; page < 100; page++) {
      const query = new URLSearchParams({ ...params, limit: '100' });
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

export type { SubmitResult } from './direct.ts';

/** Submits a membership mutation and waits for the server's answer (see `submitDirect`). */
export const submitMembership = (
  name: 'inviteMember' | 'revokeInvitation' | 'changeMemberRole' | 'removeMember',
  args: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
) => submitDirect(name, args, fetchFn);

/** A new invitation's id, generated here as the mutation asks. */
export const newInvitationId = (): string => uuidv7();
