import { reactive } from 'vue';
import { announce } from '../Announcer/index.ts';

export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
  /** Shortcut hint, as for MbKbd, such as `[['Ctrl', 'Z']]`. */
  keys?: readonly (readonly string[])[];
  /** The same shortcut for `aria-keyshortcuts`, such as `Control+Z`. */
  ariaKeys?: string;
}

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
  action?: ToastAction;
  /** Milliseconds it stays, or undefined to stay until closed. */
  duration?: number;
}

/** How long a toast with an action stays, and a plain one. Errors stay until closed. */
export const TOAST_ACTION_MS = 6000;
export const TOAST_PLAIN_MS = 4000;
export const MAX_TOASTS = 3;

export const toasts = reactive<Toast[]>([]);
let nextId = 1;

/**
 * Shows a toast and reads its message through the shared live region. Returns its id, which
 * `dismissToast` takes.
 */
export function toast(
  message: string,
  options: { kind?: 'info' | 'error'; action?: ToastAction } = {},
): number {
  const kind = options.kind ?? 'info';
  const entry: Toast = {
    id: nextId++,
    message,
    kind,
    ...(options.action ? { action: options.action } : {}),
    ...(kind === 'error' ? {} : { duration: options.action ? TOAST_ACTION_MS : TOAST_PLAIN_MS }),
  };
  toasts.push(entry);
  while (toasts.length > MAX_TOASTS) toasts.shift();
  announce(message, { politeness: kind === 'error' ? 'assertive' : 'polite' });
  return entry.id;
}

/** Whether the toast with this id is still shown. Reactive, so it can be watched. */
export function isToastShown(id: number): boolean {
  return toasts.some((t) => t.id === id);
}

export function dismissToast(id: number): void {
  const index = toasts.findIndex((t) => t.id === id);
  if (index >= 0) toasts.splice(index, 1);
}

/** Removes every toast, for tests. */
export function resetToastsForTests(): void {
  toasts.splice(0);
  nextId = 1;
}
