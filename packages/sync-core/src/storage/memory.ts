import type { Mutation } from '../protocol.ts';
import type { StorageBatch, StoredRecord, StoredState, SyncStorage } from './storage.ts';

/** Storage that lives only as long as the page. For tests and as a fallback. */
export class MemoryStorage implements SyncStorage {
  private records = new Map<string, StoredRecord>();
  private pending = new Map<string, Mutation>();
  private cursor: number | null = null;

  async load(): Promise<StoredState> {
    return {
      records: structuredClone([...this.records.values()]),
      pending: structuredClone([...this.pending.values()]),
      cursor: this.cursor,
    };
  }

  async write(batch: StorageBatch): Promise<void> {
    for (const { kind, id } of batch.delete ?? []) this.records.delete(`${kind}/${id}`);
    for (const stored of batch.put ?? []) {
      this.records.set(`${stored.kind}/${stored.record.id}`, structuredClone(stored));
    }
    for (const id of batch.deletePending ?? []) this.pending.delete(id);
    for (const mutation of batch.putPending ?? []) {
      this.pending.set(mutation.client_mutation_id, structuredClone(mutation));
    }
    if (batch.cursor !== undefined) this.cursor = batch.cursor;
  }

  async clear(): Promise<void> {
    this.records.clear();
    this.pending.clear();
    this.cursor = null;
  }
}
