import type { Field } from '../connection/config.ts';
import type { MessageValues } from '../i18n/index.ts';
import type { ChipKind, Part } from './parts.ts';

/** A named thing from the workspace configuration, shown as a chip. */
export interface Named {
  name: string;
  color?: string;
  category?: string;
}

/** What the words need: messages, list formatting and names from the configuration. */
export interface WordsContext {
  t(key: string, values?: MessageValues): string;
  list(items: Iterable<string>, options?: Intl.ListFormatOptions): string;
  /** A date (YYYY-MM-DD) in words. */
  date(value: string): string;
  status(id: string): Named | undefined;
  label(id: string): Named | undefined;
  cycle(id: string): Named | undefined;
  release(id: string): Named | undefined;
  project(id: string): Named | undefined;
  actor(id: string): string | undefined;
  field(key: string): Field | undefined;
}

/** A literal value as text. */
export const show = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : JSON.stringify(value);

export function chip(kind: ChipKind, named: Named | undefined, ctx: WordsContext): Part {
  if (!named) return { kind: 'chip', chip: 'unknown', text: ctx.t('automations.value.unknown') };
  return {
    kind: 'chip',
    chip: kind,
    text: named.name,
    color: named.color,
    category: named.category,
  };
}

/** A person or agent; `@me` and `@actor` are whoever triggered the run. */
export function actorChip(id: unknown, ctx: WordsContext): Part {
  if (id === '@me' || id === '@actor')
    return { kind: 'text', text: ctx.t('automations.value.triggeringActor') };
  if (id === null) return { kind: 'text', text: ctx.t('automations.value.noOne') };
  const name = typeof id === 'string' ? ctx.actor(id) : undefined;
  return name === undefined
    ? chip('actor', undefined, ctx)
    : { kind: 'chip', chip: 'actor', text: name };
}

/** The value of a custom field in words. */
export function fieldValue(field: Field | undefined, value: unknown, ctx: WordsContext): Part {
  if (value === null || value === undefined)
    return { kind: 'text', text: ctx.t('automations.value.notSet') };
  if (field?.type === 'checkbox' || typeof value === 'boolean')
    return {
      kind: 'text',
      text: ctx.t(value ? 'automations.value.ticked' : 'automations.value.notTicked'),
    };
  if (field?.type === 'actor' || value === '@actor') return actorChip(value, ctx);
  if (field && (field.type === 'select' || field.type === 'multi_select')) {
    const option = field.options.find((o) => o.id.toLowerCase() === show(value).toLowerCase());
    return chip('option', option && { name: option.name, color: option.color ?? undefined }, ctx);
  }
  if (field?.type === 'date' && typeof value === 'string')
    return { kind: 'chip', chip: 'value', text: ctx.date(value) };
  return { kind: 'chip', chip: 'value', text: show(value) };
}
