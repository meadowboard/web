import { IDBFactory } from 'fake-indexeddb';
import { describeSyncStorage } from './contract.ts';
import { IndexedDbStorage } from './indexeddb.ts';

describeSyncStorage('IndexedDbStorage', () => {
  const indexedDB = new IDBFactory();
  return { open: () => new IndexedDbStorage({ name: 'test', indexedDB }), persistent: true };
});
