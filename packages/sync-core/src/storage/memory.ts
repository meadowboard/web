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
    // Clone first, so a value that cannot be stored rejects the whole batch.
    const put = structuredClone(batch.put ?? []);
    const putPending = structuredClone(batch.putPending ?? []);
    for (const { kind, id } of batch.delete ?? []) this.records.delete(`${kind}/${id}`);
    for (const stored of put) this.records.set(`${stored.kind}/${stored.record.id}`, stored);
    for (const id of batch.deletePending ?? []) this.pending.delete(id);
    for (const mutation of putPending) this.pending.set(mutation.client_mutation_id, mutation);
    if (batch.cursor !== undefined) this.cursor = batch.cursor;
  }

  async clear(): Promise<void> {
    this.records.clear();
    this.pending.clear();
    this.cursor = null;
  }
}
