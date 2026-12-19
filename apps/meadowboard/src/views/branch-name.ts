/** How long the title part of a branch name may get, in characters. */
const SLUG_MAX = 40;

/**
 * A branch name for an item: its reference in lower case, then its title as ASCII words joined
 * by hyphens, as in `web-12-fix-the-login-page`. Forges link a branch to the item it names by
 * the reference. Letters with accents lose them; words in other scripts are left out, and a
 * title with none left gives the reference alone.
 */
export function branchName(reference: string, title: string): string {
  const words = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean);
  let slug = '';
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > SLUG_MAX) break;
    slug = next;
  }
  const ref = reference.toLowerCase();
  return slug ? `${ref}-${slug}` : ref;
}
