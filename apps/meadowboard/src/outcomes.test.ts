import type { SyncChange, SyncEngine } from '@meadowboard/sync-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createI18n, loadMessages } from './i18n/index.ts';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@meadowboard/ui', async (original) => ({
  ...(await original<typeof import('@meadowboard/ui')>()),
  toast,
}));
const { watchOutcomes } = await import('./outcomes.ts');
const shown = () => toast.mock.calls.map(([message, options]) => [options.kind, message]);

function fakeEngine() {
  const listeners = new Set<(change: SyncChange) => void>();
  const engine = {
    subscribe(listener: (change: SyncChange) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as SyncEngine;
  const emit = (
    status: 'rejected' | 'conflict' | 'proposed' | 'discarded',
    reason_key?: string,
  ) => {
    for (const listener of listeners)
      listener({
        type: 'outcome',
        outcome: {
          status,
          ...(reason_key ? { reason_key } : {}),
          mutation: {
            client_mutation_id: crypto.randomUUID(),
            name: 'setStatus',
            version: 1,
            args: {},
            issued_at: new Date().toISOString(),
          },
        },
      });
  };
  return { engine, emit, listeners };
}

describe('watchOutcomes', () => {
  let t: ReturnType<typeof createI18n>;
  beforeEach(async () => {
    vi.useFakeTimers();
    toast.mockReset();
    t = createI18n({ locale: 'en', messages: await loadMessages('en') });
  });
  afterEach(() => vi.useRealTimers());

  it('says when a change was refused, as an error', () => {
    const { engine, emit } = fakeEngine();
    watchOutcomes(engine, t);
    emit('rejected');
    vi.runAllTimers();
    expect(shown()).toEqual([
      ['error', "A change wasn't saved: the server didn't allow it, so it was undone."],
    ]);
  });

  it('gives the reason the server refused a change, one toast per reason', () => {
    const { engine, emit } = fakeEngine();
    watchOutcomes(engine, t);
    emit('rejected', 'permission.denied');
    emit('rejected', 'permission.denied');
    emit('rejected', 'project.archived');
    emit('rejected', 'something.new');
    vi.runAllTimers();
    expect(shown()).toEqual([
      ['error', "2 changes weren't saved, so they were undone. You may not make this change."],
      ['error', "A change wasn't saved, so it was undone. The project is archived."],
      ['error', "A change wasn't saved: the server didn't allow it, so it was undone."],
    ]);
  });

  it('gathers outcomes that arrive together into one toast per kind', () => {
    const { engine, emit } = fakeEngine();
    watchOutcomes(engine, t);
    emit('conflict');
    emit('conflict');
    emit('proposed');
    vi.runAllTimers();
    expect(shown()).toEqual([
      ['error', "Someone changed these just before you, so 2 of your changes weren't applied."],
      ['info', 'Your change was sent for review instead of being applied.'],
    ]);
  });

  it('ignores other changes and stops listening when asked', () => {
    const { engine, emit, listeners } = fakeEngine();
    const stop = watchOutcomes(engine, t);
    for (const listener of listeners) listener({ type: 'view' });
    stop();
    emit('discarded');
    vi.runAllTimers();
    expect(toast).not.toHaveBeenCalled();
  });
});
