import type { FormAnswers } from './answers.ts';

/**
 * The answers a change set was drafted from, kept for this browser session so "Change answers"
 * can return to the form. Storage can be missing or full; then the link is simply not offered.
 */
export interface PlaybookDraft {
  playbookId: string;
  answers: FormAnswers;
}

const key = (changeSetId: string) => `meadowboard.playbook-draft.${changeSetId}`;

export function saveDraft(changeSetId: string, draft: PlaybookDraft): void {
  try {
    sessionStorage.setItem(key(changeSetId), JSON.stringify(draft));
  } catch {
    // Without storage, "Change answers" is not offered.
  }
}

export function loadDraft(changeSetId: string): PlaybookDraft | undefined {
  try {
    const raw = sessionStorage.getItem(key(changeSetId));
    if (!raw) return undefined;
    const draft = JSON.parse(raw) as Partial<PlaybookDraft>;
    return typeof draft.playbookId === 'string' &&
      draft.answers &&
      typeof draft.answers === 'object'
      ? (draft as PlaybookDraft)
      : undefined;
  } catch {
    return undefined;
  }
}
