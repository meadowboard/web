import { announce, toast } from '@meadowboard/ui';
import type { I18n } from './i18n/index.ts';

type Translate = I18n['t'];

/**
 * Undo for changes made on this device. Every undoable change pushes how to reverse it; `Ctrl+Z`
 * (`⌘Z` on Apple platforms) and the Undo button on the change's toast both run the newest one.
 * `Ctrl+Shift+Z` makes an undone change again, until a new change is made.
 * Undoing sends new mutations, so the server checks them like any other change and the audit
 * log keeps both. The stack lives in memory only: it is cleared when the page reloads.
 */
export interface UndoEntry {
  /** Reverses the change by sending the inverse mutations. */
  undo: () => Promise<unknown>;
  /**
   * Makes the change again after it was undone, for `Ctrl+Shift+Z`. It usually runs the original
   * action, which offers a new Undo of its own.
   */
  redo?: () => Promise<unknown>;
}

export const UNDO_DEPTH = 20;
export const isApple = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');

const stack: UndoEntry[] = [];
/** What undoing took back, newest last, so it can be made again. */
const redoStack: (() => Promise<unknown>)[] = [];
let redoing = false;

export function pushUndo(entry: UndoEntry): void {
  stack.push(entry);
  if (stack.length > UNDO_DEPTH) stack.shift();
  // A new change starts a new history: what was undone before it can no longer be redone.
  if (!redoing) redoStack.splice(0);
}

/** Runs the given entry, or the newest one, and takes it off the stack. False if none was left. */
export async function undo(entry?: UndoEntry): Promise<boolean> {
  const index = entry ? stack.lastIndexOf(entry) : stack.length - 1;
  if (index < 0) return false;
  const [taken] = stack.splice(index, 1);
  await taken!.undo();
  if (taken!.redo) {
    redoStack.push(taken!.redo);
    if (redoStack.length > UNDO_DEPTH) redoStack.shift();
  }
  return true;
}

/** Makes the newest undone change again. False if there was nothing to redo. */
export async function redo(): Promise<boolean> {
  const again = redoStack.pop();
  if (!again) return false;
  redoing = true;
  try {
    await again();
  } finally {
    redoing = false;
  }
  return true;
}

/**
 * Confirms a change in a toast with an Undo button, and makes it the newest step for `Ctrl+Z`.
 * The toast also reads the message to screen reader users.
 */
export function offerUndo(t: Translate, message: string, entry: UndoEntry): void {
  pushUndo(entry);
  toast(message, {
    action: {
      label: t('undo.action'),
      keys: [[isApple ? '⌘' : 'Ctrl', 'Z']],
      ariaKeys: isApple ? 'Meta+Z' : 'Control+Z',
      run: async () => {
        if (await undo(entry)) announce(t('undo.done'));
      },
    },
  });
}

/** Input types that take no typing: shortcuts still work while they have focus. */
const NOT_TEXT = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
  'image',
]);

/** True when a key press belongs to a text field, so shortcuts must leave it alone. */
export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.closest !== 'function') return false;
  if (element instanceof HTMLInputElement) return !NOT_TEXT.has(element.type);
  return Boolean(
    element.closest('textarea, select, [contenteditable]:not([contenteditable="false"])'),
  );
}

/** `Ctrl+Z` / `⌘Z` outside fields undoes the newest change, or says there is nothing to undo. */
export async function onUndoKey(event: KeyboardEvent, t: Translate): Promise<void> {
  if (event.key.toLowerCase() !== 'z' || event.shiftKey || event.altKey) return;
  if (!(isApple ? event.metaKey : event.ctrlKey)) return;
  if (event.defaultPrevented || isTyping(event.target)) return;
  event.preventDefault();
  announce(t((await undo()) ? 'undo.done' : 'undo.nothing'));
}

/**
 * `Ctrl+Shift+Z` / `⌘⇧Z` (and `Ctrl+Y` off Apple platforms) outside fields makes the newest undone
 * change again; the change confirms itself. Says so when there is nothing to redo.
 */
export async function onRedoKey(event: KeyboardEvent, t: Translate): Promise<void> {
  if (event.altKey || event.defaultPrevented || isTyping(event.target)) return;
  const key = event.key.toLowerCase();
  const shiftZ = key === 'z' && event.shiftKey && (isApple ? event.metaKey : event.ctrlKey);
  const ctrlY = !isApple && key === 'y' && event.ctrlKey && !event.shiftKey && !event.metaKey;
  if (!shiftZ && !ctrlY) return;
  event.preventDefault();
  if (!(await redo())) announce(t('undo.nothingToRedo'));
}

/** Empties the stacks, for tests. */
export function resetUndoForTests(): void {
  stack.splice(0);
  redoStack.splice(0);
}
