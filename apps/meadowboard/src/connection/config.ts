import { call, type Answer } from './http.ts';

/** Workspace configuration (`specs/config.md`), as `GET /v1/config` returns it. */

export interface WorkspaceSettings {
  /** What people call the workspace; `null` until someone names it. */
  name: string | null;
  default_locale: string;
  timezone: string;
  week_starts_on: 'monday' | 'sunday' | 'saturday';
  version: number;
  updated_at: string;
}

export type FieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'checkbox'
  | 'url'
  | 'select'
  | 'multi_select'
  | 'actor';

export const FIELD_COLORS = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
] as const;
export type FieldColor = (typeof FIELD_COLORS)[number];

export interface FieldOption {
  id: string;
  name: string;
  color: FieldColor;
}

/** A custom field defined in the workspace (`specs/fields.md`). */
export interface Field {
  id: string;
  /** null for a workspace-wide field. */
  project_id: string | null;
  key: string;
  name: string;
  type: FieldType;
  options: FieldOption[];
  position: number;
  archived_at: string | null;
  version: number;
}

export interface AutomationTrigger {
  event: 'item.created' | 'item.updated' | 'comment.created';
  changed?: string;
  filter?: unknown;
}

export interface AutomationAction {
  name: string;
  version: number;
  args: Record<string, unknown>;
}

/** A rule that runs item mutations when items change (`specs/automations.md`). */
export interface Automation {
  id: string;
  project_id: string | null;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  actions: AutomationAction[];
  run_as_actor_id: string;
  disabled_reason: 'failing' | null;
  last_failure: { at: string; reason_key: string; action: number | null } | null;
  version: number;
  created_at: string;
  updated_at: string;
}

/** A configured entity the client shows but doesn't change here (project, status, view…). */
export type ConfigEntity = { id: string } & Record<string, unknown>;

export interface ProjectConfig {
  project: ConfigEntity;
  statuses: ConfigEntity[];
  labels: ConfigEntity[];
  cycles: ConfigEntity[];
  releases: ConfigEntity[];
  member_actor_ids: string[];
}

export interface WorkspaceConfig {
  config_version: number;
  settings: WorkspaceSettings;
  projects: ProjectConfig[];
  teams: ConfigEntity[];
  views: ConfigEntity[];
  fields: Field[];
  automations: Automation[];
  apps: {
    id: string;
    manifest_id: string;
    name: string;
    version: string;
    granted_scopes: string[];
    custom_fields: Record<string, unknown>[];
  }[];
}

export interface ConfigMutation {
  name: string;
  version: number;
  op: 'create' | 'update' | 'delete' | 'member';
  reversible: boolean;
  risk: 'low' | 'high';
  scopes: string[];
  /** The mutation's own rejection reason keys. */
  reasons: string[];
  args_schema: Record<string, unknown>;
}

/** How the workspace can be configured (`GET /v1/config/schema`). */
export interface ConfigSchema {
  specs_version: string;
  /** In an order they can be built in: a project before what belongs to it. */
  kinds: { kind: string; entity_schema: Record<string, unknown>; mutations: ConfigMutation[] }[];
}

export const getConfig = (fetchFn: typeof fetch = fetch) =>
  call<WorkspaceConfig>('GET', '/config', undefined, fetchFn);

let schemaCache: ConfigSchema | undefined;

/**
 * The configuration schema. It changes only with the server's specs release, so the first
 * answer is kept for the session; `refresh` asks again, for example after the server
 * reported a different `specs_version` in a later answer.
 */
export async function getConfigSchema(
  fetchFn: typeof fetch = fetch,
  options: { refresh?: boolean } = {},
): Promise<Answer<ConfigSchema>> {
  if (schemaCache && !options.refresh) return { kind: 'ok', value: schemaCache };
  const answer = await call<ConfigSchema>('GET', '/config/schema', undefined, fetchFn);
  if (answer.kind === 'ok') schemaCache = answer.value;
  return answer;
}

/** The mutation of a configuration step, from the schema, or undefined if it lists none. */
export function configMutation(schema: ConfigSchema, name: string): ConfigMutation | undefined {
  for (const kind of schema.kinds) {
    const mutation = kind.mutations.find((m) => m.name === name);
    if (mutation) return mutation;
  }
  return undefined;
}
