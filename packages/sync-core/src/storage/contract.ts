import { beforeEach, describe, expect, it } from 'vite-plus/test';
import type { Mutation } from '../protocol.ts';
import type { SyncStorage } from './storage.ts';

function mutation(id: string, title = id): Mutation {
  return {
    client_mutation_id: id,
    name: 'item.update',
    version: 1,
    args: { title },
    issued_at: '2026-01-01T00:00:00Z',
  };
}

const item = (id: string, title: string) => ({ kind: 'item', record: { id, title } });

/**
 * Behaviour every SyncStorage must share. `open` returns a fresh view of the same
 * underlying store each time it is called, so persistence can be checked.
 */
export function describeSyncStorage(
  name: string,
  setup: () => { open: () => SyncStorage; persistent: boolean },
): void {
  describe(`${name} (SyncStorage contract)`, () => {
    let open: () => SyncStorage;
    let persistent: boolean;
    let storage: SyncStorage;

    beforeEach(() => {
      ({ open, persistent } = setup());
      storage = open();
    });

    it('starts empty', async () => {
      expect(await storage.load()).toEqual({ records: [], pending: [], cursor: null });
    });

    it('puts, replaces and deletes records by kind and id', async () => {
      await storage.write({
        put: [item('a', 'One'), item('b', 'Two'), { kind: 'label', record: { id: 'a' } }],
      });
      await storage.write({ put: [item('a', 'One again')], delete: [{ kind: 'item', id: 'b' }] });
      const { records } = await storage.load();
      expect(records.toSorted((x, y) => x.kind.localeCompare(y.kind))).toEqual([
        item('a', 'One again'),
        { kind: 'label', record: { id: 'a' } },
      ]);
    });

    it('keeps pending mutations oldest first, also when one is replaced', async () => {
      await storage.write({ putPending: [mutation('m1'), mutation('m2'), mutation('m3')] });
      await storage.write({
        putPending: [mutation('m1', 'edited'), mutation('m4')],
        deletePending: ['m2'],
      });
      const { pending } = await storage.load();
      expect(pending).toEqual([mutation('m1', 'edited'), mutation('m3'), mutation('m4')]);
    });

    it('sets the cursor, leaves it alone when absent and resets it to null', async () => {
      await storage.write({ cursor: 7 });
      await storage.write({ put: [item('a', 'One')] });
      expect((await storage.load()).cursor).toBe(7);
      await storage.write({ cursor: null });
      expect((await storage.load()).cursor).toBeNull();
    });

    it('returns copies, not live references', async () => {
      const stored = item('a', 'One');
      await storage.write({ put: [stored] });
      stored.record.title = 'Changed outside';
      const first = await storage.load();
      first.records[0]!.record['title'] = 'Changed after load';
      expect((await storage.load()).records).toEqual([item('a', 'One')]);
    });

    it('applies nothing from a batch that cannot be stored', async () => {
      await storage.write({ put: [item('a', 'One')], cursor: 1 });
      const unstorable = { kind: 'item', record: { id: 'b', run: () => undefined } };
      await expect(
        storage.write({ delete: [{ kind: 'item', id: 'a' }], put: [unstorable], cursor: 2 }),
      ).rejects.toThrow();
      expect(await storage.load()).toEqual({ records: [item('a', 'One')], pending: [], cursor: 1 });
    });

    it('clears everything', async () => {
      await storage.write({ put: [item('a', 'One')], putPending: [mutation('m1')], cursor: 3 });
      await storage.clear();
      expect(await storage.load()).toEqual({ records: [], pending: [], cursor: null });
    });

    it('keeps data for the next open when persistent', async () => {
      await storage.write({ put: [item('a', 'One')], putPending: [mutation('m1')], cursor: 3 });
      const again = await open().load();
      expect(again).toEqual(
        persistent
          ? { records: [item('a', 'One')], pending: [mutation('m1')], cursor: 3 }
          : { records: [], pending: [], cursor: null },
      );
    });
  });
}
