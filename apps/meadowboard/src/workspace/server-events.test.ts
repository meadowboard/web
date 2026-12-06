import { MemoryStorage, SyncEngine, type SyncEvent } from '@meadowboard/sync-core';
import { describe, expect, it } from 'vite-plus/test';
import { createApp, defineComponent, h } from 'vue';
import { createWorkspace, useServerEvents } from './workspace.ts';

function event(seq: number, type: string, id: string): SyncEvent {
  return {
    seq,
    id: `e${seq}`,
    type,
    schema_version: 1,
    workspace_id: 'w',
    occurred_at: '2026-12-06T12:00:00Z',
    actor: { id: 'a', kind: 'human' },
    subject: { kind: type.split('.')[0]!, id },
    payload: {},
  };
}

describe('useServerEvents', () => {
  it('passes matching events to the callback until the component unmounts', async () => {
    const engine = new SyncEngine({ storage: new MemoryStorage() });
    await engine.load();
    const seen: string[][] = [];
    const app = createApp(
      defineComponent({
        setup() {
          useServerEvents(['change_set.', 'automation.'], (events) =>
            seen.push(events.map((e) => `${e.type} ${e.subject.id}`)),
          );
          return () => h('div');
        },
      }),
    );
    createWorkspace(engine).install(app);
    app.mount(document.createElement('div'));

    await engine.applyEvents([
      event(1, 'change_set.created', 'cs1'),
      event(2, 'item.updated', 'i1'),
      event(3, 'automation.updated', 'au1'),
    ]);
    await engine.applyEvents([event(4, 'item.created', 'i2')]);
    expect(seen).toEqual([['change_set.created cs1', 'automation.updated au1']]);

    app.unmount();
    await engine.applyEvents([event(5, 'change_set.applied', 'cs1')]);
    expect(seen).toHaveLength(1);
  });
});
