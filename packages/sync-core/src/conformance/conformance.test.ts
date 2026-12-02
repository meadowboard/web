/// <reference types="vite-plus/client" />
import { describe, expect, it } from 'vite-plus/test';
import { itemEffects } from '../effects/items.ts';
import { SyncEngine, type MutationOutcome } from '../engine.ts';
import type { LocalRecord, Mutation, MutationResult, Snapshot, SyncEvent } from '../protocol.ts';
import { MemoryStorage } from '../storage/memory.ts';
import { itemLinkId, SNAPSHOT_TABLES } from '../tables.ts';

/**
 * Runs the sync conformance vectors (`specs/sync/conformance/` in meadowboard/server,
 * copied into `conformance/vectors/` at the pinned specs revision) against the engine.
 * The runner plays the transport: it records what is sent and resends unanswered
 * mutations after a reconnect, as `specs/mutations-and-sync.md` requires.
 */

interface Expectation {
  cursor?: number;
  state?: Record<string, Record<string, unknown>[]>;
  pending?: string[];
  sent?: string[];
  outcomes?: { client_mutation_id: string; status: string; reason_key?: string }[];
}

type Step =
  | { local: Mutation }
  | { result: MutationResult & { client_mutation_id: string } }
  | { event: SyncEvent }
  | { disconnect: object }
  | { reconnect: object }
  | { snapshot: Snapshot }
  | { expect: Expectation };

interface Vector {
  name: string;
  description: string;
  actor_id: string;
  snapshot: Snapshot;
  steps: Step[];
}

const vectors = import.meta.glob<Vector>('../../conformance/vectors/*.json', {
  eager: true,
  import: 'default',
});

function rowId(table: string, row: Record<string, unknown>): string {
  return table === 'item_links' ? itemLinkId(row as never) : String(row.id);
}

async function run(vector: Vector): Promise<void> {
  const engine = new SyncEngine({
    storage: new MemoryStorage(),
    effects: itemEffects,
    actorId: vector.actor_id,
  });
  await engine.load();
  await engine.applySnapshot(vector.snapshot);

  let connected = true;
  const sent: string[] = [];
  const outcomes: MutationOutcome[] = [];
  engine.subscribe((change) => {
    if (change.type === 'outcome') outcomes.push(change.outcome);
  });

  for (const [index, step] of vector.steps.entries()) {
    const at = `step ${index + 1}`;
    if ('local' in step) {
      await engine.enqueue(step.local);
      if (connected) sent.push(step.local.client_mutation_id);
    } else if ('result' in step) {
      const { client_mutation_id, ...result } = step.result;
      await engine.settle(client_mutation_id, result);
    } else if ('event' in step) {
      await engine.applyEvents([step.event]);
    } else if ('disconnect' in step) {
      connected = false;
    } else if ('reconnect' in step) {
      connected = true;
      sent.push(...engine.unanswered.map((m) => m.client_mutation_id));
    } else if ('snapshot' in step) {
      await engine.applySnapshot(step.snapshot);
    } else {
      const want = step.expect;
      if (want.cursor !== undefined) expect(engine.lastSeq, `${at}: cursor`).toBe(want.cursor);
      for (const [table, rows] of Object.entries(want.state ?? {})) {
        const kind = SNAPSHOT_TABLES[table as keyof typeof SNAPSHOT_TABLES];
        const actual = new Map(engine.list(kind).map((r: LocalRecord) => [rowId(table, r), r]));
        expect([...actual.keys()].toSorted(), `${at}: ${table} rows`).toEqual(
          rows.map((row) => rowId(table, row)).toSorted(),
        );
        for (const row of rows) {
          const record = actual.get(rowId(table, row));
          const listed = Object.fromEntries(
            Object.keys(row).map((field) => [field, record?.[field]]),
          );
          expect(listed, `${at}: ${table} ${rowId(table, row)}`).toEqual(row);
        }
      }
      if (want.pending) {
        expect(
          engine.pendingMutations.map((m) => m.client_mutation_id),
          `${at}: pending`,
        ).toEqual(want.pending);
      }
      if (want.sent) expect(sent, `${at}: sent`).toEqual(want.sent);
      if (want.outcomes) {
        expect(
          outcomes.map(({ mutation, status, reason_key }) => ({
            client_mutation_id: mutation.client_mutation_id,
            status,
            ...(reason_key ? { reason_key } : {}),
          })),
          `${at}: outcomes`,
        ).toEqual(want.outcomes);
      }
    }
  }
}

describe('sync conformance vectors', () => {
  it('finds the vectors', () => {
    expect(Object.keys(vectors).length).toBeGreaterThan(0);
  });

  for (const [path, vector] of Object.entries(vectors)) {
    it(`${vector.name} (${path.split('/').at(-1)})`, () => run(vector));
  }
});
