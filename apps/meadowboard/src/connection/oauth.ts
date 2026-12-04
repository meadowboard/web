import { API_BASE } from './server.ts';

/**
 * The consent step of the OAuth authorization code flow (specs/auth.md, Authorization code with
 * PKCE): a client such as an MCP client or an installed app asks to act for the person, and the
 * person approves or denies it here.
 */

/** A client as the consent page shows it (the `OAuthClientSummary` schema). */
export interface OAuthClientSummary {
  client_id: string;
  name: string;
  client_host: string | null;
  logo_uri: string | null;
  kind: 'app' | 'metadata_document' | 'registered';
  app_id?: string;
}

/** A pending authorization request (the `OAuthRequest` schema). */
export interface OAuthRequest {
  id: string;
  client: OAuthClientSummary;
  redirect_host: string;
  scopes: string[];
  resource: string;
  expires_at: string;
}

/** One of the person's agents the client can act as. */
export interface OwnAgent {
  id: string;
  display_name: string;
}

/** What approving needs besides the scopes: the agent to act as, or none for an app. */
export type ActAs = { agentId: string } | { newAgent: string } | null;

export type LoadResult =
  | { kind: 'ok'; request: OAuthRequest }
  | { kind: 'gone' }
  | { kind: 'failed' };

export type DecideResult =
  | { kind: 'redirect'; url: string }
  | { kind: 'problem'; reasonKey: string }
  | { kind: 'failed' };

async function problemKey(response: Response): Promise<string | undefined> {
  try {
    return ((await response.json()) as { reason_key?: string }).reason_key;
  } catch {
    return undefined;
  }
}

/** Reads a request. One that expired, was decided or never existed is `gone`. Never rejects. */
export async function loadRequest(id: string, fetchFn: typeof fetch = fetch): Promise<LoadResult> {
  try {
    const response = await fetchFn(`${API_BASE}/oauth/requests/${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (response.status === 404) return { kind: 'gone' };
    if (!response.ok) return { kind: 'failed' };
    return { kind: 'ok', request: (await response.json()) as OAuthRequest };
  } catch {
    return { kind: 'failed' };
  }
}

interface AgentPage {
  agents: { actor: { id: string; display_name: string }; details: { owner_actor_id: string } }[];
  next_cursor: string | null;
}

/** The active agents the person owns, by name. An error gives an empty list. */
export async function ownAgents(
  ownerId: string,
  locale: string,
  fetchFn: typeof fetch = fetch,
): Promise<OwnAgent[]> {
  const agents: OwnAgent[] = [];
  let cursor: string | null = null;
  try {
    // A workspace has few agents; the page limit keeps a runaway loop bounded.
    for (let page = 0; page < 20; page++) {
      const query = new URLSearchParams({ status: 'active', limit: '100' });
      if (cursor) query.set('cursor', cursor);
      const response = await fetchFn(`${API_BASE}/agents?${query}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      if (!response.ok) break;
      const body = (await response.json()) as AgentPage;
      for (const agent of body.agents) {
        if (agent.details.owner_actor_id === ownerId)
          agents.push({ id: agent.actor.id, display_name: agent.actor.display_name });
      }
      cursor = body.next_cursor;
      if (!cursor) break;
    }
  } catch {
    // Without the list, the person can still create a new agent.
  }
  const collator = new Intl.Collator(locale);
  return agents.toSorted((a, b) => collator.compare(a.display_name, b.display_name));
}

/** Approves or denies a request. Never rejects. */
export async function decide(
  id: string,
  decision: { approve: true; scopes: string[]; actAs: ActAs } | { approve: false },
  fetchFn: typeof fetch = fetch,
): Promise<DecideResult> {
  const path = `${API_BASE}/oauth/requests/${encodeURIComponent(id)}/${decision.approve ? 'approve' : 'deny'}`;
  let body: string | undefined;
  if (decision.approve) {
    const payload: Record<string, unknown> = { scopes: decision.scopes };
    if (decision.actAs && 'agentId' in decision.actAs) payload.agent_id = decision.actAs.agentId;
    if (decision.actAs && 'newAgent' in decision.actAs)
      payload.new_agent = { display_name: decision.actAs.newAgent };
    body = JSON.stringify(payload);
  }
  try {
    const response = await fetchFn(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: body
        ? { accept: 'application/json', 'content-type': 'application/json' }
        : { accept: 'application/json' },
      body,
    });
    if (!response.ok) {
      const reasonKey = await problemKey(response);
      return reasonKey ? { kind: 'problem', reasonKey } : { kind: 'failed' };
    }
    const { redirect_to: url } = (await response.json()) as { redirect_to: string };
    return { kind: 'redirect', url };
  } catch {
    return { kind: 'failed' };
  }
}
