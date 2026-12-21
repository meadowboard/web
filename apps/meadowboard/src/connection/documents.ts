import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { submitMutation } from './mutation.ts';
import { API_BASE } from './server.ts';

/** A long-form page of a project (specs/mutations/createDocument.md). */
export interface ProjectDocument {
  id: string;
  project_id: string;
  title: string;
  body_md: string;
  created_by_actor_id: string;
  updated_by_actor_id: string;
  created_at: string;
  updated_at: string;
  version: number;
}

export type DocumentsPage = { documents: ProjectDocument[]; nextCursor: string | null };

/** The specs allow titles of 1–200 characters and bodies of up to 200000. */
export const MAX_DOCUMENT_TITLE = 200;
export const MAX_DOCUMENT_BODY = 200_000;

function isDocument(value: unknown): value is ProjectDocument {
  const doc = value as Partial<ProjectDocument> | null;
  return (
    typeof doc?.id === 'string' &&
    typeof doc.project_id === 'string' &&
    typeof doc.title === 'string' &&
    typeof doc.body_md === 'string' &&
    typeof doc.updated_by_actor_id === 'string' &&
    typeof doc.updated_at === 'string' &&
    typeof doc.version === 'number'
  );
}

const read = (path: string, fetchFn: typeof fetch) =>
  fetchFn(`${API_BASE}${path}`, {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  });

/**
 * One page of a project's documents, most recently changed first. Documents are not synced, so
 * they are read from the server. `undefined` when it can't be reached or doesn't answer as
 * expected.
 */
export async function readDocuments(
  projectId: string,
  cursor?: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<DocumentsPage | undefined> {
  const query = new URLSearchParams({ limit: '50' });
  if (cursor) query.set('cursor', cursor);
  try {
    const response = await read(
      `/projects/${encodeURIComponent(projectId)}/documents?${query}`,
      fetchFn,
    );
    if (!response.ok) return undefined;
    const body = (await response.json()) as { documents?: unknown; next_cursor?: unknown };
    if (!Array.isArray(body.documents)) return undefined;
    return {
      documents: body.documents.filter(isDocument),
      nextCursor: typeof body.next_cursor === 'string' ? body.next_cursor : null,
    };
  } catch {
    return undefined;
  }
}

/** One document; `null` when it doesn't exist or can't be seen, `undefined` when unreachable. */
export async function readDocument(
  documentId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ProjectDocument | null | undefined> {
  try {
    const response = await read(`/documents/${encodeURIComponent(documentId)}`, fetchFn);
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    return isDocument(body) ? body : undefined;
  } catch {
    return undefined;
  }
}

/** Creates a document; its id comes back so the client can open it. */
export function createDocument(
  projectId: string,
  title: string,
  bodyMd: string,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult & { documentId: string }> {
  const documentId = uuidv7();
  return submitDirect(
    'createDocument',
    {
      document_id: documentId,
      project_id: projectId,
      title,
      ...(bodyMd ? { body_md: bodyMd } : {}),
    },
    fetchFn,
  ).then((result) => ({ ...result, documentId }));
}

export type DocumentSave =
  | { kind: 'applied' }
  | { kind: 'conflict'; current: { title?: string; body_md?: string; version?: number } }
  | { kind: 'rejected'; reasonKey: string };

/**
 * Saves changed fields, based on `expectedVersion`. A conflict means someone else changed the
 * document since it was read; `current` carries their version.
 */
export async function updateDocument(
  documentId: string,
  expectedVersion: number,
  fields: { title?: string; body_md?: string },
  fetchFn: typeof fetch = fetch,
): Promise<DocumentSave> {
  const answer = await submitMutation(
    'updateDocument',
    { document_id: documentId, expected_version: expectedVersion, fields },
    { fetchFn },
  );
  if (answer.kind === 'applied') return { kind: 'applied' };
  if (answer.kind === 'conflict') {
    const current = answer.current;
    return {
      kind: 'conflict',
      current: {
        ...(typeof current.title === 'string' ? { title: current.title } : {}),
        ...(typeof current.body_md === 'string' ? { body_md: current.body_md } : {}),
        ...(typeof current.version === 'number' ? { version: current.version } : {}),
      },
    };
  }
  const reasonKey = answer.kind === 'rejected' ? answer.reasonKey : undefined;
  return { kind: 'rejected', reasonKey: reasonKey ?? 'problem.unreachable' };
}

export const deleteDocument = (documentId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('deleteDocument', { document_id: documentId }, fetchFn);
