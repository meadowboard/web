import type { ChangeSet, ChangeSetStep } from '../connection/change-sets.ts';

/** The step a diff entry describes: entry ids are `<step>` or `<step>.<effect>`. */
export const stepOfEntry = (entryId: string): number => Number.parseInt(entryId, 10);

/**
 * The change set's steps without `index`, for `updateChangeSet`. The stored steps hold the ids
 * the server chose for each `{"$new": alias}`; they go back as their aliases, so the remaining
 * steps still name the same new entities.
 */
export function stepsWithout(set: Pick<ChangeSet, 'steps' | 'aliases'>, index: number) {
  const aliasOf = new Map(Object.entries(set.aliases ?? {}).map(([alias, id]) => [id, alias]));
  const restore = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const alias = aliasOf.get(value);
      return alias === undefined ? value : { $new: alias };
    }
    if (Array.isArray(value)) return value.map(restore);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restore(v)]));
    return value;
  };
  return set.steps
    .filter((_, i) => i !== index)
    .map((step): ChangeSetStep => ({ ...step, args: restore(step.args) as ChangeSetStep['args'] }));
}
