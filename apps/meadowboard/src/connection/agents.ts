import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { readAll } from './members.ts';
import { API_BASE } from './server.ts';

/** Agents and their credentials (specs/mutations/createAgent.md, specs/auth.md). */

export const SCOPES = [
  'items:read',
  'items:write',
  'items:propose',
  'comments:read',
  'comments:write',
  'attachments:write',
  'projects:read',
  'projects:write',
  'members:read',
  'confidential:read',
] as const;
export type Scope = (typeof SCOPES)[number];

/** What a new agent may do unless the person picks otherwise: read, and propose changes. */
export const DEFAULT_SCOPES: Scope[] = [
  'items:read',
  'items:propose',
  'comments:read',
  'projects:read',
];

export const AUTONOMY = ['propose', 'auto_low_risk', 'auto'] as const;
export type Autonomy = (typeof AUTONOMY)[number];

/** An agent (the `Agent` schema). */
export interface Agent {
  actor: { id: string; kind: string; display_name: string };
  status: 'active' | 'disabled';
  details: {
    owner_actor_id: string;
    description: string | null;
    autonomy_level: Autonomy;
    granted_scopes: Scope[];
    model_hint: string | null;
  };
  client_id: string | null;
  /** When a person paused the agent; null while it may work. */
  paused_at?: string | null;
}

export interface Credentials {
  client_id: string;
  client_secret: string;
}

export const listAgents = (fetchFn: typeof fetch = fetch) =>
  readAll<Agent>('/agents', 'agents', fetchFn);

export interface NewAgent {
  displayName: string;
  description: string;
  autonomy: Autonomy;
  scopes: Scope[];
}

/** Registers an agent owned by the caller. Resolves to its id once applied. */
export async function createAgent(
  agent: NewAgent,
  fetchFn: typeof fetch = fetch,
): Promise<{ kind: 'applied'; agentId: string } | { kind: 'rejected'; reasonKey: string }> {
  const agentId = uuidv7();
  const args: Record<string, unknown> = {
    agent_id: agentId,
    display_name: agent.displayName,
    autonomy_level: agent.autonomy,
    granted_scopes: agent.scopes,
  };
  if (agent.description) args.description = agent.description;
  const result = await submitDirect('createAgent', args, fetchFn);
  return result.kind === 'applied' ? { kind: 'applied', agentId } : result;
}

/** Changes an agent's name, description, autonomy or scopes; `fields` holds only the changes. */
export const updateAgent = (
  agentId: string,
  fields: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> => submitDirect('updateAgent', { agent_id: agentId, fields }, fetchFn);

export const setAgentEnabled = (
  agentId: string,
  enabled: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> =>
  submitDirect(enabled ? 'enableAgent' : 'disableAgent', { agent_id: agentId }, fetchFn);

/** Pauses an agent, so the server rejects its changes until it is resumed, or resumes it. */
export const setAgentPaused = (
  agentId: string,
  paused: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> =>
  submitDirect(paused ? 'pauseAgent' : 'resumeAgent', { agent_id: agentId }, fetchFn);

/**
 * Creates the agent's OAuth client credentials, replacing any it had. The secret is shown
 * once. `revokeTokens` also ends the tokens the old credentials issued.
 */
export async function createCredentials(
  agentId: string,
  revokeTokens: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<Credentials | 'forbidden' | undefined> {
  try {
    const response = await fetchFn(
      `${API_BASE}/agents/${encodeURIComponent(agentId)}/client-secret`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ revoke_tokens: revokeTokens }),
      },
    );
    if (response.status === 403 || response.status === 404) return 'forbidden';
    if (!response.ok) return undefined;
    return (await response.json()) as Credentials;
  } catch {
    return undefined;
  }
}

/** The token endpoint agents use with these credentials, on this workspace's host. */
export const tokenEndpoint = (): string => `${location.origin}/oauth/token`;

/** The address of this workspace's MCP server, which MCP clients such as AI assistants add. */
export const mcpEndpoint = (): string => `${location.origin}/mcp`;

/**
 * The prompts the MCP server offers (specs/mcp.md, Prompts), in the order it lists them. Most
 * MCP clients show them as commands.
 */
export const MCP_PROMPTS = [
  'setup_workspace',
  'review_stuck_work',
  'plan_cycle',
  'review_cycle',
  'write_project_update',
  'work_next_item',
  'write_release_notes',
  'triage_new_items',
  'break_down_item',
  'review_timesheet',
  'import_items',
] as const;

/** What an agent did over a window (GET /v1/agents/{id}/stats); counts only what the caller sees. */
export interface AgentStats {
  agent_id: string;
  since: string;
  until: string;
  proposals: {
    open: number;
    approved: number;
    rejected: number;
    conflict: number;
    superseded: number;
  };
  approval_rate: number | null;
  mutations_applied: number;
  median_review_seconds: number | null;
}

/** The agent's statistics for the last 30 days, or undefined when they can't be read. */
export async function getAgentStats(
  agentId: string,
  fetchFn: typeof fetch = fetch,
): Promise<AgentStats | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/agents/${encodeURIComponent(agentId)}/stats`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    return response.ok ? ((await response.json()) as AgentStats) : undefined;
  } catch {
    return undefined;
  }
}

/** One agent (GET /v1/agents/{id}), or undefined when it can't be read. */
export async function getAgent(
  agentId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Agent | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/agents/${encodeURIComponent(agentId)}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    return response.ok ? ((await response.json()) as Agent) : undefined;
  } catch {
    return undefined;
  }
}
