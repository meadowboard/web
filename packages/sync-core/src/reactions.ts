/**
 * A comment's reactions: each emoji with the actors who reacted with it, earliest first
 * (see the `Comment` schema in `specs/openapi/v1.yaml`). The server orders emoji by their
 * earliest reaction still present; locally a new emoji goes last, and the next snapshot or
 * event settles any difference.
 */
export interface Reaction {
  emoji: string;
  actor_ids: string[];
}

function reactionsOf(value: unknown): Reaction[] {
  return Array.isArray(value) ? (value as Reaction[]) : [];
}

/** Adds actor to emoji, appending the emoji if it is new. Reacting twice changes nothing. */
export function withReaction(value: unknown, emoji: string, actor: string): Reaction[] {
  const reactions = reactionsOf(value);
  if (!reactions.some((r) => r.emoji === emoji)) {
    return [...reactions, { emoji, actor_ids: [actor] }];
  }
  return reactions.map((r) =>
    r.emoji !== emoji || r.actor_ids.includes(actor)
      ? r
      : { ...r, actor_ids: [...r.actor_ids, actor] },
  );
}

/** Removes actor from emoji, and drops the emoji when nobody is left. */
export function withoutReaction(value: unknown, emoji: string, actor: string): Reaction[] {
  return reactionsOf(value)
    .map((r) =>
      r.emoji === emoji ? { ...r, actor_ids: r.actor_ids.filter((a) => a !== actor) } : r,
    )
    .filter((r) => r.actor_ids.length > 0);
}
