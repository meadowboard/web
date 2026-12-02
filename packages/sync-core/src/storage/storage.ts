import type { LocalRecord, Mutation } from '../protocol.ts';
import type { RecordKey } from '../tables.ts';

export interface StoredRecord {
  kind: string;
  record: LocalRecord;
}

/** Everything sync-core keeps on the device. */
export interface StoredState {
  records: StoredRecord[];
  /** Mutations not yet confirmed by the server, oldest first. */
  pending: Mutation[];
  /** The `seq` of the last applied server event, or null before the first snapshot. */
  cursor: number | null;
}

/** One atomic change to the stored state. */
export interface StorageBatch {
  put?: StoredRecord[];
  delete?: RecordKey[];
  putPending?: Mutation[];
  deletePending?: string[];
  cursor?: number | null;
}

/**
 * Persistent storage behind the sync engine. Implementations must apply each batch
 * atomically: after a crash, either all of it or none of it is visible.
 */
export interface SyncStorage {
  load(): Promise<StoredState>;
  write(batch: StorageBatch): Promise<void>;
  /** Deletes everything, for sign-out or a fresh bootstrap. */
  clear(): Promise<void>;
}
