import type { Field } from '../connection/config.ts';
import { byPosition } from './fields.ts';

/** A workspace field's stored value: text, number, day, boolean, link, option id(s) or actor id. */
export type FieldValue = string | number | boolean | string[] | null;

/** Rows shown before the rest go behind a disclosure. */
export const VISIBLE_FIELDS = 6;
export const TEXT_MAX = 2000;
export const URL_MAX = 2048;

/**
 * The fields that apply to an item of `projectId` (specs/fields.md): workspace-wide ones and the
 * project's, not archived, workspace first, each by position then id.
 */
export function applicableFields(fields: readonly Field[], projectId: string): Field[] {
  const active = fields.filter((f) => !f.archived_at);
  return [
    ...active.filter((f) => f.project_id === null).toSorted(byPosition),
    ...active.filter((f) => f.project_id === projectId).toSorted(byPosition),
  ];
}

/** Whether a value counts as set: not null, not empty text and not an empty list. */
export const isSet = (value: FieldValue | undefined) =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0);

/**
 * Splits applicable fields into those shown and those behind "Show more": fields with a value
 * first, then empty ones, up to six rows; the rest keep their order. All show when there are six
 * or fewer.
 */
export function splitFields(
  fields: readonly Field[],
  valueOf: (field: Field) => FieldValue | undefined,
): { shown: Field[]; more: Field[] } {
  if (fields.length <= VISIBLE_FIELDS) return { shown: [...fields], more: [] };
  const withValue = fields.filter((f) => isSet(valueOf(f)));
  const empty = fields.filter((f) => !isSet(valueOf(f)));
  const shown = [...withValue, ...empty].slice(0, Math.max(VISIBLE_FIELDS, withValue.length));
  const keep = new Set(shown.map((f) => f.id));
  return {
    shown: fields.filter((f) => keep.has(f.id)),
    more: fields.filter((f) => !keep.has(f.id)),
  };
}

/**
 * Reads a text input's raw value as the field's type. Null clears; undefined means the input is
 * not valid for the type (the reason is the field's error message).
 */
export function parseInput(field: Field, raw: string): FieldValue | undefined {
  const text = raw.trim();
  if (text === '') return null;
  switch (field.type) {
    case 'number': {
      const n = Number(text.replace(',', '.'));
      return Number.isFinite(n) ? n : undefined;
    }
    case 'url':
      try {
        return new URL(text).protocol === 'https:' && text.length <= URL_MAX ? text : undefined;
      } catch {
        return undefined;
      }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/u.test(text) ? text : undefined;
    case 'text':
      return text.length <= TEXT_MAX ? raw.trim() : undefined;
    default:
      return text;
  }
}

/** The multi-select value after toggling one option; null when none is left. */
export function toggleOption(
  field: Field,
  current: FieldValue | undefined,
  optionId: string,
  on: boolean,
): FieldValue {
  const chosen = new Set(Array.isArray(current) ? current : []);
  if (on) chosen.add(optionId);
  else chosen.delete(optionId);
  const ordered = field.options.map((o) => o.id).filter((id) => chosen.has(id));
  return ordered.length > 0 ? ordered : null;
}

/** How a value reads in words: options and actors by name, days and numbers formatted. */
export interface ValueWords {
  actor(id: string): string | undefined;
  day(value: string): string;
  number(value: number): string;
  list(values: string[]): string;
  yes: string;
  no: string;
  /** An option that no longer exists. */
  unknown: string;
  /** An actor the viewer can't see. */
  someone: string;
}

const TEXT_SHOWN = 80;

/** A field's value in words, for the activity and other read-only places. */
export function valueInWords(field: Field, value: unknown, words: ValueWords): string {
  const option = (id: unknown) => field.options.find((o) => o.id === id)?.name ?? words.unknown;
  switch (field.type) {
    case 'checkbox':
      return value ? words.yes : words.no;
    case 'number':
      return typeof value === 'number' ? words.number(value) : String(value);
    case 'date':
      return typeof value === 'string' ? words.day(value) : String(value);
    case 'select':
      return option(value);
    case 'multi_select':
      return words.list((Array.isArray(value) ? value : [value]).map(option));
    case 'actor':
      return (typeof value === 'string' && words.actor(value)) || words.someone;
    default: {
      const text = String(value);
      return text.length > TEXT_SHOWN ? `${text.slice(0, TEXT_SHOWN - 1)}…` : text;
    }
  }
}

/** An item's value of the workspace custom field `key`, if it has one. */
export const workspaceValue = (
  item: { custom_fields?: unknown },
  key: string,
): FieldValue | undefined =>
  (item.custom_fields as Record<string, Record<string, FieldValue>> | undefined)?.workspace?.[key];
