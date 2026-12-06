import type { Field, FieldOption, FieldType } from '../connection/config.ts';

export const FIELD_TYPES: FieldType[] = [
  'text',
  'number',
  'date',
  'checkbox',
  'url',
  'select',
  'multi_select',
  'actor',
];
export const NAME_MAX = 50;
export const KEY_MAX = 32;
/** Fields per scope, archived ones included. */
export const SCOPE_MAX = 100;
export const OPTIONS_MAX = 100;
export const KEY_PATTERN = /^[a-z][a-z0-9_]{0,31}$/u;

export const hasOptions = (type: FieldType) => type === 'select' || type === 'multi_select';

/** Fields by position, then id. */
export const byPosition = (a: Field, b: Field) =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * A key from a name: lower case ASCII, `_` for anything else, starting with a letter, at most
 * 32 characters. Empty when the name has no letter or digit to start from.
 */
export function deriveKey(name: string): string {
  const ascii = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '');
  const start = ascii.search(/[a-z]/u);
  if (start < 0) return ascii ? `f_${ascii}`.slice(0, KEY_MAX).replace(/_+$/u, '') : '';
  return ascii.slice(start).slice(0, KEY_MAX).replace(/_+$/u, '');
}

/**
 * Whether a new field with `key` in the scope `projectId` would clash (specs/fields.md): a
 * project's field can't take a workspace-wide field's key or another field's of the same
 * project, and a workspace-wide field can't take a key any field already has.
 */
export function keyTaken(key: string, projectId: string | null, fields: readonly Field[]): boolean {
  return fields.some(
    (f) =>
      f.key === key && (projectId === null || f.project_id === null || f.project_id === projectId),
  );
}

/** The fields of one scope (workspace-wide when `projectId` is null), in order. */
export function fieldsOf(fields: readonly Field[], projectId: string | null): Field[] {
  return fields.filter((f) => f.project_id === projectId).toSorted(byPosition);
}

/**
 * The position updates that move `fields[index]` one place up (-1) or down (+1) among the
 * active fields given, in order. Swaps two positions; when they are equal, the scope is
 * renumbered to index × 10 first. Empty when the move goes past either end.
 */
export function planMove(
  fields: readonly Field[],
  index: number,
  direction: -1 | 1,
): { field_id: string; position: number }[] {
  const other = index + direction;
  if (index < 0 || other < 0 || other >= fields.length) return [];
  const positions = fields.map((f) => f.position);
  const distinct = positions.every((p, i) => i === 0 || p > positions[i - 1]!);
  const updates = new Map<string, number>();
  if (!distinct) fields.forEach((f, i) => positions[i] !== i * 10 && updates.set(f.id, i * 10));
  const current = (i: number) => (distinct ? positions[i]! : i * 10);
  updates.set(fields[index]!.id, current(other));
  updates.set(fields[other]!.id, current(index));
  return [...updates].map(([field_id, position]) => ({ field_id, position }));
}

export interface OptionProblem {
  /** The option the problem is on. */
  id: string;
  key: 'fields.error.optionName' | 'fields.error.optionTooLong' | 'fields.error.optionTaken';
}

/** Problems with a select field's options: empty, too long, or a name repeated ignoring case. */
export function checkOptions(options: readonly FieldOption[]): OptionProblem[] {
  const seen = new Set<string>();
  const problems: OptionProblem[] = [];
  for (const option of options) {
    const name = option.name.trim();
    if (!name) problems.push({ id: option.id, key: 'fields.error.optionName' });
    else if (name.length > NAME_MAX)
      problems.push({ id: option.id, key: 'fields.error.optionTooLong' });
    else if (seen.has(name.toLocaleLowerCase()))
      problems.push({ id: option.id, key: 'fields.error.optionTaken' });
    seen.add(name.toLocaleLowerCase());
  }
  return problems;
}
