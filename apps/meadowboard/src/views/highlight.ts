/** A run of text, marked when it matches what was searched for. */
export interface TextPart {
  text: string;
  match: boolean;
}

/**
 * Splits `text` into runs around each match of `needle` (already lower-cased), comparing
 * without case in `locale`. When lower-casing changes the text's length (as for some letters),
 * positions can't be mapped back, so the text comes back whole and unmarked.
 */
export function highlight(text: string, needle: string, locale: string): TextPart[] {
  const lower = text.toLocaleLowerCase(locale);
  if (!needle || lower.length !== text.length) return [{ text, match: false }];
  const parts: TextPart[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts.length > 0 ? parts : [{ text, match: false }];
}
