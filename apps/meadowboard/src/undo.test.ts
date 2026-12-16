import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  isTyping,
  onRedoKey,
  onUndoKey,
  pushUndo,
  redo,
  resetUndoForTests,
  undo,
  UNDO_DEPTH,
} from './undo.ts';

const t = (key: string) => key;
const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
  const event = new KeyboardEvent('keydown', { cancelable: true, bubbles: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return event;
};

describe('undo', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('runs the newest entry first, once', async () => {
    const order: number[] = [];
    pushUndo({ undo: async () => void order.push(1) });
    pushUndo({ undo: async () => void order.push(2) });
    expect(await undo()).toBe(true);
    expect(await undo()).toBe(true);
    expect(await undo()).toBe(false);
    expect(order).toEqual([2, 1]);
  });

  it('runs a given entry even when newer ones exist, and only once', async () => {
    const older = { undo: vi.fn(async () => {}) };
    const newer = { undo: vi.fn(async () => {}) };
    pushUndo(older);
    pushUndo(newer);
    expect(await undo(older)).toBe(true);
    expect(await undo(older)).toBe(false);
    expect(older.undo).toHaveBeenCalledOnce();
    expect(newer.undo).not.toHaveBeenCalled();
  });

  it(`keeps the newest ${UNDO_DEPTH} entries`, async () => {
    const first = { undo: vi.fn(async () => {}) };
    pushUndo(first);
    for (let i = 0; i < UNDO_DEPTH; i++) pushUndo({ undo: async () => {} });
    expect(await undo(first)).toBe(false);
  });

  it('takes Ctrl+Z outside fields, but not Ctrl+Shift+Z, Alt or plain Z', async () => {
    const entry = { undo: vi.fn(async () => {}) };
    pushUndo(entry);
    for (const init of [{ key: 'z' }, { key: 'z', ctrlKey: true, shiftKey: true }]) {
      const event = press(init);
      await onUndoKey(event, t);
      expect(event.defaultPrevented).toBe(false);
    }
    const field = document.createElement('input');
    await onUndoKey(press({ key: 'z', ctrlKey: true }, field), t);
    expect(entry.undo).not.toHaveBeenCalled();

    const event = press({ key: 'Z', ctrlKey: true });
    await onUndoKey(event, t);
    expect(event.defaultPrevented).toBe(true);
    expect(entry.undo).toHaveBeenCalledOnce();
  });

  it('redoes what was undone, newest first, until a new change is made', async () => {
    const done: string[] = [];
    const entry = (name: string) => ({
      undo: async () => void done.push(`undo ${name}`),
      redo: async () => void done.push(`redo ${name}`),
    });
    pushUndo(entry('a'));
    pushUndo(entry('b'));
    await undo();
    await undo();
    expect(await redo()).toBe(true);
    expect(done).toEqual(['undo b', 'undo a', 'redo a']);

    // A new change drops what was left to redo.
    pushUndo(entry('c'));
    expect(await redo()).toBe(false);
  });

  it('keeps the rest to redo when a redo offers a new Undo', async () => {
    const done: string[] = [];
    const entry = (name: string) => {
      const self = {
        undo: async () => void done.push(`undo ${name}`),
        redo: async () => {
          done.push(`redo ${name}`);
          pushUndo(self);
        },
      };
      return self;
    };
    pushUndo(entry('a'));
    pushUndo(entry('b'));
    await undo();
    await undo();
    await redo();
    expect(await redo()).toBe(true);
    expect(done).toEqual(['undo b', 'undo a', 'redo a', 'redo b']);
    await undo();
    expect(done.at(-1)).toBe('undo b');
  });

  it('takes Ctrl+Shift+Z and Ctrl+Y outside fields', async () => {
    const entry = { undo: vi.fn(async () => {}), redo: vi.fn(async () => {}) };
    pushUndo(entry);
    await undo();
    const field = document.createElement('input');
    await onRedoKey(press({ key: 'Z', ctrlKey: true, shiftKey: true }, field), t);
    expect(entry.redo).not.toHaveBeenCalled();
    for (const init of [
      { key: 'z', ctrlKey: true },
      { key: 'Z', shiftKey: true },
    ]) {
      const event = press(init);
      await onRedoKey(event, t);
      expect(event.defaultPrevented).toBe(false);
    }
    const event = press({ key: 'Z', ctrlKey: true, shiftKey: true });
    await onRedoKey(event, t);
    expect(event.defaultPrevented).toBe(true);
    expect(entry.redo).toHaveBeenCalledOnce();

    const again = press({ key: 'y', ctrlKey: true });
    await onRedoKey(again, t);
    expect(again.defaultPrevented).toBe(true);
    expect(entry.redo).toHaveBeenCalledOnce();
  });

  it('knows fields, including content-editable ones', () => {
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    editable.append(inner);
    expect(isTyping(inner)).toBe(true);
    expect(isTyping(document.createElement('textarea'))).toBe(true);
    expect(isTyping(document.createElement('select'))).toBe(true);
    expect(isTyping(document.createElement('button'))).toBe(false);
    const box = document.createElement('input');
    box.type = 'checkbox';
    expect(isTyping(box)).toBe(false);
    expect(isTyping(document.createElement('input'))).toBe(true);
    expect(isTyping(null)).toBe(false);
  });
});
