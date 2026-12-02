import type { Mutation } from '../protocol.ts';
import type { StorageBatch, StoredRecord, StoredState, SyncStorage } from './storage.ts';

const VERSION = 1;
const RECORDS = 'records';
const PENDING = 'pending';
const META = 'meta';
const CURSOR = 'cursor';

interface PendingRow {
  /** Insertion order, assigned by IndexedDB. Keeps the queue oldest first. */
  order?: number;
  id: string;
  mutation: Mutation;
}

export interface IndexedDbStorageOptions {
  /** Database name. Use one database per signed-in account and workspace. */
  name: string;
  /** The IndexedDB factory; defaults to the global `indexedDB`. */
  indexedDB?: IDBFactory;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

/**
 * Durable storage in IndexedDB. Each batch is one readwrite transaction over all
 * stores, so it is applied completely or not at all.
 */
export class IndexedDbStorage implements SyncStorage {
  private readonly name: string;
  private readonly factory: IDBFactory;
  private db: Promise<IDBDatabase> | undefined;

  constructor(options: IndexedDbStorageOptions) {
    this.name = options.name;
    this.factory = options.indexedDB ?? globalThis.indexedDB;
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = this.factory.open(this.name, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore(RECORDS);
        db.createObjectStore(PENDING, { keyPath: 'order', autoIncrement: true }).createIndex(
          'id',
          'id',
          { unique: true },
        );
        db.createObjectStore(META);
      };
      req.onsuccess = () => {
        const db = req.result;
        // Let a newer version of the app upgrade the schema in another tab.
        db.onversionchange = () => {
          db.close();
          this.db = undefined;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () =>
        reject(new DOMException('Database upgrade blocked', 'InvalidStateError'));
    });
    return this.db;
  }

  async load(): Promise<StoredState> {
    const db = await this.open();
    const tx = db.transaction([RECORDS, PENDING, META], 'readonly');
    const [records, pending, cursor] = await Promise.all([
      request(tx.objectStore(RECORDS).getAll() as IDBRequest<StoredRecord[]>),
      request(tx.objectStore(PENDING).getAll() as IDBRequest<PendingRow[]>),
      request(tx.objectStore(META).get(CURSOR) as IDBRequest<number | null | undefined>),
    ]);
    return { records, pending: pending.map((row) => row.mutation), cursor: cursor ?? null };
  }

  async write(batch: StorageBatch): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([RECORDS, PENDING, META], 'readwrite');
    const finished = done(tx);
    try {
      const records = tx.objectStore(RECORDS);
      const pending = tx.objectStore(PENDING);
      for (const { kind, id } of batch.delete ?? []) records.delete([kind, id]);
      for (const stored of batch.put ?? []) records.put(stored, [stored.kind, stored.record.id]);
      const byId = pending.index('id');
      for (const id of batch.deletePending ?? []) {
        const key = await request(byId.getKey(id));
        if (key !== undefined) pending.delete(key);
      }
      for (const mutation of batch.putPending ?? []) {
        const id = mutation.client_mutation_id;
        const order = await request(byId.getKey(id));
        const row: PendingRow = { id, mutation };
        if (order !== undefined) row.order = order as number;
        pending.put(row);
      }
      if (batch.cursor !== undefined) tx.objectStore(META).put(batch.cursor, CURSOR);
    } catch (error) {
      tx.abort();
      await finished.catch(() => undefined);
      throw error;
    }
    await finished;
  }

  async clear(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([RECORDS, PENDING, META], 'readwrite');
    for (const store of [RECORDS, PENDING, META]) tx.objectStore(store).clear();
    await done(tx);
  }

  /** Closes the connection. The next call opens it again. */
  async close(): Promise<void> {
    const db = this.db;
    this.db = undefined;
    (await db)?.close();
  }
}
