/**
 * A first message for the setup assistant, handed over by another page (the first-run panel)
 * right before it opens the assistant. It lives only in memory, so it stays out of the address
 * and the history, and is taken at most once.
 */
let pending: string | undefined;

export function handOverToAssistant(message: string): void {
  pending = message;
}

/** The handed-over message, if any; later calls answer nothing until the next hand-over. */
export function takeAssistantHandover(): string | undefined {
  const message = pending;
  pending = undefined;
  return message;
}
