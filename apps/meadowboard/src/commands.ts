import type { IconName } from '@meadowboard/ui';
import { onBeforeUnmount, shallowReactive, shallowRef, type Ref } from 'vue';

/** One value a command can take, such as a status for "Set status…". */
export interface CommandValue {
  id: string;
  /** Visible text, already translated. */
  label: string;
  /** Secondary text, already translated. */
  description?: string;
  /** Heading of the group it belongs to, already translated. */
  group?: string;
}

/**
 * A command the command palette can run: something done with a key or a button elsewhere in the
 * app. Components register the commands that make sense while they are on screen, so the palette
 * lists only what is available here, and every command shows the keys that do the same thing.
 */
export interface Command {
  id: string;
  /** Message key of the command's name. */
  label: string;
  /** Icon name from `MbIcon`, if the command has one. */
  icon?: IconName;
  /** The keys that run it outside the palette, as shown ("C") and in `aria-keyshortcuts` syntax. */
  keys?: {
    shown: string;
    aria: string;
    /** A single key without modifiers, which only works while single-key shortcuts are on. */
    single?: boolean;
  };
  /**
   * The values to choose from, for a command that needs one ("Set status…"). Choosing the command
   * keeps the palette open and lists these; choosing one runs the command with its id.
   */
  values?: () => CommandValue[];
  /** Message key of the field's label while the values are listed, such as "Status". */
  valueLabel?: string;
  /** Whether the command can run now; it is listed only while this returns true. */
  available?: () => boolean;
  /** True for a command that acts on the selected items; it is listed only while some are. */
  onSelection?: boolean;
  /**
   * Runs the command. `value` is the chosen value's id for a command with values, otherwise what
   * was typed in the palette, for commands that take it.
   */
  run: (value?: string) => void;
}

const registry = shallowReactive(new Map<string, Command>());

/** How many items the selection commands act on now; 0 when nothing is selected. */
const selection = shallowRef<Ref<number> | undefined>();

/** The commands available on screen, in the order they were registered. */
export function availableCommands(): Command[] {
  const count = selectionSize();
  return [...registry.values()].filter(
    (command) => (!command.onSelection || count > 0) && (command.available?.() ?? true),
  );
}

/** Looks up one available command. */
export function findCommand(id: string): Command | undefined {
  return availableCommands().find((command) => command.id === id);
}

/** Offers `command` in the palette while the calling component is mounted. */
export function useCommand(command: Command): void {
  registry.set(command.id, command);
  onBeforeUnmount(() => {
    if (registry.get(command.id) === command) registry.delete(command.id);
  });
}

/** Tells the palette how many items are selected, while the calling component is mounted. */
export function useCommandSelection(count: Ref<number>): void {
  selection.value = count;
  onBeforeUnmount(() => {
    if (selection.value === count) selection.value = undefined;
  });
}

/** How many items the selection commands act on now. */
export function selectionSize(): number {
  return selection.value?.value ?? 0;
}
