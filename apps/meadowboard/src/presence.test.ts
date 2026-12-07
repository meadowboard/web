import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { effectScope, nextTick, ref } from 'vue';
import {
  MIN_GAP_MS,
  presenceStatusChanged,
  receivePresence,
  REFRESH_MS,
  resetPresenceForTests,
  setPresenceSender,
  useItemPresence,
} from './presence.ts';

const at = (ms: number) => new Date(ms).toISOString();

describe('item presence', () => {
  let sent: [string, string, string | undefined][];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    resetPresenceForTests(() => Date.now());
    sent = [];
    setPresenceSender((itemId, state, field) => sent.push([itemId, state, field]));
  });
  afterEach(() => {
    resetPresenceForTests();
    vi.useRealTimers();
  });

  function open(itemId = 'i1') {
    const item = ref(itemId);
    const field = ref<string>();
    const scope = effectScope();
    const present = scope.run(() =>
      useItemPresence(
        () => item.value,
        () => field.value,
        () => 'me',
      ),
    )!;
    return { item, field, present, close: () => scope.stop() };
  }

  it('says the user is viewing, refreshes it and leaves when closed', () => {
    const page = open();
    expect(sent).toEqual([['i1', 'viewing', undefined]]);
    vi.advanceTimersByTime(REFRESH_MS);
    expect(sent).toHaveLength(2);
    page.close();
    vi.advanceTimersByTime(MIN_GAP_MS);
    expect(sent.at(-1)).toEqual(['i1', 'idle', undefined]);
  });

  it('sends at most one message a second, the latest state last', async () => {
    const page = open();
    page.field.value = 'title';
    await nextTick();
    page.field.value = 'body_md';
    await nextTick();
    expect(sent).toEqual([['i1', 'viewing', undefined]]);
    vi.advanceTimersByTime(MIN_GAP_MS);
    expect(sent).toEqual([
      ['i1', 'viewing', undefined],
      ['i1', 'editing', 'body_md'],
    ]);
    page.close();
  });

  it('leaves the previous item when the page moves to another', async () => {
    const page = open();
    vi.advanceTimersByTime(MIN_GAP_MS);
    page.item.value = 'i2';
    await nextTick();
    vi.advanceTimersByTime(MIN_GAP_MS);
    expect(sent).toEqual([
      ['i1', 'viewing', undefined],
      ['i1', 'idle', undefined],
      ['i2', 'viewing', undefined],
    ]);
    page.close();
  });

  it('lists others on the item until they leave or their presence expires', () => {
    const page = open();
    receivePresence({ actor_id: 'ada', item_id: 'i1', state: 'viewing', expires_at: at(30_000) });
    receivePresence({ actor_id: 'me', item_id: 'i1', state: 'viewing', expires_at: at(30_000) });
    receivePresence({ actor_id: 'petr', item_id: 'i2', state: 'viewing', expires_at: at(30_000) });
    receivePresence({
      actor_id: 'bob',
      item_id: 'i1',
      state: 'editing',
      field: 'title',
      expires_at: at(10_000),
    });
    expect(page.present.value.map((p) => [p.actor_id, p.state])).toEqual([
      ['ada', 'viewing'],
      ['bob', 'editing'],
    ]);
    vi.advanceTimersByTime(10_000);
    expect(page.present.value.map((p) => p.actor_id)).toEqual(['ada']);
    receivePresence({ actor_id: 'ada', item_id: 'i1', state: 'idle', expires_at: at(40_000) });
    expect(page.present.value).toEqual([]);
    page.close();
  });

  it('forgets others when the stream goes offline and says again where the user is once back', () => {
    const page = open();
    receivePresence({ actor_id: 'ada', item_id: 'i1', state: 'viewing', expires_at: at(30_000) });
    presenceStatusChanged(false);
    expect(page.present.value).toEqual([]);
    vi.advanceTimersByTime(MIN_GAP_MS);
    presenceStatusChanged(true);
    expect(sent).toEqual([
      ['i1', 'viewing', undefined],
      ['i1', 'viewing', undefined],
    ]);
    page.close();
  });
});
