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

/** The change of a set-valued field such as `label_ids`. */
export interface SetChange {
  added?: unknown[];
  removed?: unknown[];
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
  /** The `<Type>Payload` schema of the event type, for example `ItemUpdatedPayload`. */
  payload: Record<string, unknown>;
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
  /** On `conflict`: the current server values of the fields the mutation touches. */
  current?: Record<string, unknown>;
  /**
   * Only on the sync socket, with status `rejected` and reason `problem.rate_limited`: the
   * server stored nothing, and the mutation is resent after this many seconds.
   */
  retry_after_seconds?: number;
}

/** The reason for a transient refusal: the mutation stays queued and is resent later. */
export const RATE_LIMITED = 'problem.rate_limited';

/**
 * Whether a result defers the mutation instead of answering it (`specs/mutations/README.md`,
 * "Transient answers"). A deferred mutation keeps its place in the queue and its effect.
 */
export function isDeferred(result: MutationResult): boolean {
  return result.status === 'rejected' && result.reason_key === RATE_LIMITED;
}

/** The `Snapshot` schema: everything the caller may see in the requested projects at `seq`. */
export interface Snapshot {
  seq: number;
  projects: LocalRecord[];
  statuses: LocalRecord[];
  labels: LocalRecord[];
  cycles: LocalRecord[];
  items: LocalRecord[];
  item_links: { from_item_id: string; to_item_id: string; kind: string }[];
  comments: LocalRecord[];
  attachments: LocalRecord[];
  actors: LocalRecord[];
}

/** A record in the local store. Every record has an `id`; other fields depend on its kind. */
export interface LocalRecord {
  id: string;
  [field: string]: unknown;
}
