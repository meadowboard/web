/**
 * Wire types of the sync protocol (`specs/mutations-and-sync.md` and `specs/events.md` in
 * meadowboard/server). They will be replaced by the types generated from the pinned specs
 * release once one is published.
 */

export type ActorKind = 'human' | 'agent' | 'app';

export interface ActorRef {
  id: string;
  kind: ActorKind;
}

export interface Subject {
  kind: string;
  id: string;
  project_id?: string;
}

export interface FieldChange {
  from: unknown;
  to: unknown;
}

export interface SyncEvent {
  seq: number;
  id: string;
  type: string;
  schema_version: number;
  workspace_id: string;
  occurred_at: string;
  actor: ActorRef;
  on_behalf_of?: ActorRef;
  subject: Subject;
  mutation?: { name: string; client_mutation_id: string };
  payload: {
    /** Full record, on `*.created` events. */
    snapshot?: LocalRecord;
    /** Field-level before and after values, on `*.updated` events. */
    changes?: Record<string, FieldChange>;
    [key: string]: unknown;
  };
}

export interface Mutation {
  client_mutation_id: string;
  name: string;
  version: number;
  args: Record<string, unknown>;
  base?: Record<string, unknown>;
  issued_at: string;
}

export type MutationStatus = 'applied' | 'proposed' | 'conflict' | 'rejected';

export interface MutationResult {
  status: MutationStatus;
  seq?: number;
  /** Message key explaining a rejection or conflict, for the user's locale. */
  reason_key?: string;
}

/** A record in the local store. Every record has an `id`; other fields depend on its kind. */
export interface LocalRecord {
  id: string;
  [field: string]: unknown;
}
