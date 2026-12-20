import { uuidv7 } from '@meadowboard/sync-core';
import { submitDirect, type SubmitResult } from './direct.ts';
import { API_BASE } from './server.ts';

/** A project's starting point for new items (specs/item-templates.md). */
export interface ItemTemplate {
  id: string;
  project_id: string;
  name: string;
  title: string;
  body_md: string;
  priority: number;
  estimate: number | null;
  status_id: string | null;
  assignee_actor_id: string | null;
  label_ids: string[];
  version: number;
}

/** What a template holds, as a form edits it. */
export type TemplateFields = Pick<
  ItemTemplate,
  | 'name'
  | 'title'
  | 'body_md'
  | 'priority'
  | 'estimate'
  | 'status_id'
  | 'assignee_actor_id'
  | 'label_ids'
>;

/** A project has at most 100 templates; their names are 1–100 characters. */
export const MAX_TEMPLATES = 100;
export const MAX_TEMPLATE_NAME = 100;

function isTemplate(value: unknown): value is ItemTemplate {
  const template = value as Partial<ItemTemplate> | null;
  return (
    typeof template?.id === 'string' &&
    typeof template.name === 'string' &&
    typeof template.priority === 'number' &&
    Array.isArray(template.label_ids)
  );
}

/**
 * A project's item templates, by name. Templates are not synced, so they are read from the
 * server. `undefined` when it can't be reached or doesn't answer as expected.
 */
export async function readItemTemplates(
  projectId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ItemTemplate[] | undefined> {
  try {
    const response = await fetchFn(
      `${API_BASE}/projects/${encodeURIComponent(projectId)}/templates`,
      { credentials: 'same-origin', headers: { accept: 'application/json' } },
    );
    if (!response.ok) return undefined;
    const body = (await response.json()) as { templates?: unknown };
    if (!Array.isArray(body.templates)) return undefined;
    return body.templates.filter(isTemplate).map((template) => ({
      ...template,
      title: template.title ?? '',
      body_md: template.body_md ?? '',
      estimate: template.estimate ?? null,
      status_id: template.status_id ?? null,
      assignee_actor_id: template.assignee_actor_id ?? null,
    }));
  } catch {
    return undefined;
  }
}

export const createItemTemplate = (
  projectId: string,
  fields: TemplateFields,
  fetchFn: typeof fetch = fetch,
): Promise<SubmitResult> =>
  submitDirect(
    'createItemTemplate',
    { item_template_id: uuidv7(), project_id: projectId, ...fields },
    fetchFn,
  );

export const updateItemTemplate = (
  templateId: string,
  fields: Partial<TemplateFields>,
  fetchFn: typeof fetch = fetch,
) => submitDirect('updateItemTemplate', { item_template_id: templateId, fields }, fetchFn);

export const deleteItemTemplate = (templateId: string, fetchFn: typeof fetch = fetch) =>
  submitDirect('deleteItemTemplate', { item_template_id: templateId }, fetchFn);
