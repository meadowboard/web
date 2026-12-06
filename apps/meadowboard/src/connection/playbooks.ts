import type { ChangeSetStep } from './change-sets.ts';
import { call } from './http.ts';

export type QuestionType = 'text' | 'text_list' | 'boolean' | 'choice';

/** A playbook question, with its text in the caller's language. */
export interface PlaybookQuestion {
  id: string;
  type: QuestionType;
  label: string;
  help?: string;
  required: boolean;
  default?: unknown;
  /** For text questions: a regular expression the answer must match. */
  pattern?: string;
  /** For choice questions. */
  options?: { id: string; label: string }[];
}

export interface PlaybookSummary {
  id: string;
  version: string;
  name: string;
  description: string;
  questions: PlaybookQuestion[];
  /** Manifest ids of apps that suit the playbook. */
  recommended_apps: string[];
}

export interface RenderedPlaybook {
  playbook_id: string;
  playbook_version: string;
  /** A title for the change set, in the workspace's default language. */
  title: string;
  steps: ChangeSetStep[];
}

export type Answers = Record<string, string | string[] | boolean | null>;

/** The setup playbooks, in the caller's language. Not paged. */
export const listPlaybooks = (fetchFn: typeof fetch = fetch, locale?: string) =>
  call<{ playbooks: PlaybookSummary[] }>(
    'GET',
    '/playbooks',
    undefined,
    fetchFn,
    locale ? { locale } : {},
  );

/**
 * The change-set steps a playbook makes for the answers. Writes nothing. Answers that don't fit
 * are `playbook.answers_invalid`, with the answer's JSON pointer (`/answers/<id>`) in `detail`.
 */
export const renderPlaybook = (id: string, answers: Answers, fetchFn: typeof fetch = fetch) =>
  call<RenderedPlaybook>(
    'POST',
    `/playbooks/${encodeURIComponent(id)}/render`,
    { answers },
    fetchFn,
  );
