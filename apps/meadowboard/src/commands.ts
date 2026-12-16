import type { IconName } from '@meadowboard/ui';
import { onBeforeUnmount, shallowReactive } from 'vue';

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
  /** Runs the command. `text` is what was typed in the palette, for commands that take it. */
  run: (text?: string) => void;
}

const registry = shallowReactive(new Map<string, Command>());

/** The commands available on screen, in the order they were registered. */
export function availableCommands(): Command[] {
  return [...registry.values()];
}

/** Looks up one available command. */
export function findCommand(id: string): Command | undefined {
  return registry.get(id);
}

/** Offers `command` in the palette while the calling component is mounted. */
export function useCommand(command: Command): void {
  registry.set(command.id, command);
  onBeforeUnmount(() => {
    if (registry.get(command.id) === command) registry.delete(command.id);
  });
}
