import type { Mutation, MutationResult, SyncEvent } from '../protocol.ts';
import type { StoredRecord } from '../storage/storage.ts';

export interface SnapshotPage {
  records: StoredRecord[];
  /** The `seq` the snapshot is consistent with. Events after it follow. */
  seq: number;
}

export interface EventPage {
  events: SyncEvent[];
  /** Where to continue. Can be past the last event when events were filtered out. */
  next_after: number;
}

/**
 * How the client talks to the server. An HTTP implementation maps these to
 * `GET /v1/sync/snapshot`, `GET /v1/sync/events` and `POST /v1/mutations`.
 * Network failures reject; a cursor the server no longer has rejects with
 * {@link CursorTooOldError}.
 */
export interface SyncTransport {
  snapshot(scopes: readonly string[]): Promise<SnapshotPage>;
  events(after: number, limit: number): Promise<EventPage>;
  submit(mutation: Mutation): Promise<MutationResult>;
}

/** The server compacted its log past our cursor (HTTP 410). Re-bootstrap from a snapshot. */
export class CursorTooOldError extends Error {
  constructor() {
    super('Sync cursor is older than the server log');
    this.name = 'CursorTooOldError';
  }
}
