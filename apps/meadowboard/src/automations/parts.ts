/** A piece of a sentence: words, or a value shown as a chip (a status, a label, a person). */
export type Part =
  | { kind: 'text'; text: string }
  | { kind: 'chip'; chip: ChipKind; text: string; color?: string; category?: string };

export type ChipKind = 'status' | 'label' | 'actor' | 'option' | 'value' | 'unknown';

export const text = (value: string): Part => ({ kind: 'text', text: value });

// Private-use characters mark where a slot goes; translations never contain them.
const OPEN = '';
const CLOSE = '';
const SLOT = /(\d+)/gu;

/**
 * Formats a message whose values are sentences of their own (with chips), keeping the chips: each
 * such value is passed to `format` as a marker, and the markers are replaced afterwards.
 */
export function rich(
  format: (values: Record<string, string>) => string,
  values: Record<string, Part[] | string>,
): Part[] {
  const slots: Part[][] = [];
  const plain: Record<string, string> = {};
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string') plain[name] = value;
    else {
      plain[name] = `${OPEN}${slots.length}${CLOSE}`;
      slots.push(value);
    }
  }
  return expand(format(plain), slots);
}

/** Joins sentences with `Intl.ListFormat` ("a, b and c"), keeping their chips. */
export function richList(list: (items: string[]) => string, items: Part[][]): Part[] {
  return expand(list(items.map((_, index) => `${OPEN}${index}${CLOSE}`)), items);
}

function expand(formatted: string, slots: Part[][]): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const match of formatted.matchAll(SLOT)) {
    if (match.index > last) parts.push(text(formatted.slice(last, match.index)));
    parts.push(...(slots[Number(match[1])] ?? []));
    last = match.index + match[0].length;
  }
  if (last < formatted.length) parts.push(text(formatted.slice(last)));
  return merge(parts);
}

/** Adjacent words become one text part. */
function merge(parts: Part[]): Part[] {
  const merged: Part[] = [];
  for (const part of parts) {
    const previous = merged.at(-1);
    if (part.kind === 'text' && previous?.kind === 'text')
      merged[merged.length - 1] = text(previous.text + part.text);
    else if (part.kind !== 'text' || part.text) merged.push(part);
  }
  return merged;
}

/** The sentence as plain text, for accessible names and tests. */
export const plainText = (parts: Part[]) => parts.map((part) => part.text).join('');
