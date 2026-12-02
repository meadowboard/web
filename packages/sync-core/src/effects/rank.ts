/** Printable ASCII, the alphabet of provisional client ranks. */
const MIN = 0x21; // '!'
const MAX = 0x7e; // '~'

/**
 * A rank that sorts strictly between `before` and `after`, comparing code unit by code unit as
 * the server does. Either bound may be missing (start or end of the list). Returns undefined
 * when no such string exists, which only happens when `after` is `before` plus characters
 * below the alphabet. The server replaces provisional ranks with its own.
 */
export function rankBetween(before = '', after?: string): string | undefined {
  if (after !== undefined && !(before < after)) return undefined;
  let upper = after;
  let prefix = '';
  for (let i = 0; ; i++) {
    const low = i < before.length ? before.charCodeAt(i) : MIN - 1;
    const high = upper !== undefined && i < upper.length ? upper.charCodeAt(i) : MAX + 1;
    if (low === high) {
      prefix += before[i];
      continue;
    }
    const mid = Math.floor((low + high) / 2);
    if (mid > low && mid >= MIN && mid <= MAX) return prefix + String.fromCharCode(mid);
    // No room at this position: keep `before`'s character. Everything after it now sorts
    // below `upper`, so only the lower bound is left.
    if (i >= before.length) return undefined;
    prefix += before[i];
    upper = undefined;
  }
}
