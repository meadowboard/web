import { COMMENT_DRAFTS_KEY } from '../personal-storage.ts';

/** How many items keep a draft; the oldest drafts go first. */
const KEPT = 50;

type Drafts = Record<string, string>;

function load(): Drafts {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COMMENT_DRAFTS_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, text]) => typeof text === 'string'),
    ) as Drafts;
  } catch {
    return {};
  }
}

/** The comment started on an item and not sent yet, kept on this device. */
export function commentDraft(itemId: string): string {
  return load()[itemId] ?? '';
}

/**
 * Keeps (or, when empty, forgets) the comment being written on an item, so leaving the page
 * does not lose it. The newest draft goes last, so the oldest drop off first.
 */
export function keepCommentDraft(itemId: string, text: string): void {
  const { [itemId]: _previous, ...others } = load();
  const kept = text.trim() ? { ...others, [itemId]: text } : others;
  const entries = Object.entries(kept);
  try {
    if (entries.length === 0) localStorage.removeItem(COMMENT_DRAFTS_KEY);
    else
      localStorage.setItem(
        COMMENT_DRAFTS_KEY,
        JSON.stringify(Object.fromEntries(entries.slice(-KEPT))),
      );
  } catch {
    // Full or blocked storage: the draft lasts as long as the page.
  }
}
