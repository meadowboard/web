import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { API_BASE } from './server.ts';

export const INITIATIVE_STATUSES = ['active', 'planned', 'completed'] as const;
export type InitiativeStatus = (typeof INITIATIVE_STATUSES)[number];

/** A workspace-wide goal that groups projects (specs/initiatives.md). */
export interface Initiative {
  id: string;
  name: string;
  description_md: string;
  status: InitiativeStatus;
  lead_actor_id: string | null;
  target_on: string | null;
  /** The projects in it that the reader can see. */
  project_ids: string[];
  version: number;
}

/** The createInitiative spec allows 1–100 characters for a name and 20000 for a description. */
export const MAX_INITIATIVE_NAME = 100;
export const MAX_INITIATIVE_DESCRIPTION = 20000;

function isInitiative(value: unknown): value is Initiative {
  const initiative = value as Partial<Initiative> | null;
  return (
    typeof initiative?.id === 'string' &&
    typeof initiative.name === 'string' &&
    (INITIATIVE_STATUSES as readonly string[]).includes(initiative.status as string) &&
    Array.isArray(initiative.project_ids)
  );
}

/**
 * Every initiative of the workspace, by name. Initiatives are not synced, so they are read from
 * the server. `undefined` when it can't be reached or doesn't answer as expected.
 */
export async function readInitiatives(
  fetchFn: typeof fetch = fetch,
): Promise<Initiative[] | undefined> {
  try {
    const response = await fetchFn(`${API_BASE}/initiatives`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { initiatives?: unknown };
    if (!Array.isArray(body.initiatives)) return undefined;
    return body.initiatives.filter(isInitiative).map((initiative) => ({
      ...initiative,
      description_md: initiative.description_md ?? '',
      lead_actor_id: initiative.lead_actor_id ?? null,
      target_on: initiative.target_on ?? null,
    }));
  } catch {
    return undefined;
  }
}

export type NewInitiative = {
  name: string;
  descriptionMd: string;
  status: InitiativeStatus;
  leadActorId: string | null;
  targetOn: string | null;
};

/** Creates an initiative; its id is returned with the answer, so its page can be opened. */
export async function createInitiative(
  initiative: NewInitiative,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult & { id: string }> {
  const id = uuidv7();
  const result = await submitDirect(
    'createInitiative',
    {
      initiative_id: id,
      name: initiative.name,
      status: initiative.status,
      ...(initiative.descriptionMd ? { description_md: initiative.descriptionMd } : {}),
      ...(initiative.leadActorId ? { lead_actor_id: initiative.leadActorId } : {}),
      ...(initiative.targetOn ? { target_on: initiative.targetOn } : {}),
    },
    fetchFn,
  );
  return { ...result, id };
}

export const updateInitiative = (
  initiativeId: string,
  fields: Partial<
    Pick<Initiative, 'name' | 'description_md' | 'status' | 'lead_actor_id' | 'target_on'>
  >,
  fetchFn: typeof fetch = fetch,
) => submitDirect('updateInitiative', { initiative_id: initiativeId, fields }, fetchFn);

export const deleteInitiative = (initiativeId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('deleteInitiative', { initiative_id: initiativeId }, fetchFn);

export const addInitiativeProject = (
  initiativeId: string,
  projectId: string,
  fetchFn: typeof fetch = fetch,
) =>
  submitDirect(
    'addInitiativeProject',
    { initiative_id: initiativeId, project_id: projectId },
    fetchFn,
  );

export const removeInitiativeProject = (
  initiativeId: string,
  projectId: string,
  fetchFn: typeof fetch = fetch,
) =>
  submitDirect(
    'removeInitiativeProject',
    { initiative_id: initiativeId, project_id: projectId },
    fetchFn,
  );
